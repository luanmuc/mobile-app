import { Platform } from 'react-native'
import RNFS from 'react-native-fs'
import { getData, saveData } from '@/plugins/storage'
import downloadActions from '@/store/download/action'
import downloadState from '@/store/download/state'
import settingState from '@/store/setting/state'
import { getMusicUrl as getOnlineMusicUrl } from '@/core/music/online'
import { getAvailableQualitys, getDownloadQuality, FULL_QUALITYS_LIST } from '@/core/music/utils'
import { toast, checkStoragePermissions } from '@/utils/tools'
import { existsFile, moveFile, unlink } from '@/utils/fs'
import { isUnlocked } from '@/core/license'
import { isExternalStorageManager } from '@/utils/nativeModules/utils'
import { DOWNLOAD_STORAGE_KEY, stripStatusText, clearPartPath, save, updateItem, failTask } from './download/downloadStorage'
import {
  makeError,
  formatSpeed,
  safeVibrate,
  checkFreeSpace,
  isWifiConnected,
  getDownloadDir,
  buildFileName,
  appendCollisionSuffix,
  confirmReplaceFile,
  writeAudioTagAsync,
  mergeSegmentFile,
} from './download/downloadFs'
import { classifyDownloadFailure } from './download/downloadErrors'

export { clearCompleted, moveTask, playDownload, openDownloadedFile, shareDownloadedFile } from './download/downloadUiActions'

// 每次下载尝试一个自增代次（attemptId）：暂停/删除/重试都会使旧代次失效，
// 旧 job 晚到的 progress/then/catch 不能再改任务状态或触碰新 attempt 的文件。
type AttemptCancelMode = 'active' | 'preserve' | 'discard'
interface RunAttempt {
  attemptId: number
  taskId: string
  jobIds: Set<number>
  cancelMode: AttemptCancelMode
  partPath?: string
  segmentPath?: string
  done: Promise<void>
  resolveDone: () => void
  doneResolved: boolean
}
let attemptSeq = 0
const activeAttempts = new Map<string, RunAttempt>()
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
// 暂停时可能仍有旧 job 在退出或分段文件待并入 .part；同一任务的新 attempt 必须等它收尾，
// 否则会从旧的 .part 长度起步却与旧 job 并发写同一个文件。
const pendingFinalizes = new Map<string, Promise<void>>()
let configListenerBound = false

const isAttemptActive = (taskId: string, attemptId: number): boolean => {
  if (activeAttempts.get(taskId)?.attemptId !== attemptId) return false
  const current = downloadState.list.find(t => t.id === taskId)
  return !!current && !current.isComplate && current.status === 'run'
}

const clearRetryTimer = (taskId: string) => {
  const timer = retryTimers.get(taskId)
  if (!timer) return
  clearTimeout(timer)
  retryTimers.delete(taskId)
}

const scheduleRetry = (taskId: string, delayMs: number) => {
  clearRetryTimer(taskId)
  const timer = setTimeout(() => {
    retryTimers.delete(taskId)
    void startNext()
  }, delayMs)
  retryTimers.set(taskId, timer)
}

const resolveAttemptDone = (attempt: RunAttempt) => {
  if (attempt.doneResolved) return
  attempt.doneResolved = true
  attempt.resolveDone()
}

const trackFinalize = async(taskId: string, work: Promise<void> | (() => Promise<void>)) => {
  const prev = pendingFinalizes.get(taskId) ?? Promise.resolve()
  const p = prev.then(async() => { if (typeof work === 'function') await work(); else await work }).catch(() => {}).finally(() => {
    if (pendingFinalizes.get(taskId) === p) pendingFinalizes.delete(taskId)
  })
  pendingFinalizes.set(taskId, p)
  return p
}

const finalizePreservedAttempt = async(attempt: RunAttempt): Promise<void> => {
  if (!attempt.partPath) return
  const partPath = attempt.partPath
  const segmentPath = attempt.segmentPath
  return trackFinalize(attempt.taskId, async() => {
    await attempt.done
    if (!segmentPath) return
    try {
      const exists = await RNFS.exists(segmentPath)
      if (exists) {
        const stat = await RNFS.stat(segmentPath)
        if (Number(stat?.size) > 0) await mergeSegmentFile(partPath, segmentPath)
        await RNFS.unlink(segmentPath).catch(() => {})
      }
    } catch (e) {
      // 并入失败不阻断暂停收口：保留原 .part 前缀，丢弃本次分段，续传时按实际 .part 大小重下
      void RNFS.unlink(segmentPath).catch(() => {})
    }
  })
}

const cancelTaskAttempt = async(taskId: string, mode: 'preserve' | 'discard' = 'discard'): Promise<void> => {
  clearRetryTimer(taskId)
  const attempt = activeAttempts.get(taskId)
  if (!attempt) return
  // 先摘除当前代次：之后任何 await 回来的旧代码都会看到 isAttemptActive === false
  attempt.cancelMode = mode
  activeAttempts.delete(taskId)
  const hadJobs = attempt.jobIds.size > 0
  for (const jobId of attempt.jobIds) {
    try { RNFS.stopDownload(jobId) } catch (e) {}
  }
  attempt.jobIds.clear()
  if (!hadJobs) resolveAttemptDone(attempt)
  if (mode === 'preserve') return finalizePreservedAttempt(attempt)
  return trackFinalize(taskId, async() => { await attempt.done })
}

const MAX_RETRY_COUNT = 3
// 退避重试间隔：仅网络类错误自动重试；连续失败按 1s / 3s / 9s 退避
const RETRY_DELAYS_MS = [1000, 3000, 9000]

const stablePartPath = (filePath: string) => `${filePath}.part`

const cleanupResumeFiles = (task: LX.Download.ListItem) => {
  const paths = new Set<string>()
  if (task.metadata.partPath) paths.add(task.metadata.partPath)
  if (task.metadata.filePath) paths.add(stablePartPath(task.metadata.filePath))
  for (const path of paths) void RNFS.unlink(path).catch(() => {})
}

const runDownload = async(task: LX.Download.ListItem, attempt: RunAttempt, onSourceInfo: LX.Download.DownloadSourceInfo | undefined): Promise<void> => {
  const { url, filePath } = task.metadata
  if (!url || !filePath) return Promise.reject(makeError(global.i18n.t('dl_err_no_url'), 'NO_URL'))
  // 断点续传：同一任务使用稳定的 <目标>.part 作为已下载前缀；每次 attempt 的 Range 增量写入
  // 独立 .seg 文件，成功后分块并入 .part，最后原子移动到正式路径。正式目录永远保持完整。
  const partPath = stablePartPath(filePath)
  let offset = 0
  try {
    const stat = await RNFS.stat(partPath)
    offset = Number(stat?.size) || 0
  } catch (e) {}
  const previousTotal = task.total || 0
  if (offset > 0 && previousTotal > 0 && offset >= previousTotal) {
    // 旧前缀已不小于已知总长（可能上次被杀在 move 前）：不可信，按 0 重下，避免 Range 416 / 拼接脏数据
    offset = 0
    void RNFS.unlink(partPath).catch(() => {})
  }
  const segmentPath = offset > 0 ? `${partPath}.${attempt.attemptId}.seg` : ''
  attempt.partPath = partPath
  attempt.segmentPath = segmentPath || undefined

  const latestTask = downloadState.list.find(t => t.id === task.id) ?? task
  const taskWithPart: LX.Download.ListItem = {
    ...latestTask,
    status: 'run',
    statusText: global.i18n.t('dl_status_running'),
    statusKey: 'dl_status_running',
    statusParams: undefined,
    progress: previousTotal > 0 ? Math.min(0.99, offset / previousTotal) : latestTask.progress,
    downloaded: offset > 0 ? offset : 0,
    metadata: { ...latestTask.metadata, ...task.metadata, partPath },
  }
  updateItem(taskWithPart)
  save()

  return new Promise<void>((resolve, reject) => {
    let lastProgress = 0
    let lastBytes = 0
    let lastTime = Date.now()
    let hasPersistedTotal = false
    let beginInfo: { statusCode?: number, contentLength?: number, headers?: Record<string, string> } | null = null

    const getResponseHeader = (name: string): string => {
      const headers = beginInfo?.headers
      if (!headers) return ''
      const key = Object.keys(headers).find(k => k.toLowerCase() === name)
      return key ? String(headers[key] ?? '') : ''
    }

    const job = RNFS.downloadFile({
      fromUrl: url,
      toFile: segmentPath || partPath,
      headers: offset > 0 ? { Range: `bytes=${offset}-` } : undefined,
      background: false,
      discretionary: false,
      progressDivider: 1024 * 10, // 每 10KB 回调一次进度
      begin: (res) => { beginInfo = res as typeof res & { headers?: Record<string, string> } },
      progress: (res) => {
        // 旧代次 / 已暂停/删除的任务忽略进度回调，避免把状态改回"下载中"
        if (!isAttemptActive(task.id, attempt.attemptId)) return
        const current = downloadState.list.find(t => t.id === task.id)
        if (!current || current.status !== 'run') return

        // 兼容不同版本 react-native-fs 的字段名
        // G-A07：`totalBytes*` 是原生侧字段、RNFS 类型未声明；用「自身类型 & 可选补充字段」表达，
        // 不用 `as any`（其余字段名写错仍会编译失败）
        const legacyRes = res as typeof res & { totalBytesWritten?: number, totalBytesExpectedToWrite?: number }
        const writtenThisJob = res.bytesWritten ?? legacyRes.totalBytesWritten ?? 0
        const contentLength = res.contentLength ?? legacyRes.totalBytesExpectedToWrite ?? 0
        // 206 续传的 contentLength 是剩余字节；若服务端忽略 Range 回 200，则从 0 重新计起
        const resumed = offset > 0 && beginInfo?.statusCode === 206
        const base = resumed ? offset : 0
        const currentBytes = base + writtenThisJob
        const totalBytes = contentLength > 0 ? base + contentLength : (previousTotal > 0 ? previousTotal : 0)
        const progress = totalBytes > 0 ? Math.min(1, currentBytes / totalBytes) : 0

        // 首次拿到总大小即持久化一次：重启恢复任务时可据此判断文件是否完整，
        // 避免下载中断残留的部分文件被误判为"已完成"
        // 注意：updateItem 是整体替换而非 merge，必须以当前任务为底重建状态，避免状态回退
        if (!hasPersistedTotal && totalBytes > 0) {
          hasPersistedTotal = true
          updateItem({
            ...current,
            status: 'run',
            statusText: global.i18n.t('dl_status_running'),
            statusKey: 'dl_status_running',
            progress: progress > 0 ? progress : current.progress,
            downloaded: currentBytes,
            total: totalBytes,
          })
          save()
        }

        // 计算下载速度
        const now = Date.now()
        const elapsed = (now - lastTime) / 1000
        let speed = ''
        if (elapsed > 0) {
          const bytesDelta = currentBytes - lastBytes
          speed = formatSpeed(bytesDelta / elapsed)
          lastBytes = currentBytes
          lastTime = now
        }

        // 每 5% 更新一次状态，避免太频繁
        if (progress - lastProgress < 0.05) return
        lastProgress = progress

        // A01-005：原来以闭包里的旧 task 为底展开，会把中途写入的 total / 状态字段整体覆盖掉
        // （同一函数上面的持久化分支用的是最新 current）。统一用 current 为底。
        updateItem({
          ...current,
          status: 'run',
          statusText: global.i18n.t('dl_status_running'),
          statusKey: 'dl_status_running',
          progress,
          downloaded: currentBytes,
          total: totalBytes,
          speed,
        })
      },
    })

    attempt.jobIds.add(job.jobId)
    const settle = () => {
      attempt.jobIds.delete(job.jobId)
      resolveAttemptDone(attempt)
    }

    job.promise.then(async(result) => {
      if (!isAttemptActive(task.id, attempt.attemptId)) {
        // 旧代次：丢弃模式清自己的分段；保留模式交给 finalizePreservedAttempt 并入 .part
        if (attempt.cancelMode === 'discard' && segmentPath) void RNFS.unlink(segmentPath).catch(() => {})
        settle()
        resolve()
        return
      }
      if (result.statusCode !== 200 && result.statusCode !== 206) {
        // 下载失败：删除本次临时文件；已下载的 .part 前缀在处理外层错误时决定去留
        if (segmentPath) void RNFS.unlink(segmentPath).catch(() => {})
        else void RNFS.unlink(partPath).catch(() => {})
        settle()
        reject(new Error(`HTTP ${result.statusCode}`))
        return
      }

      try {
        let finalBytes = result.bytesWritten ?? 0
        if (offset > 0 && segmentPath && result.statusCode === 206) {
          const contentRange = getResponseHeader('content-range')
          const match = contentRange.match(/bytes\s+(\d+)-/)
          if (match && Number(match[1]) !== offset) {
            throw new Error(`RANGE_MISMATCH ${contentRange}`)
          }
          await mergeSegmentFile(partPath, segmentPath)
          void RNFS.unlink(segmentPath).catch(() => {})
          finalBytes = offset + (result.bytesWritten ?? 0)
        } else if (offset > 0 && segmentPath && result.statusCode === 200) {
          // 服务端不支持 Range、返回整文件：丢弃旧前缀，用完整响应重新开始
          await RNFS.unlink(partPath).catch(() => {})
          await moveFile(segmentPath, partPath)
          finalBytes = result.bytesWritten ?? 0
        }
        // 下载成功：把缓存文件原子移动到正式路径
        try {
          await moveFile(partPath, filePath)
        } catch (e) {
          void RNFS.unlink(partPath).catch(() => {})
          const err = new Error('E_SAVE') as Error & { code?: string }
          err.code = 'SAVE_FAILED'
          throw err
        }
        if (!isAttemptActive(task.id, attempt.attemptId)) {
          if (!activeAttempts.has(task.id)) void RNFS.unlink(filePath).catch(() => {})
          settle()
          resolve()
          return
        }
        // 写音频标签（异步，失败不影响下载结果）
        void writeAudioTagAsync(filePath, task.metadata.musicInfo)
        const latest = downloadState.list.find(t => t.id === task.id) ?? taskWithPart
        updateItem({
          ...latest,
          isComplate: true,
          status: 'completed',
          statusText: global.i18n.t('dl_status_completed'),
          statusKey: 'dl_status_completed',
          statusParams: undefined,
          error: undefined,
          errorCode: undefined,
          retryCount: 0,
          progress: 1,
          downloaded: finalBytes,
          total: finalBytes,
          speed: '',
          metadata: {
            ...clearPartPath(latest.metadata),
            url,
            fileName: task.metadata.fileName,
            filePath: task.metadata.filePath,
            quality: task.metadata.quality,
            fragment: task.metadata.fragment === true,
            source: onSourceInfo,
          },
        })
        save()
        // 下载完成提醒（可在设置里开关）
        const showNotify = settingState.setting['download.notifyComplete'] ?? true
        if (showNotify) {
          toast(global.i18n.t('dl_toast_downloaded', { name: task.metadata.musicInfo.name }))
          safeVibrate()
        }
        settle()
        resolve()
      } catch (e) {
        if (segmentPath) void RNFS.unlink(segmentPath).catch(() => {})
        settle()
        reject(e)
      }
    }).catch((err) => {
      // 旧 job 晚到的 reject（例如暂停后已立即继续）必须按取消收口，不能把新任务打成失败
      if (!isAttemptActive(task.id, attempt.attemptId)) {
        if (attempt.cancelMode === 'discard' && segmentPath) void RNFS.unlink(segmentPath).catch(() => {})
        settle()
        resolve()
        return
      }
      // 仅清理本次分段；.part 前缀保留，供自动重试/用户继续时 Range 续传
      if (segmentPath) void RNFS.unlink(segmentPath).catch(() => {})
      settle()
      reject(err)
    })
  })
}

const runTask = async(task: LX.Download.ListItem, attempt: RunAttempt) => {
  const attemptId = attempt.attemptId
  updateItem({
    ...task,
    status: 'run',
    statusText: global.i18n.t('dl_status_fetching'),
    statusKey: 'dl_status_fetching',
    statusParams: undefined,
    error: undefined,
    errorCode: undefined,
    speed: '',
  })

  try {
    // 仅 WiFi 下载：非 WiFi 环境下暂停任务，等待用户切换网络后继续
    if (Platform.OS === 'android' && settingState.setting['download.onlyWifi']) {
      const wifi = await isWifiConnected()
      if (!isAttemptActive(task.id, attemptId)) return
      if (!wifi) {
        const current = downloadState.list.find(t => t.id === task.id) ?? task
        updateItem({
          ...current,
          status: 'pause',
          statusText: global.i18n.t('dl_status_wifi_paused'),
          statusKey: 'dl_status_wifi_paused',
          speed: '',
        })
        save()
        return
      }
    }

    if (!isAttemptActive(task.id, attemptId)) return
    // 自动检测歌曲实际支持的最高音质
    const actualQuality = getDownloadQuality(task.metadata.quality, task.metadata.musicInfo)

    // 获取下载url（借鉴 MusicFree：目标音质拿不到链接时按音质序列向下降级尝试）
    const qualityIndex = FULL_QUALITYS_LIST.indexOf(actualQuality)
    const availableQualitys = getAvailableQualitys(task.metadata.musicInfo)
    const candidateQualities = qualityIndex >= 0
      ? FULL_QUALITYS_LIST.slice(qualityIndex).filter(q => availableQualitys.includes(q))
      : [actualQuality]
    let url: string | null = null
    let usedQuality: LX.Quality = actualQuality
    let deliveredFragment = false
    let deliveredSource: LX.Download.DownloadSourceInfo | undefined
    let deliveredLowBitrate: boolean | undefined
    let deliveredConfidence: 'exact' | 'estimated' | 'unknown' = 'exact'
    let lastUrlError: Error | null = null
    for (const quality of candidateQualities.length ? candidateQualities : [actualQuality]) {
      try {
        let deliveredQuality: LX.Quality = quality
        deliveredFragment = false
        deliveredSource = undefined
        deliveredLowBitrate = undefined
        deliveredConfidence = 'exact'
        const u = await getOnlineMusicUrl({
          musicInfo: task.metadata.musicInfo,
          quality,
          isRefresh: true,
          // 下载取链不记作用户播放/预加载；健康摘要按 context=download 单独分桶
          recordPlay: false,
          context: 'download',
          onQuality: (q, meta) => {
            deliveredQuality = q
            deliveredLowBitrate = meta?.lowBitrate
            deliveredConfidence = meta?.qualityConfidence ?? 'exact'
          },
          onFragment: (f) => { deliveredFragment = f },
          onSource: (s) => {
            if (!s) return
            deliveredSource = {
              id: s.id,
              name: s.name,
              platform: s.platform,
              fragment: s.fragment,
              lowBitrate: s.lowBitrate,
              qualityConfidence: s.qualityConfidence,
            }
          },
        })
        if (!isAttemptActive(task.id, attemptId)) return
        if (u) {
          url = u
          // 源可能按自己的降档链返回更低档（type=128k），下载标签必须跟随实际交付档。
          usedQuality = deliveredQuality
          break
        }
      } catch (e) {
        if (!isAttemptActive(task.id, attemptId)) return
        const code = (e as { code?: string } | null)?.code
        // 未授权直接抛给外层标记 license，不做降档重试
        if (code === 'LICENSE') throw e
        // 该音质获取失败，继续向下降级；记录最后一个错误便于排查
        lastUrlError = e as Error
      }
    }
    if (!url) {
      const reasonMsg = `${global.i18n.t('dl_err_fetch_url')}${lastUrlError ? `：${lastUrlError.message}` : ''}`
      const rawCode = typeof (lastUrlError as { code?: unknown } | null)?.code === 'string' ? (lastUrlError as { code?: string }).code! : ''
      const rawMsg = lastUrlError?.message ?? ''
      const networkFailure = ['ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE'].includes(rawCode) || /HTTP 5\d\d|ERR_NETWORK|Network request failed|timeout|timed out/i.test(rawMsg)
      if (networkFailure) throw Object.assign(new Error(reasonMsg), { code: rawCode || 'NETWORK' })
      throw makeError(reasonMsg, 'NO_SOURCE')
    }

    if (!isAttemptActive(task.id, attemptId)) return
    // 准备目录和文件名
    const dir = await getDownloadDir()
    if (!isAttemptActive(task.id, attemptId)) return
    // 存储空间检查（借鉴 MusicFree）：按目标卷剩余空间 + 任务已知大小；空间不足直接失败，不进入下载。
    // 续传时已有 .part 前缀占用空间，只需为剩余字节留空间。
    let retainedBytes = 0
    const existingPath = task.metadata.filePath || `${dir}/${task.metadata.fileName || ''}`
    if (existingPath && !existingPath.endsWith('/')) {
      try { retainedBytes = Number((await RNFS.stat(stablePartPath(existingPath)))?.size) || 0 } catch (e) {}
    }
    const remainingExpected = task.total > 0 ? Math.max(0, task.total - retainedBytes) : 0
    const hasFreeSpace = await checkFreeSpace(remainingExpected, dir)
    if (!isAttemptActive(task.id, attemptId)) return
    if (!hasFreeSpace) throw makeError(global.i18n.t('dl_err_no_space'), 'NO_SPACE')
    const fileName = buildFileName(task.metadata.musicInfo, url, usedQuality, deliveredFragment)
    let finalFileName = fileName
    let filePath = `${dir}/${fileName}`

    // 同名冲突：不同歌曲共用同一模板时不能直接把现有文件当成自己的文件（会 skip 错绑、删除时误删另一首）。
    // 追加基于 source:id 的稳定短后缀，再检查/询问；同 id 再次冲突仍可走替换/跳过。
    const baseExists = await existsFile(filePath)
    if (!isAttemptActive(task.id, attemptId)) return
    if (baseExists) {
      const suffixedName = appendCollisionSuffix(fileName, task.metadata.musicInfo)
      finalFileName = suffixedName
      filePath = `${dir}/${suffixedName}`
    }

    // 检查文件是否已存在且是完整文件（借鉴 lx-music-desktop 的判定：
    // 已知预期大小（total>0）时须完整；未知时以 size>100 为有效文件，更小的视为残件）
    const fileExists = await existsFile(filePath)
    if (!isAttemptActive(task.id, attemptId)) return
    if (fileExists) {
      try {
        const stat = await RNFS.stat(filePath)
        if (!isAttemptActive(task.id, attemptId)) return
        const expectedTotal = task.total > 0 ? task.total : null
        const isComplete = expectedTotal ? stat.size >= expectedTotal : stat.size > 100
        if (isComplete) {
          // 借鉴 Spotube：完整文件已存在时让用户选择替换/跳过（不直接覆盖）
          const action = await confirmReplaceFile(task.metadata.musicInfo.name)
          if (!isAttemptActive(task.id, attemptId)) return
          if (action === 'skip') {
            updateItem({
              ...task,
              isComplate: true,
              status: 'completed',
              statusText: global.i18n.t('dl_status_completed'),
              statusKey: 'dl_status_completed',
              statusParams: undefined,
              error: undefined,
              errorCode: undefined,
              retryCount: 0,
              progress: 1,
              downloaded: stat.size,
              total: stat.size,
              speed: '',
              metadata: {
                ...clearPartPath(task.metadata),
                url,
                fileName: finalFileName,
                filePath,
                quality: usedQuality,
                fragment: deliveredFragment,
                source: deliveredSource ?? {
                  id: '',
                  name: '',
                  platform: task.metadata.musicInfo.source,
                  fragment: deliveredFragment,
                  lowBitrate: deliveredLowBitrate,
                  qualityConfidence: deliveredConfidence,
                },
              },
            })
            save()
            const showNotify = settingState.setting['download.notifyComplete'] ?? true
            if (showNotify) {
              toast(global.i18n.t('dl_toast_file_exists', { name: task.metadata.musicInfo.name }))
              safeVibrate()
            }
            return
          }
          // 用户选择替换：删除旧文件与旧 .part 后重新下载
          try { await RNFS.unlink(filePath) } catch (e) {}
          void RNFS.unlink(stablePartPath(filePath)).catch(() => {})
          if (!isAttemptActive(task.id, attemptId)) return
        } else {
          // 目标路径残件：删除后重新下载（续传前缀在单独的 .part 文件，不受影响）
          try { await RNFS.unlink(filePath) } catch (e) {}
          if (!isAttemptActive(task.id, attemptId)) return
        }
      } catch (e) {
        // stat 失败按文件不存在处理，继续下载
      }
    }

    if (!isAttemptActive(task.id, attemptId)) return
    // 开始真正下载
    const sourceInfo: LX.Download.DownloadSourceInfo = deliveredSource ?? {
      id: '',
      name: '',
      platform: task.metadata.musicInfo.source,
      fragment: deliveredFragment,
      lowBitrate: deliveredLowBitrate,
      qualityConfidence: deliveredConfidence,
    }
    sourceInfo.fragment = deliveredFragment
    await runDownload({
      ...task,
      metadata: {
        ...task.metadata,
        url,
        fileName: finalFileName,
        filePath,
        quality: usedQuality,
        fragment: deliveredFragment,
        source: sourceInfo,
      },
    }, attempt, sourceInfo)
  } catch (err) {
    // 暂停/删除发生在 await 窗口期时，错误是停止下载的副产物，不能覆盖暂停状态
    if (!isAttemptActive(task.id, attemptId)) return
    // 只认结构化 code / 底层技术字面量，不依赖界面语言文案
    const errorMsg = (err as Error)?.message ?? ''
    const rawCode = (err as { code?: unknown } | null)?.code
    const errCode = typeof rawCode === 'string' ? rawCode : ''
    const failReason: LX.Download.DownloadErrorReason = classifyDownloadFailure(errorMsg, errCode)
    const retryCount = task.retryCount ?? 0
    const current = downloadState.list.find(t => t.id === task.id) ?? task
    // 只有网络类错误自动重试；权限/空间/无源/未授权/未知错误直接失败，避免无意义重试
    if (failReason === 'network' && settingState.setting['download.autoRetry'] && retryCount < MAX_RETRY_COUNT) {
      // 网络失败保留 .part 前缀与已下载进度，等待下一次退避重试时 Range 续传
      updateItem({
        ...current,
        retryCount: retryCount + 1,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_retrying', { num: retryCount + 1, max: MAX_RETRY_COUNT }),
        statusKey: 'dl_status_retrying',
        statusParams: { num: retryCount + 1, max: MAX_RETRY_COUNT },
        error: errorMsg,
        errorCode: failReason,
        speed: '',
        metadata: current.metadata.partPath ? current.metadata : { ...current.metadata, partPath: current.metadata.filePath ? stablePartPath(current.metadata.filePath) : undefined },
      })
      save()
      scheduleRetry(task.id, RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)])
    } else {
      cleanupResumeFiles(current)
      failTask(current, err, failReason)
    }
  } finally {
    if (activeAttempts.get(task.id)?.attemptId === attemptId) activeAttempts.delete(task.id)
    void startNext()
  }
}

const startNext = async() => {
  // 未授权不启动任何下载（恢复/新加任务都保留 waiting，激活后 resumeDownloadsAfterLicense 唤醒）
  if (!await isUnlocked()) return
  // 按设置的并发数启动下载任务
  const maxTask = Math.max(1, settingState.setting['download.maxTask'] || 1)
  while (activeAttempts.size < maxTask) {
    const task = downloadState.list.find(t => !t.isComplate && t.status === 'waiting' && !retryTimers.has(t.id) && !pendingFinalizes.has(t.id))
    if (!task) break
    let resolveDone!: () => void
    const done = new Promise<void>((resolve) => { resolveDone = resolve })
    const attempt: RunAttempt = {
      attemptId: ++attemptSeq,
      taskId: task.id,
      jobIds: new Set(),
      cancelMode: 'active',
      done,
      resolveDone,
      doneResolved: false,
    }
    activeAttempts.set(task.id, attempt)
    void runTask(task, attempt)
  }
}

/** 激活成功后唤醒等待中的下载队列（由 core/license reloadSources 调用） */
export const resumeDownloadsAfterLicense = () => {
  void startNext()
}

/**
 * 添加下载任务
 */
export const startDownload = async(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality = settingState.setting['player.playQuality']) => {
  if (!await isUnlocked()) {
    toast(global.i18n.t('dl_fail_license'), 'long')
    return
  }
  const taskId = musicInfo.id
  const exists = downloadState.list.find(t => t.id === taskId)
  if (exists) {
    if (exists.isComplate) {
      toast(global.i18n.t('toast_download_already_done'))
    } else {
      toast(global.i18n.t('toast_download_in_queue'))
    }
    return
  }

  const task: LX.Download.ListItem = {
    id: taskId,
    isComplate: false,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    downloaded: 0,
    total: 0,
    progress: 0,
    speed: '',
    metadata: {
      musicInfo,
      url: null,
      quality,
      ext: 'mp3',
      fileName: '',
      filePath: '',
    },
  }

  downloadActions.addItem(task)
  save()
  void startNext()
  toast(global.i18n.t('toast_added_to_queue'))
}

/**
 * 批量下载
 */
export const startBatchDownload = async(musicList: LX.Music.MusicInfoOnline[], quality: LX.Quality = settingState.setting['player.playQuality']) => {
  if (!await isUnlocked()) {
    toast(global.i18n.t('dl_fail_license'), 'long')
    return
  }
  let added = 0
  for (const musicInfo of musicList) {
    const taskId = musicInfo.id
    const exists = downloadState.list.find(t => t.id === taskId)
    if (exists) continue

    const task: LX.Download.ListItem = {
      id: taskId,
      isComplate: false,
      status: 'waiting',
      statusText: global.i18n.t('dl_status_waiting'),
      statusKey: 'dl_status_waiting',
      downloaded: 0,
      total: 0,
      progress: 0,
      speed: '',
      metadata: {
        musicInfo,
        url: null,
        quality,
        ext: 'mp3',
        fileName: '',
        filePath: '',
      },
    }
    downloadActions.addItem(task)
    added++
  }
  save()
  void startNext()
  if (added > 0) toast(global.i18n.t('dl_toast_added_count', { count: added }))
}

/**
 * 重试下载失败的任务（丢弃旧 .part，从头开始）
 */
export const retryDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task) return
  clearRetryTimer(taskId)
  void cancelTaskAttempt(taskId, 'discard')
  const pendingRetry = pendingFinalizes.get(taskId)
  if (pendingRetry) await pendingRetry.catch(() => {})
  cleanupResumeFiles(task)
  toast(global.i18n.t('toast_retrying_download'))
  updateItem({
    ...task,
    retryCount: 0,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    statusParams: undefined,
    error: '',
    errorCode: undefined,
    speed: '',
    progress: 0,
    downloaded: 0,
    total: 0,
    metadata: clearPartPath(task.metadata),
  })
  save()
  void startNext()
}

/**
 * 暂停下载（真正停止底层下载任务；保留 .part 前缀供断点续传）
 */
export const pauseDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || task.isComplate || task.status === 'pause' || task.status === 'error') return

  // 先失效代次/清重试定时器，再停止底层下载并标记暂停；旧 job 晚到回调不会覆盖暂停状态
  void cancelTaskAttempt(taskId, 'preserve')
  updateItem({
    ...task,
    status: 'pause',
    statusText: global.i18n.t('dl_status_paused'),
    statusKey: 'dl_status_paused',
    statusParams: undefined,
    speed: '',
  })
  save()
  toast(global.i18n.t('toast_paused'))
}

/**
 * 继续下载（从保留的 .part 前缀 Range 续传）
 */
export const resumeDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || task.isComplate) return
  void cancelTaskAttempt(taskId, 'preserve')
  const pending = pendingFinalizes.get(taskId)
  if (pending) await pending.catch(() => {})
  const latest = downloadState.list.find(t => t.id === taskId) ?? task
  updateItem({
    ...latest,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    statusParams: undefined,
    retryCount: 0,
    error: '',
    errorCode: undefined,
    speed: '',
  })
  save()
  void startNext()
}

// b64 目录迁移：老版本下载文件散在 Download/lx-music 根目录 → 迁移到 music/ 子目录，
// 并同步更新下载记录里的 filePath（绝对路径）——只迁移一次，幂等（已存在 music/ 下的不动）
export const migrateDownloadDir = async() => {
  try {
    if (!await checkStoragePermissions()) {
      // Android 11+ 用全文件权限判断
      if (!await isExternalStorageManager()) return
    }
    const oldRoot = RNFS.DownloadDirectoryPath + '/lx-music'
    const musicDir = oldRoot + '/music'
    if (!await RNFS.exists(oldRoot)) return
    if (!await RNFS.exists(musicDir)) await RNFS.mkdir(musicDir)
    const items = await RNFS.readDir(oldRoot)
    const oldPrefix = oldRoot + '/'
    let movedAny = false
    for (const item of items) {
      // 只迁移文件（跳过 logs/ music/ 等子目录）
      if (item.isFile()) {
        try {
          await RNFS.moveFile(item.path, musicDir + '/' + item.name)
          movedAny = true
        } catch (e) {}
      }
    }
    // 同步更新下载记录 filePath：旧前缀 Download/lx-music/ → Download/lx-music/music/
    // 直接从存储读记录（不依赖内存 downloadState.list——initDownloadList 是 void 异步，可能未完成）
    if (movedAny) {
      const stored = await getData<LX.Download.ListItem[]>(DOWNLOAD_STORAGE_KEY)
      if (stored?.length) {
        let changed = false
        const updated = stored.map(t => {
          // filePath 在 metadata 下，旧实现读的是顶层字段（永远 undefined），迁移后记录不会更新
          const oldPath = t.metadata?.filePath
          const oldPartPath = t.metadata?.partPath
          const nextFile = oldPath?.startsWith(oldPrefix) && !oldPath.startsWith(musicDir + '/')
            ? musicDir + '/' + oldPath.slice(oldPrefix.length)
            : oldPath
          const nextPart = oldPartPath?.startsWith(oldPrefix) && !oldPartPath.startsWith(musicDir + '/')
            ? musicDir + '/' + oldPartPath.slice(oldPrefix.length)
            : oldPartPath
          if (nextFile !== oldPath || nextPart !== oldPartPath) {
            changed = true
            return { ...t, metadata: { ...t.metadata, filePath: nextFile, partPath: nextPart } }
          }
          return t
        })
        if (changed) {
          // 迁移写回同样剥离 statusText，否则旧中文会从这条旁路继续留在存储里
          await saveData(DOWNLOAD_STORAGE_KEY, updated.map(stripStatusText))
          // 若内存列表已加载，同步更新
          // A01-003：必须走 action —— 直接给 state.list 赋值不会 emit `downloadListUpdated`，
          // 已加载的下载页 UI（useDownloadList 只在事件里更新）会停在迁移前的旧路径，点开报文件不存在。
          if (downloadState.list.length) downloadActions.setList(updated)
        }
      }
    }
  } catch (e) {}
}

// 初始化：从存储恢复下载列表
export const initDownloadList = async() => {
  if (!configListenerBound && typeof global !== 'undefined' && (global as { state_event?: { on?: (event: string, handler: (keys: string[]) => void) => void } }).state_event?.on) {
    configListenerBound = true
    global.state_event.on('configUpdated', (keys: string[]) => {
      if (Array.isArray(keys) && (keys.includes('download.maxTask') || keys.includes('download.autoStartOnLaunch'))) void startNext()
    })
  }
  const list = await getData<LX.Download.ListItem[]>(DOWNLOAD_STORAGE_KEY)
  const autoStartSetting = settingState.setting['download.autoStartOnLaunch']
  const autoStart = typeof autoStartSetting === 'boolean' ? autoStartSetting : true
  if (list) {
    let changed = false
    const restored: LX.Download.ListItem[] = []
    for (const t of list) {
      let item = t
      const metadata: LX.Download.ListItem['metadata'] | undefined = t.metadata
      const targetFilePath = metadata?.filePath
      const stablePart = targetFilePath ? stablePartPath(targetFilePath) : ''
      // 旧版 attemptId 临时文件不可复用：删掉；稳定 .part 前缀保留供断点续传
      if (metadata?.partPath && metadata.partPath !== stablePart) {
        void RNFS.unlink(metadata.partPath).catch(() => {})
        changed = true
        item = { ...item, metadata: clearPartPath(metadata) }
      }
      let retainedBytes = 0
      if (!item.isComplate && stablePart) {
        try {
          const stat = await RNFS.stat(stablePart)
          retainedBytes = Number(stat?.size) || 0
        } catch (e) {}
      }
      if (retainedBytes > 0) {
        if (item.metadata.partPath !== stablePart) {
          changed = true
          item = { ...item, metadata: { ...item.metadata, partPath: stablePart } }
        }
        const total = item.total > 0 ? item.total : 0
        const progress = total > 0 ? Math.min(0.99, retainedBytes / total) : 0
        if (item.downloaded !== retainedBytes || item.progress !== progress) {
          changed = true
          item = { ...item, downloaded: retainedBytes, progress }
        }
      }
      if (!item.isComplate && item.status === 'run') {
        changed = true
        item = {
          ...item,
          status: autoStart ? 'waiting' as const : 'pause' as const,
          // statusKey 必须一起改：UI 优先读 statusKey，只改 status 会继续显示上一轮的
          // 「获取歌曲信息…」「等待重试 1/3」，看起来永远卡住
          statusText: global.i18n.t(autoStart ? 'dl_status_waiting' : 'dl_status_paused'),
          statusKey: autoStart ? 'dl_status_waiting' : 'dl_status_paused',
          statusParams: undefined,
          speed: '',
          error: '',
          errorCode: undefined,
          // 有 .part 前缀时保留 downloaded/progress（续传展示），无前缀归零
          progress: retainedBytes > 0 && item.total > 0 ? Math.min(0.99, retainedBytes / item.total) : 0,
          downloaded: retainedBytes,
        }
      } else if (!autoStart && !item.isComplate && item.status === 'waiting') {
        changed = true
        item = {
          ...item,
          status: 'pause',
          statusText: global.i18n.t('dl_status_paused'),
          statusKey: 'dl_status_paused',
          statusParams: undefined,
          speed: '',
        }
      }
      restored.push(item)
    }
    downloadActions.setList(restored)
    if (changed) save()
  }
  // 启动时继续处理等待中的任务（关闭自动继续时等待任务已转为 pause，不会自动开跑）
  if (autoStart) void startNext()
}

/**
 * 删除下载任务（同时删除已下载的文件与临时残件）
 */
export const removeDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task) return
  // 如果正在下载，先使代次失效并停止底层任务（旧 job 晚到回调不再影响状态）
  void cancelTaskAttempt(taskId, 'discard')
  const pendingRemove = pendingFinalizes.get(taskId)
  if (pendingRemove) await pendingRemove.catch(() => {})
  // 清理临时残件（当前 .part 前缀、metadata 记录路径与旧版固定 .part）
  const partPaths = new Set<string>()
  if (task.metadata.partPath) partPaths.add(task.metadata.partPath)
  if (task.metadata.filePath) {
    partPaths.add(stablePartPath(task.metadata.filePath))
    partPaths.add(`${task.metadata.filePath}.part`)
  }
  for (const partPath of partPaths) {
    try { await RNFS.unlink(partPath) } catch (e) {}
  }
  // 如果已经下载完成，删除文件
  if (task.isComplate && task.metadata.filePath) {
    try { await unlink(task.metadata.filePath) } catch (e) {}
  }
  downloadActions.removeItem(taskId)
  save()
}

/**
 * 全部暂停：只暂停 run/waiting，不把 error 失败任务改成 pause；保留 .part 前缀
 */
export const pauseAllDownload = async() => {
  for (const task of downloadState.list) {
    if (task.isComplate) continue
    if (task.status !== 'run' && task.status !== 'waiting') continue
    void cancelTaskAttempt(task.id, 'preserve')
    updateItem({
      ...task,
      status: 'pause',
      statusText: global.i18n.t('dl_status_paused'),
      statusKey: 'dl_status_paused',
      statusParams: undefined,
      speed: '',
    })
  }
  save()
  toast(global.i18n.t('toast_paused_all'))
}

/**
 * 全部继续（等待暂停任务的 .part 收尾后重新入队，从保留前缀续传）
 */
export const resumeAllDownload = async() => {
  for (const task of downloadState.list) {
    if (!task.isComplate && task.status === 'pause') {
      const pending = pendingFinalizes.get(task.id)
      if (pending) await pending.catch(() => {})
      const latest = downloadState.list.find(t => t.id === task.id) ?? task
      updateItem({
        ...latest,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_waiting'),
        statusKey: 'dl_status_waiting',
        statusParams: undefined,
        retryCount: 0,
        error: '',
        errorCode: undefined,
        speed: '',
      })
    }
  }
  save()
  void startNext()
  toast(global.i18n.t('toast_resumed_all'))
}
