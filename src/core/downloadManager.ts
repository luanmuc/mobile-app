import { Platform, Linking, Share, Alert, Vibration } from 'react-native'
import RNFS from 'react-native-fs'
import { LIST_IDS, storageDataPrefix } from '@/config/constant'
import { getData, saveData } from '@/plugins/storage'
import downloadActions from '@/store/download/action'
import downloadState from '@/store/download/state'
import settingState from '@/store/setting/state'
import { getMusicUrl as getOnlineMusicUrl } from '@/core/music/online'
import { getAvailableQualitys, getDownloadQuality, FULL_QUALITYS_LIST } from '@/core/music/utils'
import { toast, requestStoragePermission, checkStoragePermissions } from '@/utils/tools'
import { formatFileNameTemplate } from '@/utils/fileNameTemplate'
import { existsFile, moveFile, unlink } from '@/utils/fs'
import { playList } from '@/core/player/player'
import { isUnlocked } from '@/core/license'
import {
  shareFile as nativeShareFile,
  getWIFIIPV4Address,
  openFileInFileManager,
  writeAudioTag,
  isExternalStorageManager,
  getFreeSpace as getNativeFreeSpace,
} from '@/utils/nativeModules/utils'

const DOWNLOAD_STORAGE_KEY = storageDataPrefix.downloadList

// 每次下载尝试一个自增代次（attemptId）：暂停/删除/重试都会使旧代次失效，
// 旧 job 晚到的 progress/then/catch 只能清理自己的临时文件，不能再改任务状态或触碰新 attempt。
interface RunAttempt {
  attemptId: number
  taskId: string
  jobIds: Set<number>
}
let attemptSeq = 0
const activeAttempts = new Map<string, RunAttempt>()
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>()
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

const cancelTaskAttempt = (taskId: string) => {
  clearRetryTimer(taskId)
  const attempt = activeAttempts.get(taskId)
  if (!attempt) return
  // 先摘除当前代次：之后任何 await 回来的旧代码都会看到 isAttemptActive === false
  activeAttempts.delete(taskId)
  for (const jobId of attempt.jobIds) {
    try { RNFS.stopDownload(jobId) } catch (e) {}
  }
  attempt.jobIds.clear()
}

const cancelAllAttempts = () => {
  for (const taskId of [...activeAttempts.keys()]) cancelTaskAttempt(taskId)
}

const MAX_RETRY_COUNT = 3
// 退避重试间隔：仅网络类错误自动重试；连续失败按 1s / 3s / 9s 退避
const RETRY_DELAYS_MS = [1000, 3000, 9000]

// 带错误码的业务错误：失败分类只认 code，不再靠中文子串判断
const makeError = (message: string, code: 'PERMISSION' | 'NO_SPACE' | 'NO_SOURCE' | 'NO_URL' | 'LICENSE') =>
  Object.assign(new Error(message), { code })

const stripStatusText = (item: LX.Download.ListItem): LX.Download.ListItem => {
  // statusText 是旧版持久化字段；新版 UI 以 statusKey 为准。落盘前剥离，
  // 避免切到英文/繁体后旧中文从存储里漏到界面。
  const copy: Partial<LX.Download.ListItem> = { ...item }
  delete copy.statusText
  return copy as LX.Download.ListItem
}

const clearPartPath = (metadata: LX.Download.ListItem['metadata']): LX.Download.ListItem['metadata'] => {
  if (!metadata.partPath) return metadata
  const copy = { ...metadata }
  delete copy.partPath
  return copy
}

const save = () => {
  void saveData(DOWNLOAD_STORAGE_KEY, downloadState.list.map(stripStatusText))
}

const updateItem = (item: LX.Download.ListItem) => {
  downloadActions.updateItem(item)
}

// 失败原因按当前语言渲染（旧版把中文直接写进存储，切换语言后会残留中文）
const getFailReasonText = (reason: LX.Download.DownloadErrorReason): string => {
  switch (reason) {
    case 'network': return global.i18n.t('dl_fail_network')
    case 'cellular': return global.i18n.t('dl_fail_cellular')
    case 'noSource': return global.i18n.t('dl_fail_noSource')
    case 'noWrite': return global.i18n.t('dl_fail_noWrite')
    case 'noSpace': return global.i18n.t('dl_fail_noSpace')
    case 'license': return global.i18n.t('dl_fail_license')
    default: return global.i18n.t('dl_fail_unknown')
  }
}

const failTask = (task: LX.Download.ListItem, err: any, failReason: LX.Download.DownloadErrorReason = 'unknown') => {
  // error 只存原始信息（HTTP 码 / 异常文本），中文部分交给 UI 按语言渲染，
  // 否则切到英文/繁体后这条失败原因仍然是简体
  const errMsg = (err as Error)?.message ?? ''
  const current = downloadState.list.find(t => t.id === task.id) ?? task
  updateItem({
    ...current,
    status: 'error',
    statusText: global.i18n.t('dl_status_error'),
    statusKey: 'dl_status_error',
    statusParams: undefined,
    error: errMsg,
    errorCode: failReason,
    speed: '',
    metadata: clearPartPath(current.metadata),
  })
  save()
  // 下载失败立即提示原因（含"权限/链接/空间/授权"等具体原因），避免只显示"重试"让用户无从下手
  const reasonText = getFailReasonText(failReason)
  const status = global.i18n.t('dl_status_error')
  toast(errMsg ? global.i18n.t('dl_error_status_detail', { status, reason: reasonText, detail: errMsg }) : global.i18n.t('dl_error_status', { status, reason: reasonText }), 'long')
}

// 格式化下载速度
const formatSpeed = (bytesPerSec: number): string => {
  if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return ''
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / 1024 / 1024).toFixed(2)} MB/s`
  return `${Math.round(bytesPerSec / 1024)} KB/s`
}

// 安全震动：部分机型/系统缺少 VIBRATE 权限或震动机不可用时，
// vibrate 可能抛 SecurityException，必须兜底，避免下载完成时崩溃
const safeVibrate = (duration: number = 200) => {
  try {
    Vibration.vibrate(duration)
  } catch (e) {
    // 忽略震动失败
  }
}

// 查目标目录所在卷的剩余空间：优先原生 StatFs（支持 SD 卡/自定义目录），回退 RNFS.getFSInfo
const getAvailableSpace = async(dir?: string): Promise<number | null> => {
  if (dir && typeof getNativeFreeSpace === 'function') {
    try {
      const free = await getNativeFreeSpace(dir)
      if (typeof free === 'number' && isFinite(free) && free > 0) return free
    } catch (e) {}
  }
  try {
    const info = await RNFS.getFSInfo()
    const freeSpace = info?.freeSpace
    // 部分机型/ROM 的 getFSInfo 返回 0 或异常值，此时不应误判为空间不足阻断下载
    if (freeSpace == null || !isFinite(freeSpace) || freeSpace <= 0) return null
    return freeSpace
  } catch (e) {
    return null
  }
}

// 存储空间检查（借鉴 MusicFree checkStorage）：除 100MB 安全余量外，已知任务大小也要预留
const MIN_FREE_SPACE = 100 * 1024 * 1024
const checkFreeSpace = async(expectedBytes: number = 0, dir?: string): Promise<boolean> => {
  const freeSpace = await getAvailableSpace(dir)
  if (freeSpace == null) return true
  return freeSpace >= MIN_FREE_SPACE + Math.max(0, expectedBytes)
}

// 是否处于 WiFi 环境（Android 原生探测，非 Android 恒为 true）
const isWifiConnected = async(): Promise<boolean> => {
  if (Platform.OS !== 'android') return true
  try {
    const ip = await getWIFIIPV4Address()
    return !!ip && ip !== '0.0.0.0'
  } catch (e) {
    return true
  }
}

const promptAllFilesPermission = async(): Promise<void> => {
  const wantOpen = await new Promise<boolean>((resolve) => {
    Alert.alert(
      global.i18n.t('dl_alert_all_files_title'),
      global.i18n.t('dl_alert_all_files_msg'),
      [
        { text: global.i18n.t('cancel'), onPress: () => { resolve(false) } },
        { text: global.i18n.t('dl_alert_all_files_open'), onPress: () => { resolve(true) } },
      ],
    )
  })
  if (wantOpen) void Linking.openSettings()
}

// 获取下载目录（公共下载目录或用户自定义目录）
const getDownloadDir = async(): Promise<string> => {
  const customDir = settingState.setting['download.dir']
  if (customDir) {
    // 保留底层错误码（EACCES 等），由失败分类统一映射 noWrite
    await RNFS.mkdir(customDir)
    // 目录存在≠可写（只读挂载、被系统回收的 SD 卡常见）：写探针文件确认，失败即提示换目录，
    // 不要把错误拖到真正下载时才暴露
    try {
      const probe = `${customDir}/.lxwrite`
      await RNFS.writeFile(probe, 'w', 'utf8')
      await RNFS.unlink(probe)
    } catch (e) {
      throw makeError(global.i18n.t('dl_err_dir_not_writable'), 'PERMISSION')
    }
    return customDir
  }

  const sdkInt = Number(Platform.Version)

  // Android 10 及以下：申请普通存储权限后可直接写公共目录
  if (Platform.OS === 'android' && sdkInt < 30) {
    const granted = await requestStoragePermission()
    if (granted !== true) throw makeError(global.i18n.t('dl_err_no_storage_permission'), 'PERMISSION')
  }

  // Android 11+：向公共下载目录直接写入必须拥有"所有文件访问"权限。
  // RNFS.mkdir 在目录已存在时会直接 resolve(true)，所以必须先查权限，避免旧目录绕过权限引导。
  const dir = `${RNFS.DownloadDirectoryPath}/lx-music/music`
  if (Platform.OS === 'android' && sdkInt >= 30) {
    const isManager = await isExternalStorageManager()
    if (!isManager) {
      await promptAllFilesPermission()
      throw makeError(global.i18n.t('dl_alert_all_files_title'), 'PERMISSION')
    }
  }
  try {
    await RNFS.mkdir(dir)
    return dir
  } catch (e) {
    if (Platform.OS === 'android' && sdkInt >= 30) {
      await promptAllFilesPermission()
      throw makeError(global.i18n.t('dl_alert_all_files_title'), 'PERMISSION')
    }
    throw e
  }
}

const invalidFileNameChars = /[\\/:*?"<>|]+/g

// 按 UTF-8 字节数截断：文件系统单段名上限常见 255 字节，中文 3 字节/字、emoji 4 字节/字，
// 只按“字数”截断（旧实现 slice(0,80)）在长中文名+emoji 时会超限，导致 ENAMETOOLONG 下载失败
const trimToBytes = (text: string, maxBytes: number): string => {
  if (!text) return ''
  let bytes = 0
  let out = ''
  for (const ch of text) {
    // 手算 UTF-8 字节数：Hermes 没有 Node 的 Buffer，用 Buffer.byteLength 会直接崩
    const code = ch.codePointAt(0) ?? 0
    const chBytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    if (bytes + chBytes > maxBytes) break
    bytes += chBytes
    out += ch
  }
  return out
}

const resolveExtFromQuality = (quality: LX.Quality): LX.Download.FileExt => {
  switch (String(quality)) {
    case 'flac':
    case 'flac24bit':
      return 'flac'
    case 'wav':
      return 'wav'
    case 'ape':
      return 'ape'
    default:
      return 'mp3'
  }
}

const buildFileName = (musicInfo: LX.Music.MusicInfoOnline, url: string, quality: LX.Quality, fragment = false): string => {
  // 遵循「下载设置 - 文件命名」模板（{title}/{artist} 占位符，旧「歌名/歌手」自动迁移）
  const name = trimToBytes(formatFileNameTemplate(settingState.setting['download.fileName'], musicInfo).replace(invalidFileNameChars, '_').trim(), 100).trim() || 'untitled'
  const extMatch = url.match(/\.(flac|mp3|m4a|aac|wav|ogg|opus|ape)(?:\?|#|$)/i)
  const ext: LX.Download.FileExt = extMatch ? extMatch[1].toLowerCase() as LX.Download.FileExt : resolveExtFromQuality(quality)
  // 文件名带音质标识，避免同一首歌不同音质互相覆盖
  const qualityTag = quality && quality !== '128k' ? ` [${quality}]` : ''
  const fragmentTag = fragment ? ' [试听]' : ''
  return `${name}${fragmentTag}${qualityTag}.${ext}`
}

// 同名文件冲突时追加稳定短 hash（来自 source:id），避免不同歌曲因模板撞名而互相覆盖/绑定
const appendCollisionSuffix = (fileName: string, musicInfo: LX.Music.MusicInfoOnline): string => {
  const seed = `${musicInfo.source ?? ''}:${musicInfo.id ?? ''}`
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  const suffix = (hash >>> 0).toString(36).slice(0, 6)
  const dotIndex = fileName.lastIndexOf('.')
  return dotIndex > 0
    ? `${fileName.slice(0, dotIndex)} [${suffix}]${fileName.slice(dotIndex)}`
    : `${fileName} [${suffix}]`
}

// 是否已选择"全部替换"已存在的文件（本次会话内生效，借鉴 Spotube ReplaceDownloadedDialog）
let replaceAllDownloads = false

/**
 * 文件已存在时询问用户如何处理（借鉴 Spotube）
 * @returns 'replace' 替换后重新下载 | 'skip' 跳过并标记为已完成
 */
const confirmReplaceFile = async(name: string): Promise<'replace' | 'skip'> => {
  if (replaceAllDownloads) return Promise.resolve('replace')
  return new Promise((resolve) => {
    Alert.alert(global.i18n.t('dl_alert_file_exists_title'), global.i18n.t('dl_alert_file_exists_msg', { name }), [
      { text: global.i18n.t('dl_btn_skip'), style: 'cancel', onPress: () => { resolve('skip') } },
      { text: global.i18n.t('dl_btn_replace_all'), onPress: () => { replaceAllDownloads = true; resolve('replace') } },
      { text: global.i18n.t('dl_btn_replace'), onPress: () => { resolve('replace') } },
    ])
  })
}

// 下载完成后写入音频标签（借鉴 Spotube 写元数据；失败不影响下载结果）
// 封面下载兜底超时：超时即停掉底层任务，避免一条慢 CDN 把「已完成」拖住
const COVER_TIMEOUT_MS = 10_000

const writeAudioTagAsync = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline) => {
  try {
    // 封面：下载到临时文件后随标签写入
    let coverPath = ''
    // G-A07：`picUrl` 已在 `MusicInfoMetaBase` 上声明，这里原先的 `as any` 是多余的，去掉后 TS 仍可校验字段名
    const picUrl = musicInfo.meta?.picUrl
    let tmpCover = ''
    if (picUrl) {
      tmpCover = `${RNFS.TemporaryDirectoryPath}/lx-cover-${Date.now()}.jpg`
      try {
        const job = RNFS.downloadFile({ fromUrl: picUrl, toFile: tmpCover })
        // 封面只是锦上添花：CDN 卡住会把"已完成"拖住，COVER_TIMEOUT_MS 后放弃并停掉底层任务
        let coverTimer: ReturnType<typeof setTimeout> | undefined
        let coverStatusCode = 0
        try {
          const res = await Promise.race([
            job.promise,
            new Promise<never>((_resolve, reject) => {
              coverTimer = setTimeout(() => {
                try { RNFS.stopDownload(job.jobId) } catch (e) {}
                reject(new Error('cover timeout'))
              }, COVER_TIMEOUT_MS)
            }),
          ])
          coverStatusCode = res.statusCode
        } finally {
          // 封面下载胜出后清掉兜底定时器，否则到点会 reject 一个无人监听的 Promise
          if (coverTimer != null) clearTimeout(coverTimer)
        }
        if (coverStatusCode === 200 || coverStatusCode === 206) coverPath = tmpCover
      } catch (e) {
        // 封面下载失败则跳过封面，只写文本标签
      }
    }
    try {
      await writeAudioTag(
        filePath,
        musicInfo.name ?? '',
        musicInfo.singer ?? '',
        String((musicInfo.meta as { albumName?: unknown })?.albumName ?? ''),
        coverPath,
      )
    } finally {
      // 无论标签写入成功与否都清掉临时封面（成功用过的、失败残留的）
      const cleanupPath = coverPath || tmpCover
      if (cleanupPath) void RNFS.unlink(cleanupPath).catch(() => {})
    }
  } catch (e) {
    // 标签写入失败不影响下载
  }
}

const runDownload = async(task: LX.Download.ListItem, attempt: RunAttempt, onSourceInfo: LX.Download.DownloadSourceInfo | undefined): Promise<void> => {
  const { url, filePath } = task.metadata
  if (!url || !filePath) return Promise.reject(makeError(global.i18n.t('dl_err_no_url'), 'NO_URL'))
  // 缓存路径：每次 attempt 独占一个 .part 文件，完成后原子移动到正式路径。
  // 中断/失败只留下本次的残件，旧 attempt 的清理逻辑永远不会碰到新 attempt 的下载。
  const partPath = `${filePath}.${attempt.attemptId}.part`
  const latestTask = downloadState.list.find(t => t.id === task.id) ?? task
  const taskWithPart: LX.Download.ListItem = {
    ...latestTask,
    status: 'run',
    statusText: global.i18n.t('dl_status_running'),
    statusKey: 'dl_status_running',
    statusParams: undefined,
    metadata: { ...latestTask.metadata, ...task.metadata, partPath },
  }
  updateItem(taskWithPart)
  save()

  return new Promise<void>((resolve, reject) => {
    void RNFS.unlink(partPath).catch(() => {})

    let lastProgress = 0
    let lastBytes = 0
    let lastTime = Date.now()
    // 是否已把总大小持久化（只写一次，供重启后校验文件完整度）
    let hasPersistedTotal = false

    const job = RNFS.downloadFile({
      fromUrl: url,
      toFile: partPath,
      background: false,
      discretionary: false,
      progressDivider: 1024 * 10, // 每 10KB 回调一次进度
      progress: (res) => {
        // 旧代次 / 已暂停/删除的任务忽略进度回调，避免把状态改回"下载中"
        if (!isAttemptActive(task.id, attempt.attemptId)) return
        const current = downloadState.list.find(t => t.id === task.id)
        if (!current || current.status !== 'run') return

        // 兼容不同版本 react-native-fs 的字段名
        // G-A07：`totalBytes*` 是原生侧字段、RNFS 类型未声明；用「自身类型 & 可选补充字段」表达，
        // 不用 `as any`（其余字段名写错仍会编译失败）
        const legacyRes = res as typeof res & { totalBytesWritten?: number, totalBytesExpectedToWrite?: number }
        const currentBytes = res.bytesWritten ?? legacyRes.totalBytesWritten ?? 0
        const totalBytes = res.contentLength ?? legacyRes.totalBytesExpectedToWrite ?? 0
        const progress = totalBytes > 0 ? currentBytes / totalBytes : 0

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

    job.promise.then(async(result) => {
      attempt.jobIds.delete(job.jobId)
      if (!isAttemptActive(task.id, attempt.attemptId)) {
        // 旧代次：只清自己的临时文件，绝不触碰正式文件与任务状态
        void RNFS.unlink(partPath).catch(() => {})
        resolve()
        return
      }
      if (result.statusCode !== 200 && result.statusCode !== 206) {
        // 下载失败，删除缓存残件（正式路径不受影响）
        void RNFS.unlink(partPath).catch(() => {})
        // A01-002：error 只存原始报错（HTTP 码），中文只由 UI 按语言渲染
        reject(new Error(`HTTP ${result.statusCode}`))
        return
      }

      // 下载成功：把缓存文件原子移动到正式路径
      try {
        await moveFile(partPath, filePath)
      } catch (e) {
        void RNFS.unlink(partPath).catch(() => {})
        // A01-002：同上，只带结构化 code，不再写死中文文案
        const err = new Error('E_SAVE') as Error & { code?: string }
        err.code = 'SAVE_FAILED'
        reject(err)
        return
      }

      // 落盘途中被暂停/删除：若没有更新的 attempt 接管同一路径，撤掉刚移入的文件，按主动取消收口
      if (!isAttemptActive(task.id, attempt.attemptId)) {
        if (!activeAttempts.has(task.id)) void RNFS.unlink(filePath).catch(() => {})
        resolve()
        return
      }

      // 写音频标签（异步，失败不影响下载结果）
      void writeAudioTagAsync(filePath, task.metadata.musicInfo)

      // 下载成功，更新状态（以最新任务为底，保留 total/progress 等中途写入字段）
      const latest = downloadState.list.find(t => t.id === task.id) ?? taskWithPart
      const bytesWritten = result.bytesWritten ?? 0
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
        downloaded: bytesWritten,
        total: bytesWritten,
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
      resolve()
    }).catch((err) => {
      attempt.jobIds.delete(job.jobId)
      // 旧 job 晚到的 reject（例如暂停后已立即继续）必须按取消收口，不能把新任务打成失败
      if (!isAttemptActive(task.id, attempt.attemptId)) {
        void RNFS.unlink(partPath).catch(() => {})
        resolve()
        return
      }
      // 下载失败，删除缓存残件（正式路径不受影响）
      void RNFS.unlink(partPath).catch(() => {})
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
    // 存储空间检查（借鉴 MusicFree）：按目标卷剩余空间 + 任务已知大小；空间不足直接失败，不进入下载
    const hasFreeSpace = await checkFreeSpace(task.total > 0 ? task.total : 0, dir)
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
          // 用户选择替换：删除旧文件后重新下载
          try { await RNFS.unlink(filePath) } catch (e) {}
          if (!isAttemptActive(task.id, attemptId)) return
        } else {
          // 残件/部分文件：删除后重新下载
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
    const isLicenseError = errCode === 'LICENSE'
    // 权限类错误不自动重试：用户未授权时重试只会反复弹权限弹窗，直接标记失败等待用户处理后手动重试
    const isPermissionError = errCode === 'PERMISSION' || /EACCES|EPERM|EROFS|Permission denied|Operation not permitted/i.test(`${errCode} ${errorMsg}`)
    const isNoSpaceError = errCode === 'NO_SPACE' || errCode === 'ENOSPC' || /No space left on device/i.test(errorMsg)
    const failReason: LX.Download.DownloadErrorReason = isLicenseError ? 'license'
      : isPermissionError || errCode === 'SAVE_FAILED' ? 'noWrite'
        : isNoSpaceError ? 'noSpace'
          : errCode === 'NO_SOURCE' || errCode === 'NO_URL' || /HTTP 4\d\d/.test(errorMsg) ? 'noSource'
            // 下面这些是技术字面量（Node/RN 网络错误码），与界面语言无关，可以继续用作兜底
            : ['NETWORK', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE'].includes(errCode) || /ERR_NETWORK|Network request failed/i.test(`${errCode} ${errorMsg}`) || /HTTP \d\d\d/.test(errorMsg) || errorMsg.includes('URL获取超时') ? 'network'
                : 'unknown'
    const retryCount = task.retryCount ?? 0
    const current = downloadState.list.find(t => t.id === task.id) ?? task
    // 只有网络类错误自动重试；权限/空间/无源/未授权/未知错误直接失败，避免无意义重试
    if (failReason === 'network' && settingState.setting['download.autoRetry'] && retryCount < MAX_RETRY_COUNT) {
      updateItem({
        ...current,
        retryCount: retryCount + 1,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_retrying', { num: retryCount + 1, max: MAX_RETRY_COUNT }),
        statusKey: 'dl_status_retrying',
        statusParams: { num: retryCount + 1, max: MAX_RETRY_COUNT },
        // A01-002：error 只存原始报错，无报错时留空（中文兜底会跨语言残留）
        error: errorMsg,
        errorCode: failReason,
        speed: '',
        metadata: clearPartPath(current.metadata),
      })
      save()
      scheduleRetry(task.id, RETRY_DELAYS_MS[Math.min(retryCount, RETRY_DELAYS_MS.length - 1)])
    } else {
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
    const task = downloadState.list.find(t => !t.isComplate && t.status === 'waiting' && !retryTimers.has(t.id))
    if (!task) break
    const attempt: RunAttempt = {
      attemptId: ++attemptSeq,
      taskId: task.id,
      jobIds: new Set(),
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
 * 重试下载失败的任务
 */
export const retryDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task) return
  clearRetryTimer(taskId)
  cancelTaskAttempt(taskId)
  if (task.metadata.partPath) void RNFS.unlink(task.metadata.partPath).catch(() => {})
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
    metadata: clearPartPath(task.metadata),
  })
  save()
  void startNext()
}

/**
 * 暂停下载（真正停止底层下载任务）
 */
export const pauseDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || task.isComplate || task.status === 'pause' || task.status === 'error') return

  // 先失效代次/清重试定时器，再停止底层下载并标记暂停；旧 job 晚到回调不会覆盖暂停状态
  cancelTaskAttempt(taskId)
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
 * 继续下载
 */
export const resumeDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || task.isComplate) return
  cancelTaskAttempt(taskId)
  if (task.metadata.partPath) void RNFS.unlink(task.metadata.partPath).catch(() => {})
  updateItem({
    ...task,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    statusParams: undefined,
    retryCount: 0,
    error: '',
    errorCode: undefined,
    speed: '',
    metadata: clearPartPath(task.metadata),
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
    // 重启后：进行中（run）的任务实际已被中断，恢复为等待重新下载；
    // 同时清理上次进程遗留的 .part 临时文件，避免重试/删除后残件堆积
    const restored = list.map(t => {
      let item = t
      const metadata: LX.Download.ListItem['metadata'] | undefined = t.metadata
      const staleParts = new Set<string>()
      if (metadata?.partPath) staleParts.add(metadata.partPath)
      if (!t.isComplate && metadata?.filePath) staleParts.add(`${metadata.filePath}.part`)
      for (const partPath of staleParts) void RNFS.unlink(partPath).catch(() => {})
      if (metadata?.partPath) {
        changed = true
        const nextMetadata = { ...metadata }
        delete nextMetadata.partPath
        item = { ...item, metadata: nextMetadata }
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
          progress: 0,
          downloaded: 0,
          speed: '',
          error: '',
          errorCode: undefined,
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
      return item
    })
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
  cancelTaskAttempt(taskId)
  // 清理临时残件（含当前 attempt 的 partPath 与旧版固定 .part）
  const partPaths = new Set<string>()
  if (task.metadata.partPath) partPaths.add(task.metadata.partPath)
  if (task.metadata.filePath) partPaths.add(`${task.metadata.filePath}.part`)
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
 * 清空所有已完成的任务
 */
export const clearCompleted = async() => {
  const newList = downloadState.list.filter(t => !t.isComplate)
  // 只清列表、不删文件：入口文案是「清空已完成」，用户不会预期已下载的歌曲被删掉。
  // 真要连文件删，走 removeDownload（删除单个任务会同时删文件）。
  downloadActions.setList(newList)
  save()
  toast(global.i18n.t('toast_cleared_finished'))
}

/**
 * 移动任务顺序（上移/下移）：只在未完成的活跃任务段内交换，不跨越已完成任务
 */
export const moveTask = async(taskId: string, direction: 'up' | 'down') => {
  const list = [...downloadState.list]
  const active = list.filter(t => !t.isComplate)
  const activeIndex = active.findIndex(t => t.id === taskId)
  if (activeIndex < 0) return
  const targetActiveIndex = direction === 'up' ? activeIndex - 1 : activeIndex + 1
  if (targetActiveIndex < 0 || targetActiveIndex >= active.length) return
  ;[active[activeIndex], active[targetActiveIndex]] = [active[targetActiveIndex], active[activeIndex]]
  // 按原列表中未完成任务的槽位回填新顺序，已完成任务位置保持不变
  let cursor = 0
  const reordered = list.map(t => t.isComplate ? t : active[cursor++])
  downloadActions.setList(reordered)
  save()
}

/**
 * 全部暂停：只暂停 run/waiting，不把 error 失败任务改成 pause
 */
export const pauseAllDownload = async() => {
  for (const task of downloadState.list) {
    if (task.isComplate) continue
    if (task.status !== 'run' && task.status !== 'waiting') continue
    cancelTaskAttempt(task.id)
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
  cancelAllAttempts()
  toast(global.i18n.t('toast_paused_all'))
}

/**
 * 全部继续
 */
export const resumeAllDownload = async() => {
  for (const task of downloadState.list) {
    if (!task.isComplate && task.status === 'pause') {
      if (task.metadata.partPath) void RNFS.unlink(task.metadata.partPath).catch(() => {})
      updateItem({
        ...task,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_waiting'),
        statusKey: 'dl_status_waiting',
        statusParams: undefined,
        retryCount: 0,
        error: '',
        errorCode: undefined,
        speed: '',
        metadata: clearPartPath(task.metadata),
      })
    }
  }
  save()
  void startNext()
  toast(global.i18n.t('toast_resumed_all'))
}

/**
 * 播放已下载的歌曲
 */
export const playDownload = async(index: number) => {
  const completedList = downloadState.list.filter(t => t.isComplate)
  const task = completedList[index]
  if (!task?.metadata.filePath) return
  try {
    // 播放下载列表：getList('download') 返回已完成任务（ListItem 结构），
    // 播放器会通过 'progress' in musicInfo 走本地文件播放分支
    await playList(LIST_IDS.DOWNLOAD, index)
  } catch (e) {
    toast(global.i18n.t('toast_play_failed'))
  }
}

/**
 * 打开已下载的文件
 */
export const openDownloadedFile = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || !task.isComplate || !task.metadata.filePath) {
    toast(global.i18n.t('toast_file_not_exist'))
    return
  }
  try {
    const exists = await existsFile(task.metadata.filePath)
    if (!exists) {
      toast(global.i18n.t('toast_file_deleted'))
      return
    }
    if (Platform.OS === 'android') {
      // Android：原生 Intent 跳转系统文件管理器，并定位到该文件
      await openFileInFileManager(task.metadata.filePath)
    } else {
      await Linking.openURL(`file://${task.metadata.filePath}`)
    }
  } catch (e) {
    toast(global.i18n.t('toast_cannot_open_file'))
  }
}

/**
 * 分享已下载的文件
 */
export const shareDownloadedFile = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || !task.isComplate || !task.metadata.filePath) {
    toast(global.i18n.t('toast_file_not_exist'))
    return
  }
  try {
    const exists = await existsFile(task.metadata.filePath)
    if (!exists) {
      toast(global.i18n.t('toast_file_deleted'))
      return
    }
    if (Platform.OS === 'android') {
      // Android：原生 FileProvider 分享文件（Share.share 的 url 字段安卓不支持）
      await nativeShareFile(task.metadata.filePath, global.i18n.t('dl_share_title'), task.metadata.musicInfo.name)
    } else {
      await Share.share({
        url: `file://${task.metadata.filePath}`,
        title: task.metadata.musicInfo.name,
      })
    }
  } catch (e) {
    toast(global.i18n.t('toast_share_failed'))
  }
}
