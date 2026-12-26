import { Platform, Linking, Alert, Vibration } from 'react-native'
import RNFS from 'react-native-fs'
import settingState from '@/store/setting/state'
import { requestStoragePermission } from '@/utils/tools'
import { formatFileNameTemplate } from '@/utils/fileNameTemplate'
import {
  writeAudioTag,
  isExternalStorageManager,
  getFreeSpace as getNativeFreeSpace,
  getWIFIIPV4Address,
} from '@/utils/nativeModules/utils'

export const makeError = (message: string, code: 'PERMISSION' | 'NO_SPACE' | 'NO_SOURCE' | 'NO_URL' | 'LICENSE') =>
  Object.assign(new Error(message), { code })

// 格式化下载速度
export const formatSpeed = (bytesPerSec: number): string => {
  if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return ''
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / 1024 / 1024).toFixed(2)} MB/s`
  return `${Math.round(bytesPerSec / 1024)} KB/s`
}

// 安全震动：部分机型/系统缺少 VIBRATE 权限或震动机不可用时，
// vibrate 可能抛 SecurityException，必须兜底，避免下载完成时崩溃
export const safeVibrate = (duration: number = 200) => {
  try {
    Vibration.vibrate(duration)
  } catch (e) {
    // 忽略震动失败
  }
}

// 查目标目录所在卷的剩余空间：优先原生 StatFs（支持 SD 卡/自定义目录），回退 RNFS.getFSInfo
export const getAvailableSpace = async(dir?: string): Promise<number | null> => {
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
export const MIN_FREE_SPACE = 100 * 1024 * 1024
export const checkFreeSpace = async(expectedBytes: number = 0, dir?: string): Promise<boolean> => {
  const freeSpace = await getAvailableSpace(dir)
  if (freeSpace == null) return true
  return freeSpace >= MIN_FREE_SPACE + Math.max(0, expectedBytes)
}

// 是否处于 WiFi 环境（Android 原生探测，非 Android 恒为 true）
export const isWifiConnected = async(): Promise<boolean> => {
  if (Platform.OS !== 'android') return true
  try {
    const ip = await getWIFIIPV4Address()
    return !!ip && ip !== '0.0.0.0'
  } catch (e) {
    return true
  }
}

export const promptAllFilesPermission = async(): Promise<void> => {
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
export const getDownloadDir = async(): Promise<string> => {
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

export const invalidFileNameChars = /[\\/:*?"<>|]+/g

// 按 UTF-8 字节数截断：文件系统单段名上限常见 255 字节，中文 3 字节/字、emoji 4 字节/字，
// 只按“字数”截断（旧实现 slice(0,80)）在长中文名+emoji 时会超限，导致 ENAMETOOLONG 下载失败
export const trimToBytes = (text: string, maxBytes: number): string => {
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

export const resolveExtFromQuality = (quality: LX.Quality): LX.Download.FileExt => {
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

export const buildFileName = (musicInfo: LX.Music.MusicInfoOnline, url: string, quality: LX.Quality, fragment = false): string => {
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
export const appendCollisionSuffix = (fileName: string, musicInfo: LX.Music.MusicInfoOnline): string => {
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
export let replaceAllDownloads = false

/**
 * 文件已存在时询问用户如何处理（借鉴 Spotube）
 * @returns 'replace' 替换后重新下载 | 'skip' 跳过并标记为已完成
 */
export const confirmReplaceFile = async(name: string): Promise<'replace' | 'skip'> => {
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
export const COVER_TIMEOUT_MS = 10_000

export const writeAudioTagAsync = async(filePath: string, musicInfo: LX.Music.MusicInfoOnline) => {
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

// 断点续传：把本次 attempt 的 Range 分段文件按 512KB 分块追加到既有 .part 前缀。
// 使用 RNFS.read(position,length,'base64') + appendFile('base64')，避免整段大文件读入 JS 内存。
export const RESUME_COPY_CHUNK = 512 * 1024
export const mergeSegmentFile = async(partPath: string, segmentPath: string): Promise<number> => {
  const stat = await RNFS.stat(segmentPath)
  const size = Number(stat?.size) || 0
  if (size <= 0) return 0
  let offset = 0
  while (offset < size) {
    const length = Math.min(RESUME_COPY_CHUNK, size - offset)
    const b64 = await RNFS.read(segmentPath, length, offset, 'base64')
    if (!b64) break
    await RNFS.appendFile(partPath, b64, 'base64')
    offset += length
  }
  return offset
}
