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
import { shareFile as nativeShareFile, getWIFIIPV4Address, openFileInFileManager, writeAudioTag, isExternalStorageManager } from '@/utils/nativeModules/utils'

const DOWNLOAD_STORAGE_KEY = storageDataPrefix.downloadList

// 并发下载控制：记录正在下载的任务数
let activeDownloadCount = 0
// 记录正在下载的 jobId -> taskId，用于暂停
const activeJobs = new Map<number, string>()
// 已被主动停止（暂停/删除/全部暂停）的底层 jobId：停止后旧 promise 可能晚到 reject，
// 用集合区分"主动取消"与真实失败，并防止旧 job 的进度回调污染已重新开始的任务
const cancelledJobIds = new Set<number>()

const isTaskActive = (taskId: string): boolean => {
  const current = downloadState.list.find(t => t.id === taskId)
  return !!current && !current.isComplate && current.status === 'run'
}

const cancelActiveJobs = (matchTaskId: (id: string) => boolean) => {
  for (const [jobId, id] of [...activeJobs]) {
    if (!matchTaskId(id)) continue
    cancelledJobIds.add(jobId)
    activeJobs.delete(jobId)
    try { RNFS.stopDownload(jobId) } catch (e) {}
  }
}

const MAX_RETRY_COUNT = 3

// 带错误码的业务错误：失败分类只认 code，不再靠中文子串判断
// （界面切到英文/繁中后，中文 includes('权限') 会失效，导致权限错误被当成可重试错误反复弹窗）
const makeError = (message: string, code: 'PERMISSION' | 'NO_SPACE' | 'NO_SOURCE' | 'NO_URL') =>
  Object.assign(new Error(message), { code })

const stripStatusText = (item: LX.Download.ListItem): LX.Download.ListItem => {
  // statusText 是旧版持久化字段；新版 UI 以 statusKey 为准。落盘前剥离，
  // 避免切到英文/繁体后旧中文从存储里漏到界面。
  const copy: Partial<LX.Download.ListItem> = { ...item }
  delete copy.statusText
  return copy as LX.Download.ListItem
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
    default: return global.i18n.t('dl_fail_unknown')
  }
}

const failTask = (task: LX.Download.ListItem, err: any, failReason: LX.Download.DownloadErrorReason = 'unknown') => {
  // error 只存原始信息（HTTP 码 / 异常文本），中文部分交给 UI 按语言渲染，
  // 否则切到英文/繁体后这条失败原因仍然是简体
  const errMsg = (err as Error)?.message ?? ''
  updateItem({
    ...task,
    status: 'error',
    statusText: global.i18n.t('dl_status_error'),
    statusKey: 'dl_status_error',
    error: errMsg,
    errorCode: failReason,
  })
  save()
  // 下载失败立即提示原因（含"权限/链接/空间"等具体原因），避免只显示"重试"让用户无从下手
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

// 存储空间检查（借鉴 MusicFree checkStorage）：剩余空间低于阈值时拒绝下载，避免写满磁盘
const MIN_FREE_SPACE = 100 * 1024 * 1024 // 100MB
const checkFreeSpace = async(): Promise<boolean> => {
  try {
    const info = await RNFS.getFSInfo()
    const freeSpace = info?.freeSpace
    // 部分机型/ROM 的 getFSInfo 返回 0 或异常值，此时不应误判为空间不足阻断下载
    if (freeSpace == null || !isFinite(freeSpace) || freeSpace <= 0) return true
    return freeSpace >= MIN_FREE_SPACE
  } catch (e) {
    // 获取失败不阻断下载
    return true
  }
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

// 获取下载目录（公共下载目录或用户自定义目录）
const getDownloadDir = async(): Promise<string> => {
  const customDir = settingState.setting['download.dir']
  if (customDir) {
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

  // Android 11+：向公共下载目录直接写入必须拥有"所有文件访问"权限
  // （READ_MEDIA_AUDIO 等媒体权限只读，不能授权写入公共目录）
  // 先尝试创建目录，失败则弹窗引导用户去设置页开启全文件访问
  // b64：公共目录父文件夹结构 Download/lx-music/{music, logs}——下载音乐进 music 子目录
  const dir = `${RNFS.DownloadDirectoryPath}/lx-music/music`
  try {
    await RNFS.mkdir(dir)
    return dir
  } catch (e) {
    if (Platform.OS === 'android' && sdkInt >= 30) {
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
const buildFileName = (musicInfo: LX.Music.MusicInfoOnline, url: string, quality: LX.Quality, fragment = false): string => {
  // 遵循「下载设置 - 文件命名」模板（{title}/{artist} 占位符，旧「歌名/歌手」自动迁移）
  const name = trimToBytes(formatFileNameTemplate(settingState.setting['download.fileName'], musicInfo).replace(invalidFileNameChars, '_').trim(), 100).trim() || 'untitled'
  const extMatch = url.match(/\.(flac|mp3|m4a|aac|wav|ogg)(?:\?|$)/i)
  const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3'
  // 文件名带音质标识，避免同一首歌不同音质互相覆盖
  const qualityTag = quality && quality !== '128k' ? ` [${quality}]` : ''
  const fragmentTag = fragment ? ' [试听]' : ''
  return `${name}${fragmentTag}${qualityTag}.${ext}`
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
    if (picUrl) {
      const tmpCover = `${RNFS.TemporaryDirectoryPath}/lx-cover-${Date.now()}.jpg`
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
    await writeAudioTag(
      filePath,
      musicInfo.name ?? '',
      musicInfo.singer ?? '',
      String((musicInfo.meta as { albumName?: unknown })?.albumName ?? ''),
      coverPath,
    )
    if (coverPath) {
      void RNFS.unlink(coverPath).catch(() => {})
    }
  } catch (e) {
    // 标签写入失败不影响下载
  }
}

const runDownload = async(task: LX.Download.ListItem): Promise<void> => {
  const { url, filePath } = task.metadata
  if (!url || !filePath) return Promise.reject(makeError(global.i18n.t('dl_err_no_url'), 'NO_URL'))
  // 缓存路径：先下载到 .part，完成后原子移动到正式路径。
  // 中断/失败只留下缓存残件，正式目录永远是完整文件，不会出现半成品（借鉴 MusicFree）
  const partPath = `${filePath}.part`

  return new Promise<void>((resolve, reject) => {
    // 清理上一次中断留下的缓存残件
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
        // 任务已被暂停/停止或 job 已被取消时忽略进度回调，避免把状态改回"下载中"
        const current = downloadState.list.find(t => t.id === task.id)
        if (cancelledJobIds.has(job.jobId) || !current || current.status !== 'run') return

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

    activeJobs.set(job.jobId, task.id)

    job.promise.then(async(result) => {
      activeJobs.delete(job.jobId)
      const wasCancelled = cancelledJobIds.delete(job.jobId)
      const currentAtDone = downloadState.list.find(t => t.id === task.id)
      if (wasCancelled || !currentAtDone || currentAtDone.status !== 'run') {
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

      // 落盘途中被暂停/删除：撤掉刚移入的文件，按主动取消收口（不能把暂停任务改成完成）
      const currentAtMoved = downloadState.list.find(t => t.id === task.id)
      if (cancelledJobIds.delete(job.jobId) || !currentAtMoved || currentAtMoved.status !== 'run') {
        void RNFS.unlink(filePath).catch(() => {})
        resolve()
        return
      }

      // 写音频标签（异步，失败不影响下载结果）
      void writeAudioTagAsync(filePath, task.metadata.musicInfo)

      // 下载成功，更新状态
      const bytesWritten = result.bytesWritten ?? 0
      updateItem({
        ...task,
        isComplate: true,
        status: 'completed',
        statusText: global.i18n.t('dl_status_completed'),
        statusKey: 'dl_status_completed',
        progress: 1,
        downloaded: bytesWritten,
        total: bytesWritten,
        speed: '',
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
      activeJobs.delete(job.jobId)
      // 判断是否被主动暂停/删除：旧 job 可能晚到 reject（例如暂停后用户已立即继续），
      // 此时必须按取消收口，不能把已恢复的任务打成失败
      const wasCancelled = cancelledJobIds.delete(job.jobId)
      const current = downloadState.list.find(t => t.id === task.id)
      if (wasCancelled || !current || current.status !== 'run') {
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

const runTask = async(task: LX.Download.ListItem) => {
  activeDownloadCount++
  updateItem({ ...task, status: 'run', statusText: global.i18n.t('dl_status_fetching'), statusKey: 'dl_status_fetching' })

  try {
    // 仅 WiFi 下载：非 WiFi 环境下暂停任务，等待用户切换网络后继续
    if (Platform.OS === 'android' && settingState.setting['download.onlyWifi']) {
      const wifi = await isWifiConnected()
      if (!isTaskActive(task.id)) return
      if (!wifi) {
        updateItem({
          ...task,
          status: 'pause',
          statusText: global.i18n.t('dl_status_wifi_paused'),
          statusKey: 'dl_status_wifi_paused',
        })
        save()
        return
      }
    }

    if (!isTaskActive(task.id)) return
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
    let lastUrlError: Error | null = null
    for (const quality of candidateQualities.length ? candidateQualities : [actualQuality]) {
      try {
        let deliveredQuality: LX.Quality = quality
        const u = await getOnlineMusicUrl({
          musicInfo: task.metadata.musicInfo,
          quality,
          isRefresh: true,
          onQuality: (q) => { deliveredQuality = q },
          onFragment: (f) => { deliveredFragment = f },
        })
        if (!isTaskActive(task.id)) return
        if (u) {
          url = u
          // 源可能按自己的降档链返回更低档（type=128k），下载标签必须跟随实际交付档。
          usedQuality = deliveredQuality
          break
        }
      } catch (e) {
        if (!isTaskActive(task.id)) return
        // 该音质获取失败，继续向下降级；记录最后一个错误便于排查
        lastUrlError = e as Error
      }
    }
    if (!url) throw makeError(`${global.i18n.t('dl_err_fetch_url')}${lastUrlError ? `：${lastUrlError.message}` : ''}`, 'NO_SOURCE')

    if (!isTaskActive(task.id)) return
    // 准备目录和文件名
    const dir = await getDownloadDir()
    if (!isTaskActive(task.id)) return
    // 存储空间检查（借鉴 MusicFree）：空间不足直接失败，不进入下载
    const hasFreeSpace = await checkFreeSpace()
    if (!isTaskActive(task.id)) return
    if (!hasFreeSpace) throw makeError(global.i18n.t('dl_err_no_space'), 'NO_SPACE')
    const fileName = buildFileName(task.metadata.musicInfo, url, usedQuality, deliveredFragment)
    const filePath = `${dir}/${fileName}`

    // 检查文件是否已存在且是完整文件（借鉴 lx-music-desktop 的判定：
    // 已知预期大小（total>0）时须完整；未知时以 size>100 为有效文件，更小的视为残件）
    const fileExists = await existsFile(filePath)
    if (!isTaskActive(task.id)) return
    if (fileExists) {
      try {
        const stat = await RNFS.stat(filePath)
        if (!isTaskActive(task.id)) return
        const expectedTotal = task.total > 0 ? task.total : null
        const isComplete = expectedTotal ? stat.size >= expectedTotal : stat.size > 100
        if (isComplete) {
          // 借鉴 Spotube：完整文件已存在时让用户选择替换/跳过（不直接覆盖）
          const action = await confirmReplaceFile(task.metadata.musicInfo.name)
          if (!isTaskActive(task.id)) return
          if (action === 'skip') {
            updateItem({
              ...task,
              isComplate: true,
              status: 'completed',
              statusText: global.i18n.t('dl_status_completed'),
              statusKey: 'dl_status_completed',
              progress: 1,
              downloaded: stat.size,
              total: stat.size,
              metadata: { ...task.metadata, url, fileName, filePath, quality: usedQuality, fragment: deliveredFragment },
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
          if (!isTaskActive(task.id)) return
        } else {
          // 残件/部分文件：删除后重新下载
          try { await RNFS.unlink(filePath) } catch (e) {}
          if (!isTaskActive(task.id)) return
        }
      } catch (e) {
        // stat 失败按文件不存在处理，继续下载
      }
    }

    if (!isTaskActive(task.id)) return
    // 开始真正下载
    await runDownload({ ...task, metadata: { ...task.metadata, url, fileName, filePath, quality: usedQuality, fragment: deliveredFragment } })
  } catch (err) {
    // 暂停/删除发生在 await 窗口期时，错误是停止下载的副产物，不能覆盖暂停状态
    if (!isTaskActive(task.id)) return
    // 权限类错误不自动重试：用户未授权时重试只会反复弹权限弹窗，直接标记失败等待用户处理后手动重试
    const errorMsg = (err as Error)?.message ?? ''
    const errCode = (err as { code?: string })?.code
    // A01-001：分类只认 code（`makeError` 抛的码 / 底层技术字面量）；
    // 中文子串（'权限'/'访问'/'存储空间'/'空间不足'/'网络'）已删——切英文/繁中后
    // 底层错误文本不含这些词，兜底会静默失效并把权限/空间错误降级成 network/unknown。
    // 无 code 的底层错误统一归 unknown，由 UI 提示用户重试或反馈。
    const isPermissionError = errCode === 'PERMISSION'
    const failReason: LX.Download.DownloadErrorReason = errCode === 'PERMISSION' ? 'noWrite'
      : errCode === 'NO_SPACE' ? 'noSpace'
        : errCode === 'NO_SOURCE' || errCode === 'NO_URL' ? 'noSource'
          : /HTTP 4\d\d/.test(errorMsg) ? 'noSource'
            : errCode === 'SAVE_FAILED' ? 'noWrite'
              // 下面这些是技术字面量（Node/RN 网络错误码），与界面语言无关，可以继续用作兜底
              : errCode === 'ENOTFOUND' || errCode === 'ETIMEDOUT' || errCode === 'EAI_AGAIN' || errCode === 'ECONNREFUSED' || errCode === 'ECONNRESET' || /HTTP \d\d\d/.test(errorMsg) ? 'network'
                : 'unknown'
    const retryCount = task.retryCount ?? 0
    if (!isPermissionError && settingState.setting['download.autoRetry'] && retryCount < MAX_RETRY_COUNT) {
      updateItem({
        ...task,
        retryCount: retryCount + 1,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_retrying', { num: retryCount + 1, max: MAX_RETRY_COUNT }),
        statusKey: 'dl_status_retrying',
        statusParams: { num: retryCount + 1, max: MAX_RETRY_COUNT },
        // A01-002：error 只存原始报错，无报错时留空（中文兜底会跨语言残留）
        error: errorMsg,
        errorCode: failReason,
      })
      save()
    } else {
      failTask(task, err, failReason)
    }
  } finally {
    activeDownloadCount--
    void startNext()
  }
}

const startNext = async() => {
  // 按设置的并发数启动下载任务
  const maxTask = Math.max(1, settingState.setting['download.maxTask'] || 1)
  // runTask 同步段会先递增 activeDownloadCount，ESLint 看不到这条跨函数修改，属误报
  // eslint-disable-next-line no-unmodified-loop-condition
  while (activeDownloadCount < maxTask) {
    const task = downloadState.list.find(t => !t.isComplate && t.status === 'waiting')
    if (!task) break
    void runTask(task)
  }
}

/**
 * 添加下载任务
 */
export const startDownload = async(musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality = settingState.setting['player.playQuality']) => {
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
  toast(global.i18n.t('toast_retrying_download'))
  updateItem({
    ...task,
    retryCount: 0,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    statusParams: undefined,
    error: '',
  })
  save()
  void startNext()
}

/**
 * 暂停下载（真正停止底层下载任务）
 */
export const pauseDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || task.isComplate || task.status === 'pause') return

  // 先标记为暂停，再停止底层下载（runDownload 的 catch 检测到暂停状态时不会当作失败）
  updateItem({
    ...task,
    status: 'pause',
    statusText: global.i18n.t('dl_status_paused'),
    statusKey: 'dl_status_paused',
    speed: '',
  })
  save()

  cancelActiveJobs(id => id === taskId)
  toast(global.i18n.t('toast_paused'))
}

/**
 * 继续下载
 */
export const resumeDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task) return
  updateItem({
    ...task,
    status: 'waiting',
    statusText: global.i18n.t('dl_status_waiting'),
    statusKey: 'dl_status_waiting',
    statusParams: undefined,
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
          if (oldPath?.startsWith(oldPrefix) && !oldPath.startsWith(musicDir + '/')) {
            changed = true
            return { ...t, metadata: { ...t.metadata, filePath: musicDir + '/' + oldPath.slice(oldPrefix.length) } }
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
  const list = await getData(DOWNLOAD_STORAGE_KEY)
  if (list) {
    // 重启后：进行中（run）的任务实际已被中断，恢复为等待重新下载
    const restored = (list as LX.Download.ListItem[]).map(t => {
      if (!t.isComplate && t.status === 'run') {
        return {
          ...t,
          status: 'waiting' as const,
          // statusKey 必须一起改：UI 优先读 statusKey，只改 status 会继续显示上一轮的
          // 「获取歌曲信息…」「等待重试 1/3」，看起来永远卡住
          statusText: global.i18n.t('dl_status_waiting'),
          statusKey: 'dl_status_waiting',
          statusParams: undefined,
          progress: 0,
          downloaded: 0,
          speed: '',
          error: '',
          errorCode: undefined,
        }
      }
      return t
    })
    downloadActions.setList(restored)
  }
  // 启动时继续处理等待中的任务
  void startNext()
}

/**
 * 删除下载任务（同时删除已下载的文件）
 */
export const removeDownload = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task) return
  // 如果正在下载，先停止（标记取消，旧 job 晚到的 reject 不再影响状态）
  cancelActiveJobs(id => id === taskId)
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
 * 移动任务顺序（上移/下移）
 */
export const moveTask = async(taskId: string, direction: 'up' | 'down') => {
  const list = [...downloadState.list]
  const index = list.findIndex(t => t.id === taskId)
  if (index < 0) return
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= list.length) return
  // 交换位置
  [list[index], list[targetIndex]] = [list[targetIndex], list[index]]
  downloadActions.setList(list)
  save()
}

/**
 * 全部暂停
 */
export const pauseAllDownload = async() => {
  for (const task of downloadState.list) {
    if (!task.isComplate && task.status !== 'pause') {
      updateItem({
        ...task,
        status: 'pause',
        statusText: global.i18n.t('dl_status_paused'),
        statusKey: 'dl_status_paused',
        speed: '',
      })
    }
  }
  save()
  // 停止所有正在下载的底层任务
  cancelActiveJobs(() => true)
  toast(global.i18n.t('toast_paused_all'))
}

/**
 * 全部继续
 */
export const resumeAllDownload = async() => {
  for (const task of downloadState.list) {
    if (!task.isComplate && task.status === 'pause') {
      updateItem({
        ...task,
        status: 'waiting',
        statusText: global.i18n.t('dl_status_waiting'),
        statusKey: 'dl_status_waiting',
        statusParams: undefined,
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
