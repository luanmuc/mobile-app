import musicSdk, { findMusic } from '@/utils/musicSdk'
import {
  // getOtherSource as getOtherSourceFromStore,
  // saveOtherSource as saveOtherSourceFromStore,
  getMusicUrl as getStoreMusicUrl,
  getMusicUrlEntry as getStoreMusicUrlEntry,
  getPlayerLyric as getStoreLyric,
  getStoreMusicSource,
  deleteMusicUrl,
  isMusicSourceDisabled,
} from '@/utils/data'
import { langS2T, toNewMusicInfo, toOldMusicInfo } from '@/utils'
import { assertApiSupport } from '@/utils/tools'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'
import BackgroundTimer from 'react-native-background-timer'
import { raceWithTimeout } from './timeout'

import { apis } from '@/utils/musicSdk/api-source'
import { shouldHostFallback } from '@/core/init/userApi/sourceContract'
import {
  classifyPlaybackErrorCode,
  createBudgetExhaustedError,
  createPlaybackBudget,
  isBudgetExhausted,
  racePlaybackCandidates,
  raceWithBudget,
  resolvePlaybackOwner,
  type PlaybackAttempt,
  type PlaybackBudget,
} from './playbackBudget'
import {
  createOtherSourceCache,
  readOtherSourceCache,
  writeOtherSourceCache,
  OTHER_SOURCE_CACHE_TTL_MS,
  OTHER_SOURCE_NEGATIVE_TTL_MS,
} from './otherSourceCache'
import { classifyUnusableUrl, createPlaybackCanceledError, createSourceDisabledError, isPlayableCandidate, isRateLimitPlaybackError, sanitizeError, throwIfPlaybackCanceled, type PlaybackCancelSignal } from './playbackGuard'
import { isPlaybackSourceEnabled } from '@/config/sourceAvailability'
import { logger, toLogText } from '@/utils/logger'

// 音源初始化兜底超时：14 处调用共用，避免各写一份 15_000
const SOURCE_INIT_TIMEOUT_MS = 15_000


const getOtherSourcePromises = new Map()
export const existTimeExp = /\[\d{1,2}:.*\d{1,4}\]/
const otherSourceCache = createOtherSourceCache<LX.Music.MusicInfoOnline[]>()

export const getOtherSource = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh = false): Promise<LX.Music.MusicInfoOnline[]> => {
  // if (!isRefresh) {
  //   const cachedInfo = await getOtherSourceFromStore(musicInfo.id)
  //   if (cachedInfo.length) return cachedInfo
  // }
  let key: string
  let searchMusicInfo: {
    name: string
    singer: string
    source: string
    albumName: string
    interval: string
  }
  if ('progress' in musicInfo) {
    key = `local_${musicInfo.id}`
    searchMusicInfo = {
      name: musicInfo.metadata.musicInfo.name,
      singer: musicInfo.metadata.musicInfo.singer,
      source: musicInfo.metadata.musicInfo.source,
      albumName: musicInfo.metadata.musicInfo.meta.albumName,
      interval: musicInfo.metadata.musicInfo.interval ?? '',
    }
  } else {
    key = `${musicInfo.source}_${musicInfo.id}`
    searchMusicInfo = {
      name: musicInfo.name,
      singer: musicInfo.singer,
      source: musicInfo.source,
      albumName: musicInfo.meta.albumName,
      interval: musicInfo.interval ?? '',
    }
  }
  const cacheKey = key
  if (!isRefresh) {
    const cached = readOtherSourceCache(otherSourceCache, cacheKey, Date.now())
    if (cached !== undefined) return cached
  }
  if (getOtherSourcePromises.has(cacheKey)) return getOtherSourcePromises.get(cacheKey)

  const promise = new Promise<LX.Music.MusicInfoOnline[]>((resolve, reject) => {
    let timeout: null | number = BackgroundTimer.setTimeout(() => {
      timeout = null
      reject(new Error('find music timeout'))
    }, 12_000)
    findMusic(searchMusicInfo).then((otherSource) => {
      // 双保险：findMusic 已只查 playbackSources；旧缓存/旧调用若带 au 也不让它进候选池。
      const enabledSource = otherSource.filter(item => isPlaybackSourceEnabled(String(item.source ?? '')))
      const source = enabledSource.map(toNewMusicInfo) as LX.Music.MusicInfoOnline[]
      writeOtherSourceCache(
        otherSourceCache,
        cacheKey,
        source,
        Date.now(),
        source.length ? OTHER_SOURCE_CACHE_TTL_MS : OTHER_SOURCE_NEGATIVE_TTL_MS,
      )
      resolve(source)
    }).catch(reject).finally(() => {
      if (timeout) BackgroundTimer.clearTimeout(timeout)
    })
  }).then((otherSource) => {
    // if (otherSource.length) void saveOtherSourceFromStore(musicInfo.id, otherSource)
    return otherSource
  }).finally(() => {
    if (getOtherSourcePromises.has(cacheKey)) getOtherSourcePromises.delete(cacheKey)
  })
  getOtherSourcePromises.set(cacheKey, promise)
  return promise
}


export const buildLyricInfo = async(lyricInfo: MakeOptional<LX.Player.LyricInfo, 'rawlrcInfo'>): Promise<LX.Player.LyricInfo> => {
  if (!settingState.setting['player.isS2t']) {
    // @ts-expect-error
    if (lyricInfo.rawlrcInfo) return lyricInfo
    return { ...lyricInfo, rawlrcInfo: { ...lyricInfo } }
  }

  // A02-003：原写法是 `if (settingState.setting['player.isS2t']) { ... }`，但上面的
  // `if (!...) { return }` 已经处理完相反分支，这个条件恒真；其后的收尾 return 因此不可达。
  // 去掉冗余包裹与死代码。
  const tasks = [
    lyricInfo.lyric ? langS2T(lyricInfo.lyric) : Promise.resolve(''),
    lyricInfo.tlyric ? langS2T(lyricInfo.tlyric) : Promise.resolve(''),
    lyricInfo.rlyric ? langS2T(lyricInfo.rlyric) : Promise.resolve(''),
    lyricInfo.lxlyric ? langS2T(lyricInfo.lxlyric) : Promise.resolve(''),
  ]
  if (lyricInfo.rawlrcInfo) {
    tasks.push(lyricInfo.lyric ? langS2T(lyricInfo.lyric) : Promise.resolve(''))
    tasks.push(lyricInfo.tlyric ? langS2T(lyricInfo.tlyric) : Promise.resolve(''))
    tasks.push(lyricInfo.rlyric ? langS2T(lyricInfo.rlyric) : Promise.resolve(''))
    tasks.push(lyricInfo.lxlyric ? langS2T(lyricInfo.lxlyric) : Promise.resolve(''))
  }
  return Promise.all(tasks).then(([lyric, tlyric, rlyric, lxlyric, lyric_raw, tlyric_raw, rlyric_raw, lxlyric_raw]) => {
    const rawlrcInfo = lyric_raw ? {
      lyric: lyric_raw,
      tlyric: tlyric_raw,
      rlyric: rlyric_raw,
      lxlyric: lxlyric_raw,
    } : {
      lyric,
      tlyric,
      rlyric,
      lxlyric,
    }
    return {
      lyric,
      tlyric,
      rlyric,
      lxlyric,
      rawlrcInfo,
    }
  })
}

export const getCachedLyricInfo = async(musicInfo: LX.Music.MusicInfo): Promise<LX.Player.LyricInfo | null> => {
  let lrcInfo = await getStoreLyric(musicInfo)
  // lrcInfo = {}
  if (existTimeExp.test(lrcInfo.lyric) && lrcInfo.tlyric != null) {
    // if (musicInfo.lrc.startsWith('\ufeff[id:$00000000]')) {
    //   let str = musicInfo.lrc.replace('\ufeff[id:$00000000]\n', '')
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // } else if (musicInfo.lrc.startsWith('[id:$00000000]')) {
    //   let str = musicInfo.lrc.replace('[id:$00000000]\n', '')
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // }

    // if (lrcInfo.lxlyric == null) {
    //   switch (musicInfo.source) {
    //     case 'kg':
    //     case 'kw':
    //     case 'mg':
    //       break
    //     default:
    //       return lrcInfo
    //   }
    // } else
    if (lrcInfo.rlyric == null) {
      if (!['wy', 'kg'].includes(musicInfo.source)) return lrcInfo
    } else return lrcInfo
  }
  return null
}

export const getOnlineOtherSourceMusicUrlByLocal = async(musicInfo: LX.Music.MusicInfoLocal, isRefresh: boolean): Promise<{
  url: string
  quality: LX.Quality
  isFromCache: boolean
}> => {
  // b70 诊断：音源初始化检查打点（若卡在此步说明 apiInitPromise 未 resolve；15s 兜底超时）
  const initPromise = global.lx.apiInitPromise[0]
  log.diagnose(`[播放诊断] 检查音源初始化: apiInitPromise类型=${initPromise instanceof Promise ? 'Promise' : String(initPromise)}`)
  if (initPromise instanceof Promise) {
    const initResult = await raceWithTimeout(initPromise, SOURCE_INIT_TIMEOUT_MS, { message: '音源初始化超时(15s)' })
    if (!initResult) throw new Error('source init failed')
    log.diagnose(`[播放诊断] 音源初始化完成: 结果=${!!initResult}`)
  } else if (!initPromise) {
    throw new Error('source init failed')
  }

  const quality = '128k'

  const cachedUrl = await getStoreMusicUrl(musicInfo, quality)
  // v9.1：同 online.ts —— URL 缓存无 TTL，命中也要先验形态，验不过就清掉再取链（本地歌曲导入在线链路的第三处命中点）
  if (cachedUrl && !isRefresh && !isPlayableCandidate(cachedUrl)) {
    await deleteMusicUrl(musicInfo, quality)
  }
  if (cachedUrl && !isRefresh && isPlayableCandidate(cachedUrl)) return { url: cachedUrl, quality, isFromCache: true }

  let reqPromise
  try {
    reqPromise = apis('local').getMusicUrl(toOldMusicInfo(musicInfo), null).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise.then(({ url }: { url: string }) => {
    return { url, quality, isFromCache: false }
  })
}

export const getOnlineOtherSourceLyricByLocal = async(musicInfo: LX.Music.MusicInfoLocal, isRefresh: boolean): Promise<{
  lyricInfo: LX.Music.LyricInfo
  isFromCache: boolean
}> => {
  // b70 诊断：音源初始化检查打点（若卡在此步说明 apiInitPromise 未 resolve；15s 兜底超时）
  const initPromise = global.lx.apiInitPromise[0]
  log.diagnose(`[播放诊断] 检查音源初始化: apiInitPromise类型=${initPromise instanceof Promise ? 'Promise' : String(initPromise)}`)
  if (initPromise instanceof Promise) {
    const initResult = await raceWithTimeout(initPromise, SOURCE_INIT_TIMEOUT_MS, { message: '音源初始化超时(15s)' })
    if (!initResult) throw new Error('source init failed')
    log.diagnose(`[播放诊断] 音源初始化完成: 结果=${!!initResult}`)
  } else if (!initPromise) {
    throw new Error('source init failed')
  }

  const lyricInfo = await getCachedLyricInfo(musicInfo)
  if (lyricInfo && !isRefresh) return { lyricInfo, isFromCache: true }

  let reqPromise
  try {
    reqPromise = apis('local').getLyric(toOldMusicInfo(musicInfo)).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise.then((lyricInfo: LX.Music.LyricInfo) => {
    return { lyricInfo, isFromCache: false }
  })
}

export const getOnlineOtherSourcePicByLocal = async(musicInfo: LX.Music.MusicInfoLocal): Promise<{
  url: string
}> => {
  // b70 诊断：音源初始化检查打点（若卡在此步说明 apiInitPromise 未 resolve；15s 兜底超时）
  const initPromise = global.lx.apiInitPromise[0]
  log.diagnose(`[播放诊断] 检查音源初始化: apiInitPromise类型=${initPromise instanceof Promise ? 'Promise' : String(initPromise)}`)
  if (initPromise instanceof Promise) {
    const initResult = await raceWithTimeout(initPromise, SOURCE_INIT_TIMEOUT_MS, { message: '音源初始化超时(15s)' })
    if (!initResult) throw new Error('source init failed')
    log.diagnose(`[播放诊断] 音源初始化完成: 结果=${!!initResult}`)
  } else if (!initPromise) {
    throw new Error('source init failed')
  }

  let reqPromise
  try {
    reqPromise = apis('local').getPic(toOldMusicInfo(musicInfo)).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise.then((url: string) => {
    return { url }
  })
}

export const TRY_QUALITYS_LIST = ['flac24bit', 'flac', '320k'] as const
type TryQualityType = typeof TRY_QUALITYS_LIST[number]

/**
 * 完整音质列表（高 → 低），用于下载音质选择与下载音质回退
 */
export const FULL_QUALITYS_LIST = ['flac24bit', 'flac', 'wav', 'ape', '320k', '192k', '128k'] as const
type FullQualityType = typeof FULL_QUALITYS_LIST[number]

/**
 * 自定义源（user API）与内置源的区别：
 * - 自定义源声明 fallbackOwner=source 时，音质降档由源内部完成，App 只负责选请求档；
 * - 未声明 fallbackOwner 的自定义源也属于自定义源（其 getMusicUrl 在 global.lx.apis 上）。
 * 内置源没有 global.lx.apis[source].getMusicUrl，也没有 source 所有权。
 */
const isCustomSource = (source: LX.Source): boolean => {
  if (global.lx.fallbackOwners?.[source] === 'source') return true
  // global.lx.apis 在运行时存的是 user API 实现；类型声明只覆盖了源信息，需在此处收窄。
  const userApi = (global.lx.apis as unknown as Partial<Record<LX.Source, { getMusicUrl?: unknown }>>)?.[source]
  return typeof userApi?.getMusicUrl === 'function'
}

/**
 * 当前源 + 当前歌曲可请求的音质（高 → 低）。
 *
 * 自定义源：只信源声明的 qualityList。_qualitys 来自内置搜索结果，
 * 自定义源不提供搜索，拿它裁剪会把 flac 错误降成 128k。
 * 内置源：保持原 qualityList + _qualitys 双裁剪，避免改坏既有行为。
 */
export const getAvailableQualitys = (musicInfo: LX.Music.MusicInfoOnline): LX.Quality[] => {
  const list = global.lx.qualityList[musicInfo.source]
  if (!Array.isArray(list)) return []
  if (isCustomSource(musicInfo.source)) {
    return FULL_QUALITYS_LIST.filter(q => list.includes(q))
  }
  return FULL_QUALITYS_LIST.filter(q => list.includes(q) && musicInfo.meta?._qualitys?.[q])
}

export const getPlayQuality = (highQuality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline): LX.Quality => {
  let type: LX.Quality = '128k'
  if (TRY_QUALITYS_LIST.includes(highQuality as TryQualityType)) {
    const available = getAvailableQualitys(musicInfo)

    let t = TRY_QUALITYS_LIST
      .slice(TRY_QUALITYS_LIST.indexOf(highQuality as TryQualityType))
      .find(q => available.includes(q))

    if (t) type = t
  }
  return type
}

/**
 * 下载音质回退：在完整音质列表中按 高→低 找到歌曲实际支持的音质
 */
export const getDownloadQuality = (highQuality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline): LX.Quality => {
  let type: LX.Quality = '128k'
  if (FULL_QUALITYS_LIST.includes(highQuality as FullQualityType)) {
    const available = getAvailableQualitys(musicInfo)
    const t = FULL_QUALITYS_LIST
      .slice(FULL_QUALITYS_LIST.indexOf(highQuality as FullQualityType))
      .find(q => available.includes(q))
    if (t) type = t
  }
  return type
}

export const getOnlineOtherSourceMusicUrl = async({ musicInfos, quality, onToggleSource, isRefresh, retryedSource = [], traceId, budget, attempts }: {
  musicInfos: LX.Music.MusicInfoOnline[]
  quality?: LX.Quality
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
  traceId?: string
  budget?: PlaybackBudget
  attempts?: PlaybackAttempt[]
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  isFromCache: boolean
  subSource: string
  subSourceName: string
  sourcePlatform: string
  fragment?: boolean
  lowBitrate?: boolean
  qualityConfidence?: 'exact' | 'estimated' | 'unknown'
  qualityCeilingApplied?: boolean
  expiresAt?: number
  verified?: boolean
  cacheable?: boolean
  requestedQuality?: LX.Quality
  attempts?: PlaybackAttempt[]
}> => {
  const playbackBudget = budget ?? createPlaybackBudget()
  const playbackAttempts = attempts ?? []
  // b70 诊断：音源初始化检查打点（若卡在此步说明 apiInitPromise 未 resolve；15s 兜底超时）
  const initPromise = global.lx.apiInitPromise[0]
  log.diagnose(`[播放诊断] 检查音源初始化: apiInitPromise类型=${initPromise instanceof Promise ? 'Promise' : String(initPromise)}`)
  if (initPromise instanceof Promise) {
    const initResult = await raceWithTimeout(initPromise, SOURCE_INIT_TIMEOUT_MS, { message: '音源初始化超时(15s)' })
    if (!initResult) throw new Error('source init failed')
    log.diagnose(`[播放诊断] 音源初始化完成: 结果=${!!initResult}`)
  } else if (!initPromise) {
    throw new Error('source init failed')
  }

  const candidates: Array<{ musicInfo: LX.Music.MusicInfoOnline, itemQuality: LX.Quality }> = []
  let musicInfo: LX.Music.MusicInfoOnline | null = null
  // eslint-disable-next-line no-cond-assign
  while (musicInfo = (musicInfos.shift()!)) {
    if (isBudgetExhausted(playbackBudget)) throw createBudgetExhaustedError(playbackAttempts)
    if (!isPlaybackSourceEnabled(musicInfo.source)) continue
    if (retryedSource.includes(musicInfo.source)) continue
    retryedSource.push(musicInfo.source)
    if (!assertApiSupport(musicInfo.source)) continue
    const itemQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
    if (!musicInfo.meta?._qualitys?.[itemQuality]) continue
    candidates.push({ musicInfo, itemQuality })
  }
  if (!candidates.length) {
    const err = new Error(global.i18n.t('toggle_source_failed')) as Error & { attempts?: PlaybackAttempt[] }
    err.attempts = playbackAttempts
    throw err
  }

  interface CandidateResult {
    url: string
    musicInfo: LX.Music.MusicInfoOnline
    quality: LX.Quality
    isFromCache: boolean
    subSource: string
    subSourceName: string
    sourcePlatform: string
    fragment?: boolean
    lowBitrate?: boolean
    qualityConfidence?: 'exact' | 'estimated' | 'unknown'
    qualityCeilingApplied?: boolean
    expiresAt?: number
    verified?: boolean
    cacheable?: boolean
    requestedQuality?: LX.Quality
  }
  const candidateCancelled = () => Object.assign(new Error('CANDIDATE_CANCELLED: 已有候选先成功'), { code: 'CANDIDATE_CANCELLED' })
  const tasks = candidates.map(({ musicInfo: candidate, itemQuality: candidateQuality }) => {
    const attemptStartedAt = Date.now()
    let cancelRequest: (() => void) | null = null
    return {
      key: candidate.source,
      cancel: () => {
        try { cancelRequest?.() } catch {}
      },
      run: async(isCancelled: () => boolean): Promise<CandidateResult> => {
        try {
          // R165：候选缓存同样严格同档——只查候选请求档槽，不跨档复用高/低档缓存。
          // 坏形态或来自已停用健康子源的缓存条目清掉后落到下面重新取链。
          let cachedUrl = ''
          let cachedQuality = candidateQuality
          let cachedSource: Awaited<ReturnType<typeof getStoreMusicSource>> = null
          if (!isRefresh) {
            // R178：缓存条目若记录了真实交付档（如请求 flac24bit 实给 320k），按交付档读取子源并原样回传。
            const candidateEntry = await getStoreMusicUrlEntry(candidate, candidateQuality)
            if (candidateEntry) {
              if (!isPlayableCandidate(candidateEntry.url)) {
                await deleteMusicUrl(candidate, candidateQuality)
              } else {
                // 与主请求路径一致：缓存命中读子源键（v6.0 起双写），老缓存无子源时降级空
                const entryQuality = candidateEntry.quality
                cachedSource = (await getStoreMusicSource(candidate, entryQuality)) ?? (entryQuality === candidateQuality ? null : await getStoreMusicSource(candidate, candidateQuality))
                const sourceDisabled = cachedSource?.id && typeof isMusicSourceDisabled === 'function'
                  ? await isMusicSourceDisabled(cachedSource.id)
                  : false
                if (sourceDisabled) {
                  await deleteMusicUrl(candidate, candidateQuality)
                  cachedSource = null
                } else {
                  cachedUrl = candidateEntry.url
                  cachedQuality = entryQuality
                }
              }
            }
          }
          if (isCancelled()) throw candidateCancelled()
          if (cachedUrl && !isRefresh && isPlayableCandidate(cachedUrl)) {
            const cachedFragment = cachedSource?.fragment === true
            playbackAttempts.push({ source: cachedSource?.id ?? candidate.source, platform: cachedSource?.platform ?? candidate.source, owner: 'host', stage: 'fallback', ok: true, code: 'OK', latencyMs: Date.now() - attemptStartedAt, requestedQuality: candidateQuality, deliveredQuality: cachedQuality })
            return { url: cachedUrl, musicInfo: candidate, quality: cachedQuality, isFromCache: true, subSource: cachedSource?.id ?? '', subSourceName: cachedSource?.name ?? '', sourcePlatform: cachedSource?.platform ?? '', fragment: cachedFragment, lowBitrate: cachedSource?.lowBitrate === true, qualityConfidence: cachedSource?.qualityConfidence ?? 'unknown', requestedQuality: candidateQuality, expiresAt: 0, verified: true, cacheable: true }
          }

          let reqPromise: Promise<{ url: string, type: LX.Quality, subSource?: string, subSourceName?: string, sourcePlatform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown', qualityCeilingApplied?: boolean, expiresAt?: number, verified?: boolean, cacheable?: boolean }>
          try {
            const handle = musicSdk[candidate.source].getMusicUrl(toOldMusicInfo(candidate), candidateQuality, traceId)
            cancelRequest = () => { try { handle.canceleFn?.() } catch {} }
            reqPromise = handle.promise
          } catch (err: any) {
            reqPromise = Promise.reject(err)
          }
          if (isCancelled()) {
            try { cancelRequest?.() } catch {}
            throw candidateCancelled()
          }
          const { url, type, subSource = '', subSourceName = '', sourcePlatform = '', fragment = false, lowBitrate = false, qualityConfidence = 'exact', qualityCeilingApplied = false, expiresAt = 0, verified = true, cacheable = true } = await raceWithBudget(reqPromise, playbackBudget, playbackAttempts, () => { try { cancelRequest?.() } catch {} })
          if (isCancelled()) {
            try { cancelRequest?.() } catch {}
            throw candidateCancelled()
          }
          const candUnusable = classifyUnusableUrl(url)
          if (candUnusable) {
            const candErr = new Error(`${candUnusable}: 源返回的结果不可用`) as Error & { code?: string }
            candErr.code = candUnusable
            throw candErr
          }
          playbackAttempts.push({ source: subSource || candidate.source, platform: sourcePlatform || candidate.source, owner: 'host', stage: 'fallback', ok: true, code: 'OK', latencyMs: Date.now() - attemptStartedAt, requestedQuality: candidateQuality, deliveredQuality: type })
          return { musicInfo: candidate, url, quality: type, isFromCache: false, subSource, subSourceName, sourcePlatform, fragment, lowBitrate, qualityConfidence, qualityCeilingApplied, requestedQuality: candidateQuality, expiresAt, verified, cacheable }
        } catch (err: any) {
          // 已胜出的候选会取消其余任务；晚到失败不再写 attempts，避免同一 trace 出现两条归因。
          if (!isCancelled()) playbackAttempts.push({ source: candidate.source, platform: candidate.source, owner: 'host', stage: 'fallback', ok: false, code: classifyPlaybackErrorCode(err), latencyMs: Date.now() - attemptStartedAt, requestedQuality: candidateQuality })
          throw err
        }
      },
    }
  })

  const winner = await racePlaybackCandidates(tasks)
  onToggleSource(winner.value.musicInfo)
  return { ...winner.value, attempts: playbackAttempts }
}

/**
 * 获取在线音乐URL
 */
export const handleGetOnlineMusicUrl = async({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource, traceId, budget, attempts, waitForExactMs, signal }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource: boolean
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  traceId?: string
  budget?: PlaybackBudget
  attempts?: PlaybackAttempt[]
  /** R179：后台高音质升级专用：传给音源仓的精确档等待窗口（毫秒） */
  waitForExactMs?: number
  /** R180：可取消信号（后台升级请求中止时调用 canceleFn 通知源仓） */
  signal?: PlaybackCancelSignal
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  isFromCache: boolean
  subSource: string
  subSourceName: string
  sourcePlatform: string
  fragment?: boolean
  lowBitrate?: boolean
  qualityConfidence?: 'exact' | 'estimated' | 'unknown'
  qualityCeilingApplied?: boolean
  expiresAt?: number
  verified?: boolean
  cacheable?: boolean
  requestedQuality?: LX.Quality
  attempts?: PlaybackAttempt[]
}> => {
  throwIfPlaybackCanceled(signal)
  // R89：主动下线的源连 URL 缓存都不能读，避免历史缓存把 au 重新带回播放链路。
  if (!isPlaybackSourceEnabled(musicInfo.source)) throw createSourceDisabledError(musicInfo.source)
  const playbackBudget = budget ?? createPlaybackBudget()
  const playbackAttempts = attempts ?? []
  // b70 诊断：音源初始化检查打点（若卡在此步说明 apiInitPromise 未 resolve；15s 兜底超时）
  const initPromise = global.lx.apiInitPromise[0]
  log.diagnose(`[播放诊断] 检查音源初始化: apiInitPromise类型=${initPromise instanceof Promise ? 'Promise' : String(initPromise)}`)
  if (initPromise instanceof Promise) {
    const initResult = await raceWithTimeout(initPromise, SOURCE_INIT_TIMEOUT_MS, { message: '音源初始化超时(15s)' })
    if (!initResult) throw new Error('source init failed')
    log.diagnose(`[播放诊断] 音源初始化完成: 结果=${!!initResult}`)
  } else if (!initPromise) {
    throw new Error('source init failed')
  }
  throwIfPlaybackCanceled(signal)
  // console.log(musicInfo.source)
  const targetQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
  const fallbackOwner = global.lx.fallbackOwners?.[musicInfo.source]
  const primaryOwner = resolvePlaybackOwner(fallbackOwner)

  let reqPromise: Promise<{ url: string, type: LX.Quality, subSource?: string, subSourceName?: string, sourcePlatform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown', qualityCeilingApplied?: boolean, expiresAt?: number, verified?: boolean, cacheable?: boolean }>
  let cancelPrimaryRequest: (() => void) | null = null
  let cleanupAbort: () => void = () => {}
  const primaryStartedAt = Date.now()
  try {
    const handle = musicSdk[musicInfo.source].getMusicUrl(toOldMusicInfo(musicInfo), targetQuality, traceId, waitForExactMs && waitForExactMs > 0 ? { waitForExactMs } : undefined)
    cancelPrimaryRequest = () => { try { handle.canceleFn?.() } catch {} }
    reqPromise = handle.promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }
  if (signal) {
    if (signal.aborted) {
      try { cancelPrimaryRequest?.() } catch {}
      throw createPlaybackCanceledError()
    }
    let rejectOnAbort: ((err: unknown) => void) | null = null
    const abortPromise = new Promise<never>((_resolve, reject) => { rejectOnAbort = reject })
    const onAbort = () => {
      try { cancelPrimaryRequest?.() } catch {}
      rejectOnAbort?.(createPlaybackCanceledError())
    }
    signal.addEventListener('abort', onAbort)
    cleanupAbort = () => { signal.removeEventListener('abort', onAbort) }
    reqPromise = Promise.race([reqPromise, abortPromise])
  }
  return raceWithBudget<{ url: string, type: LX.Quality, subSource?: string, subSourceName?: string, sourcePlatform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown', qualityCeilingApplied?: boolean, expiresAt?: number, verified?: boolean, cacheable?: boolean }>(reqPromise, playbackBudget, playbackAttempts, () => { try { cancelPrimaryRequest?.() } catch {} }).then(({ url, type, subSource = '', subSourceName = '', sourcePlatform = '', fragment = false, lowBitrate = false, qualityConfidence = 'exact', qualityCeilingApplied = false, expiresAt = 0, verified = true, cacheable = true }: { url: string, type: LX.Quality, subSource?: string, subSourceName?: string, sourcePlatform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown', qualityCeilingApplied?: boolean, expiresAt?: number, verified?: boolean, cacheable?: boolean }) => {
    /* v9.1：源返回 200 但结果是空串/HTML/JSON 时不会抛异常，旧代码会当成功返回 →
     * 既不复用换源、也把坏结果当"播放成功"记账。这里按形态判据拦下，抛错交给下方 catch
     * 走正常换源链路（错误码进 attempts，便于健康面板归因）。 */
    const unusablePrimary = classifyUnusableUrl(url)
    if (unusablePrimary) {
      // 失败 attempts 统一由下方 catch 落一条，这里不再预先 push，避免同一次 primary 重复计数
      const guardErr = new Error(`${unusablePrimary}: 源返回的结果不可用`) as Error & { code?: string }
      guardErr.code = unusablePrimary
      throw guardErr
    }
    playbackAttempts.push({ source: subSource || musicInfo.source, platform: musicInfo.source, owner: primaryOwner, stage: 'primary', ok: true, code: 'OK', latencyMs: Date.now() - primaryStartedAt, requestedQuality: targetQuality, deliveredQuality: type })
    return { musicInfo, url, quality: type, isFromCache: false, subSource, subSourceName, sourcePlatform, fragment, lowBitrate, qualityConfidence, qualityCeilingApplied, requestedQuality: targetQuality, attempts: playbackAttempts, expiresAt, verified, cacheable }
  }).catch(async(err: any) => {
    playbackAttempts.push({ source: musicInfo.source, platform: musicInfo.source, owner: primaryOwner, stage: 'primary', ok: false, code: classifyPlaybackErrorCode(err), latencyMs: Date.now() - primaryStartedAt, requestedQuality: targetQuality })
    if (signal?.aborted) {
      if (err && typeof err === 'object') err.attempts = playbackAttempts
      throw createPlaybackCanceledError()
    }
    if (isBudgetExhausted(playbackBudget)) throw createBudgetExhaustedError(playbackAttempts)
    logger.warn('PlaySource', 'toggle source failed: ' + toLogText(sanitizeError(err)))
    // P1：显式 source 所有权的源内部已完成换源，App 不再重复搜索；未声明源保持旧行为。
    if (!allowToggleSource || isRateLimitPlaybackError(err) || !shouldHostFallback(fallbackOwner)) {
      if (err && typeof err === 'object') err.attempts = playbackAttempts
      throw err
    }
    onToggleSource()
    // 换源候选处理：先复用 10 分钟候选缓存；候选全部请求失败时，
    // 若是刷新场景则强制重搜一次兜底，避免旧候选全死时"换不了源"直接卡死
    const tryCandidates = async(forceSearch: boolean): Promise<{
      url: string
      musicInfo: LX.Music.MusicInfoOnline
      quality: LX.Quality
      isFromCache: boolean
      subSource: string
      subSourceName: string
      sourcePlatform: string
    } | null> => {
      const otherSource = await getOtherSource(musicInfo, forceSearch)
      if (!otherSource.length) return null
      return getOnlineOtherSourceMusicUrl({
        musicInfos: [...otherSource],
        onToggleSource,
        quality,
        isRefresh,
        retryedSource: [musicInfo.source],
        traceId,
        budget: playbackBudget,
        attempts: playbackAttempts,
      })
    }
    let toggledResult = null
    try {
      toggledResult = await tryCandidates(false)
    } catch (toggleErr) {
      logger.warn('PlaySource', 'toggle source candidates failed: ' + toLogText(sanitizeError(toggleErr)))
    }
    if (!toggledResult && isRefresh) {
      try {
        toggledResult = await tryCandidates(true)
      } catch (e) {
        logger.warn('PlaySource', 'force re-search other source failed: ' + toLogText(sanitizeError(e)))
      }
    }
    if (toggledResult) return toggledResult
    if (err && typeof err === 'object') err.attempts = playbackAttempts
    throw err
  }).finally(cleanupAbort)
}


export const getOnlineOtherSourcePicUrl = async({ musicInfos, onToggleSource, isRefresh, retryedSource = [] }: {
  musicInfos: LX.Music.MusicInfoOnline[]
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  let musicInfo: LX.Music.MusicInfoOnline | null = null
  // eslint-disable-next-line no-cond-assign
  while (musicInfo = (musicInfos.shift()!)) {
    if (retryedSource.includes(musicInfo.source)) continue
    retryedSource.push(musicInfo.source)
    // if (!assertApiSupport(musicInfo.source)) continue
    logger.debug('PlaySource', 'try toggle to: ' + String(musicInfo.source) + ' ' + String(musicInfo.name) + ' - ' + String(musicInfo.singer) + ' (' + String(musicInfo.interval) + ')')
    onToggleSource(musicInfo)
    break
  }
  if (!musicInfo) throw new Error(global.i18n.t('toggle_source_failed'))

  if (musicInfo.meta.picUrl && !isRefresh) return { musicInfo, url: musicInfo.meta.picUrl, isFromCache: true }

  let reqPromise
  try {
    reqPromise = musicSdk[musicInfo.source].getPic(toOldMusicInfo(musicInfo))
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }
  // retryedSource.includes(musicInfo.source)
  return reqPromise.then((url: string) => {
    return { musicInfo, url, isFromCache: false }
    // eslint-disable-next-line @typescript-eslint/promise-function-async
  }).catch((err: any) => {
    logger.warn('PlaySource', 'toggle failed: ' + toLogText(sanitizeError(err)))
    return getOnlineOtherSourcePicUrl({ musicInfos, onToggleSource, isRefresh, retryedSource })
  })
}

/**
 * 获取在线歌曲封面
 */
export const handleGetOnlinePicUrl = async({ musicInfo, isRefresh, onToggleSource, allowToggleSource }: {
  musicInfo: LX.Music.MusicInfoOnline
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  allowToggleSource: boolean
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  // console.log(musicInfo.source)
  let reqPromise
  try {
    reqPromise = musicSdk[musicInfo.source].getPic(toOldMusicInfo(musicInfo))
  } catch (err) {
    reqPromise = Promise.reject(err)
  }
  return reqPromise.then((url: string) => {
    return { musicInfo, url, isFromCache: false }
  }).catch(async(err: any) => {
    logger.warn('PlaySource', 'toggle failed: ' + toLogText(sanitizeError(err)))
    if (!allowToggleSource) throw err
    onToggleSource()
    // eslint-disable-next-line @typescript-eslint/promise-function-async
    return getOtherSource(musicInfo).then(otherSource => {
      // console.log('find otherSource', otherSource.length)
      if (otherSource.length) {
        return getOnlineOtherSourcePicUrl({
          musicInfos: [...otherSource],
          onToggleSource,
          isRefresh,
          retryedSource: [musicInfo.source],
        })
      }
      throw err
    })
  })
}


export const getOnlineOtherSourceLyricInfo = async({ musicInfos, onToggleSource, isRefresh, retryedSource = [] }: {
  musicInfos: LX.Music.MusicInfoOnline[]
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
}): Promise<{
  lyricInfo: LX.Music.LyricInfo | LX.Player.LyricInfo
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  let musicInfo: LX.Music.MusicInfoOnline | null = null
  // eslint-disable-next-line no-cond-assign
  while (musicInfo = (musicInfos.shift()!)) {
    if (retryedSource.includes(musicInfo.source)) continue
    retryedSource.push(musicInfo.source)
    // if (!assertApiSupport(musicInfo.source)) continue
    logger.debug('PlaySource', 'try toggle to: ' + String(musicInfo.source) + ' ' + String(musicInfo.name) + ' - ' + String(musicInfo.singer) + ' (' + String(musicInfo.interval) + ')')
    onToggleSource(musicInfo)
    break
  }
  if (!musicInfo) throw new Error(global.i18n.t('toggle_source_failed'))

  if (!isRefresh) {
    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo) return { musicInfo, lyricInfo, isFromCache: true }
  }

  let reqPromise
  try {
    // TODO: remove any type
    reqPromise = (musicSdk[musicInfo.source].getLyric(toOldMusicInfo(musicInfo))).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }
  // retryedSource.includes(musicInfo.source)
  return reqPromise.then(async(lyricInfo: LX.Music.LyricInfo) => {
    return existTimeExp.test(lyricInfo.lyric) ? {
      lyricInfo,
      musicInfo,
      isFromCache: false,
    } : Promise.reject(new Error('failed'))
    // eslint-disable-next-line @typescript-eslint/promise-function-async
  }).catch((err: any) => {
    logger.warn('PlaySource', 'toggle failed: ' + toLogText(sanitizeError(err)))
    return getOnlineOtherSourceLyricInfo({ musicInfos, onToggleSource, isRefresh, retryedSource })
  })
}

/**
 * 获取在线歌词信息
 */
export const handleGetOnlineLyricInfo = async({ musicInfo, onToggleSource, isRefresh, allowToggleSource }: {
  musicInfo: LX.Music.MusicInfoOnline
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  allowToggleSource: boolean
}): Promise<{
  musicInfo: LX.Music.MusicInfoOnline
  lyricInfo: LX.Music.LyricInfo | LX.Player.LyricInfo
  isFromCache: boolean
}> => {
  // console.log(musicInfo.source)
  let reqPromise
  try {
    // TODO: remove any type
    reqPromise = (musicSdk[musicInfo.source].getLyric(toOldMusicInfo(musicInfo))).promise
  } catch (err) {
    reqPromise = Promise.reject(err)
  }
  return reqPromise.then(async(lyricInfo: LX.Music.LyricInfo) => {
    return existTimeExp.test(lyricInfo.lyric) ? {
      musicInfo,
      lyricInfo,
      isFromCache: false,
    } : Promise.reject(new Error('failed'))
  }).catch(async(err: any) => {
    logger.warn('PlaySource', 'toggle failed: ' + toLogText(sanitizeError(err)))
    if (!allowToggleSource) throw err

    onToggleSource()
    // eslint-disable-next-line @typescript-eslint/promise-function-async
    return getOtherSource(musicInfo).then(otherSource => {
      // console.log('find otherSource', otherSource.length)
      if (otherSource.length) {
        return getOnlineOtherSourceLyricInfo({
          musicInfos: [...otherSource],
          onToggleSource,
          isRefresh,
          retryedSource: [musicInfo.source],
        })
      }
      throw err
    })
  })
}

/**
 * 当前播放音质的短标签映射（真实解析结果展示用）
 * - 播放时由音乐源 SDK 解析 URL 后返回的实际音质（type），
 *   与请求音质可能不同（如请求 flac 降级后实际为 128k）
 * - 用于底部播放栏 / 播放页展示"当前播放的真实音质"
 */
export const PLAY_QUALITY_LABELS: Record<string, string> = {
  flac24bit: 'FLAC24',
  flac: 'FLAC',
  hires: 'Hi-Res',
  '24bit': '24BIT',
  wav: 'WAV',
  ape: 'APE',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
}

/**
 * 将音质值转为展示标签；空值/未知值返回空字符串（调用方据此隐藏）
 * R165：qualityConfidence 非 exact 时追加后缀（unknown→待确认，estimated→估算），
 * 未验真/无码率证据的交付不能只显示精确的 FLAC/128K 标签。
 */
export const getPlayQualityLabel = (
  quality: string,
  lowBitrate = false,
  lowBitrateLabel = '低码率',
  qualityConfidence: 'exact' | 'estimated' | 'unknown' = 'exact',
  confidenceUnknownLabel = '待确认',
  confidenceEstimatedLabel = '估算',
): string => {
  if (!quality) return ''
  const base = PLAY_QUALITY_LABELS[quality] ?? quality.toUpperCase()
  let label = lowBitrate ? `${base} · ${lowBitrateLabel}` : base
  if (qualityConfidence === 'unknown') label = `${label} · ${confidenceUnknownLabel || '待确认'}`
  else if (qualityConfidence === 'estimated') label = `${label} · ${confidenceEstimatedLabel || '估算'}`
  return label
}

// ============================================================
// 音源失败原因友好化（v4.0：播放失败提示本地化摘要）
// 音源聚合失败 message 格式（v3.0+）：`CODE: 所有源均失败 [[q] 源: 原因 | ...]`
// 或 `CODE: 单源原因`；内置源错误为 requestMsg 文案（detail 可能为中文）
// ============================================================
// 音源侧 ERROR_CODES 共 16 个（v8.13）。每个码映射到三语 key；用户界面只显示标签，
// 不拼接源侧 detail。两个历史码名（TIMEOUT / TOO_MANY_REQUESTS）保留，兼容其他源/旧路径。
const FAIL_CODE_I18N_KEY = {
  NOT_FOUND: 'player_error_not_found',
  NETWORK_ERROR: 'player_error_network',
  NETWORK_TIMEOUT: 'player_error_timeout',
  TIMEOUT: 'player_error_timeout', // 历史码名，保留兼容
  PARAM_ERROR: 'player_error_param',
  CONFIG_ERROR: 'player_error_config',
  RATE_LIMIT: 'player_error_rate_limit',
  TOO_MANY_REQUESTS: 'player_error_rate_limit', // 历史码名，保留兼容
  SERVER_ERROR: 'player_error_server',
  MISMATCH: 'player_error_song_mismatch', // 历史码名，保留兼容
  SONG_MISMATCH: 'player_error_song_mismatch',
  LINK_EXPIRED: 'player_error_link_expired',
  PREVIEW_FRAGMENT: 'player_error_preview',
  NOT_AUDIO: 'player_error_not_audio',
  STREAM_PLAYLIST: 'player_error_stream_playlist',
  TRUNCATED_MEDIA: 'player_error_truncated',
  BAD_ENVELOPE: 'player_error_bad_envelope',
  CONTRACT_ERROR: 'player_error_contract',
  CANCELED: 'player_error_canceled',
  BUDGET_EXHAUSTED: 'player_error_budget',
  // R89：产品侧主动下线的源（当前为 au）。与上游失败分开，避免健康账把“我们关了”算成“源坏了”。
  SOURCE_DISABLED: 'player_error_source_disabled',
  // R75：R71d 新增的业务否定码。源存在但不支持该 action，语义是「没有这个能力」
  // 而不是「调用失败」——缺这一条会落 player_error_unknown，把 miss 显示成「未知错误」。
  UNSUPPORTED_ACTION: 'player_error_unsupported',
  UNKNOWN: 'player_error_unknown',
} as const

type PlayErrorCode = keyof typeof FAIL_CODE_I18N_KEY

export const formatPlayError = (err: any): string => {
  const fallback = global.i18n.t('player__error')
  const msg = String(err?.message ?? '')
  if (!msg) return fallback
  const m = msg.match(/^([A-Z_]+):\s*(.*)$/)
  if (!m) {
    // App 侧少数错误没有 CODE 前缀，不再把可能含中文的原始 message 直出；
    // 仅保留已知的 source init failed，其余统一走本地化兜底，详细原因由诊断日志承接。
    if (msg.startsWith('source init failed')) return global.i18n.t('player__source_init_failed')
    return fallback
  }
  const [, code] = m
  const key = FAIL_CODE_I18N_KEY[code as PlayErrorCode]
  // 源侧 detail（rest）可能是中文说明，用户界面不再拼接；诊断链仍保留原始 err。
  return key ? global.i18n.t(key) : code
}
