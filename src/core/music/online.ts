import {
  saveLyric,
  saveMusicUrl,
  saveMusicSource,
  getMusicUrl as getStoreMusicUrl,
  getStoreMusicSource,
  deleteMusicUrl,
  isMusicSourceDisabled,
} from '@/utils/data'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { createSourceDisabledError, isPlayableCandidate } from './playbackGuard'
import { isPlaybackSourceEnabled } from '@/config/sourceAvailability'
import { isUnlocked } from '@/core/license'

import {
  buildLyricInfo,
  getPlayQuality,
  handleGetOnlineLyricInfo,
  handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl,
  getCachedLyricInfo,
} from './utils'
import { log } from '@/utils/log'
import { createHealthTraceId, recordCacheHit, recordPlayResult, setPendingPlayback } from '@/core/healthLog'
import type { HealthContext } from '@/core/healthLog'
import type { PlaybackAttempt } from './playbackBudget'

/* export const setMusicUrl = ({ musicInfo, type, url }: {
  musicInfo: LX.Music.MusicInfo
  type: LX.Quality
  url: string
}) => {
  saveMusicUrl(musicInfo, type, url)
}

export const setPic = (datas: {
  listId: string
  musicInfo: LX.Music.MusicInfo
  url: string
}) => {
  datas.musicInfo.img = datas.url
  updateMusicInfo({
    listId: datas.listId,
    id: datas.musicInfo.songmid,
    data: { img: datas.url },
    musicInfo: datas.musicInfo,
  })
}
 */


// 单源取链总超时（外层兜底；预算计时器须先于它触发）
const URL_FETCH_TIMEOUT_MS = 25_000

let lastLicenseModalAt = 0
const showLicenseModalThrottled = () => {
  const now = Date.now()
  if (now - lastLicenseModalAt < 2000) return
  lastLicenseModalAt = now
  // 动态引入避免 core/music → navigation → screens → core/music 的静态环
  void import('@/navigation').then(({ showLicenseModal }) => { showLicenseModal() }).catch(() => {})
}

export const getMusicUrl = async({ musicInfo, quality, isRefresh, allowToggleSource = true, onToggleSource = () => {}, onQuality = () => {}, onSource = () => {}, onFragment = () => {}, recordPlay = true, context }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  onQuality?: (quality: LX.Quality, meta?: { lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' }) => void
  onSource?: (source: { id: string, name: string, platform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' } | null) => void
  onFragment?: (fragment: boolean) => void
  recordPlay?: boolean
  /** 健康统计请求上下文（下载取链传 download，避免混入用户取链） */
  context?: HealthContext
}): Promise<string> => {
  // 离线授权门禁（v1.9.4-b4）：取在线播放链是「这首能不能出声」的唯一出口，
  // 放在最前面是为了连原生平台（kw/kg/tx 等内置 SDK）和 URL 缓存一起挡住——
  // 只在脚本加载处设卡，未授权用户仍能靠内置 SDK 直接播放。
  if (!await isUnlocked()) {
    showLicenseModalThrottled()
    throw Object.assign(new Error('未授权：本机尚未激活，请到「设置 → 关于 → 本机授权」输入激活码'), { code: 'LICENSE' })
  }
  // R89：au 默认关闭。这里先于 URL 缓存/音质降级拦掉，历史/收藏里的 au 曲目不会复用旧链。
  if (!isPlaybackSourceEnabled(musicInfo.source)) throw createSourceDisabledError(musicInfo.source)
  // if (!musicInfo._types[type]) {
  //   // 兼容旧版酷我源搜索列表过滤128k音质的bug
  //   if (!(musicInfo.source == 'kw' && type == '128k')) throw new Error('该歌曲没有可播放的音频')

  //   // return Promise.reject(new Error('该歌曲没有可播放的音频'))
  // }
  const targetQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
  // 一次播放请求一个 traceId；缓存命中也要用它关联后续 playerPlaying。
  const traceId = createHealthTraceId()
  // v1.9.4-b70/R165：URL 缓存严格同档命中——只查当前请求档槽，删除高→低/低→高跨档遍历。
  // 之前请求 flac 被降档写入 128k 槽后，再次选无损会直接命中 128k 缓存，再也不尝试真无损；
  // 反向请求 128k 也可能命中旧 FLAC 槽越档返回。降档结果仍按实际交付档单独存槽，
  // 供用户之后确实选择该档时复用；坏形态或来自已停用健康子源的条目直接清掉并重新取链。
  let cachedUrl = ''
  let cachedQuality = targetQuality
  let cachedSource: Awaited<ReturnType<typeof getStoreMusicSource>> = null
  if (!isRefresh) {
    const url = await getStoreMusicUrl(musicInfo, targetQuality)
    if (url) {
      if (!isPlayableCandidate(url)) {
        await deleteMusicUrl(musicInfo, targetQuality)
      } else {
        const source = await getStoreMusicSource(musicInfo, targetQuality)
        const sourceDisabled = source?.id && typeof isMusicSourceDisabled === 'function'
          ? await isMusicSourceDisabled(source.id)
          : false
        if (sourceDisabled) {
          await deleteMusicUrl(musicInfo, targetQuality)
        } else {
          cachedUrl = url
          cachedQuality = targetQuality
          cachedSource = source
        }
      }
    }
  }
  /* v1.9.6：App 的 URL 缓存（data.ts getMusicUrl）已按档位 TTL + 源仓 expiresAt 收敛，
   * 命中后仍先过形态判据；判据不过就清掉这条缓存，落下去走正常取链。 */
  if (cachedUrl && !isRefresh && isPlayableCandidate(cachedUrl)) {
    const cachedFragment = cachedSource?.fragment === true
    const cachedLowBitrate = cachedSource?.lowBitrate === true
    // 旧版缓存无置信度旁路：不能凭缓存 URL 就声称精确档，缺省按 unknown 展示「待确认」
    const cachedQualityConfidence = cachedSource?.qualityConfidence ?? 'unknown'
    onQuality(cachedQuality, { lowBitrate: cachedLowBitrate, qualityConfidence: cachedQualityConfidence })
    // v6.0：缓存命中读子源键（在线请求成功后双写，缓存播放也能显示「平台 · 子源名」）
    // v6.0：必须 await 读子源后再回调——若用 void 异步回调，player.ts 的 finally 会在播放成功
    // 后清空 gettingUrlId，异步回调晚到即被 onSource 防串歌校验拦截 → setPlaySource 永不执行 →
    // 播放页只显示平台名（已用时序模拟 100% 复现）。await 后 onSource 在 getMusicUrl resolve 前
    // 同步执行（gettingUrlId 仍为当前歌），校验放行。
    onSource(cachedSource ? { ...cachedSource, fragment: cachedFragment, lowBitrate: cachedLowBitrate, qualityConfidence: cachedQualityConfidence } : null)
    onFragment(cachedFragment)
    // 缓存命中不证明音源当前可出链：单独记 cache_hit，不进成功率；用来解释“听歌了但本地诊断 0 次”。
    // 预加载（recordPlay:false）命中缓存只是提前拿到了 URL，既不是真实播放，也不该算一次缓存播放。
    if (recordPlay) {
      const cachedPlatform = cachedSource?.platform ? cachedSource.platform : musicInfo.source
      setPendingPlayback({
        traceId,
        musicId: String(musicInfo.id),
        platform: cachedPlatform,
        quality: cachedQuality,
        sourceId: cachedSource?.id,
      })
      void recordCacheHit({
        platform: cachedPlatform,
        quality: cachedQuality,
        sourceId: cachedSource?.id,
        context: 'user',
      })
      // 预加载成功后真正播放会走这里：这是真实播放请求，必须记 play_result；但取链已在预加载时记过，
      // 不能再用一次 chain_result 重复放大取链次数。实际播放由 playerPlaying 另行记 playback_start。
      void recordPlayResult({
        traceId,
        platform: cachedPlatform,
        quality: cachedQuality,
        ok: true,
        latencyMs: 0,
        sourceId: cachedSource?.id,
        fragment: cachedFragment,
        recordPlay: true,
        recordChain: false,
        context: 'user',
      })
    }
    return cachedUrl
  }

  // b70 诊断：获取链接全链路打点（写运行诊断日志，fire-and-forget 不阻塞）
  const startTs = Date.now()
  // 请求级 settled 闸门：超时/失败一旦定案，晚到的成功不得再写账、留 pending 或回放 UI 回调。
  // 否则 25s 超时后会补一条成功 play_result，并留下 stale pending，下一次 playerPlaying 可能串记。
  let requestSettled = false
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  const markSettled = () => {
    if (requestSettled) return false
    requestSettled = true
    if (timeoutId != null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
    return true
  }
  // 2.4：一次播放一个 traceId；换源候选复用同一个，串起源侧多次取链事件
  log.diagnose(`[播放诊断] 获取链接开始: 歌=${musicInfo.name} 源=${musicInfo.source} 音质=${targetQuality} 刷新=${isRefresh} trace=${traceId}`)
  // b70 诊断：兜底超时——防止任何链路异常导致 promise 永不 settle（无限 00:00），25s 强制失败并打点
  const urlPromise = handleGetOnlineMusicUrl({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource, traceId }).then(({ url, quality: targetQuality, musicInfo: targetMusicInfo, isFromCache, subSource, subSourceName, sourcePlatform, fragment, lowBitrate = false, qualityConfidence = 'exact', qualityCeilingApplied = false, requestedQuality = targetQuality, attempts, expiresAt = 0, verified = true, cacheable = true }) => {
    if (requestSettled) {
      log.diagnose(`[播放诊断] 链接获取晚到成功已丢弃: 歌=${musicInfo.name} 耗时=${Date.now() - startTs}ms trace=${traceId}`)
      return url
    }
    markSettled()

    const source = (subSource || sourcePlatform || fragment === true)
      ? { id: subSource || '', name: subSourceName || subSource || '', platform: sourcePlatform || '', fragment, lowBitrate, qualityConfidence }
      : null
    const cacheMeta = { expiresAt, verified, cacheable }
    if (targetMusicInfo.id != musicInfo.id && !isFromCache) {
      void saveMusicUrl(targetMusicInfo, targetQuality, url, cacheMeta)
      if (source) void saveMusicSource(targetMusicInfo, targetQuality, source)
    }
    void saveMusicUrl(musicInfo, targetQuality, url, cacheMeta)
    if (source) void saveMusicSource(musicInfo, targetQuality, source)
    onQuality(targetQuality, { lowBitrate, qualityConfidence })
    onSource(source)
    onFragment(Boolean(fragment))
    const healthContext = context ?? (recordPlay ? (isRefresh ? 'refresh' : 'user') : 'preload')
    if (recordPlay) {
      setPendingPlayback({
        traceId,
        musicId: String(musicInfo.id),
        platform: sourcePlatform || targetMusicInfo.source || musicInfo.source,
        quality: targetQuality,
        sourceId: subSource,
      })
    }
    void recordPlayResult({
      traceId,
      platform: sourcePlatform || targetMusicInfo.source || musicInfo.source,
      quality: targetQuality,
      ok: true,
      latencyMs: Date.now() - startTs,
      sourceId: subSource,
      fragment: fragment === true,
      attempts,
      recordPlay,
      context: healthContext,
    })
    log.diagnose(`[播放诊断] 链接获取成功: 歌=${musicInfo.name} 耗时=${Date.now() - startTs}ms 缓存=${isFromCache} 请求档=${requestedQuality} 实际档=${targetQuality} 子源=${subSourceName || subSource || '无'} 片段=${fragment ? '是' : '否'} 低码率=${lowBitrate ? '是' : '否'} 置信=${qualityConfidence} 起跑档压制=${qualityCeilingApplied ? '是' : '否'} trace=${traceId} attempts=${attempts ? JSON.stringify(attempts) : '无'}`)
    return url
  })
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      if (!markSettled()) return
      reject(Object.assign(new Error(`NETWORK_TIMEOUT: URL获取超时(${URL_FETCH_TIMEOUT_MS / 1000}s): 歌=${musicInfo.name} 源=${musicInfo.source}`), { code: 'NETWORK_TIMEOUT' }))
    }, URL_FETCH_TIMEOUT_MS)
  })
  return Promise.race([urlPromise, timeoutPromise]).catch(err => {
    // 先占位再记账：保证晚到成功在同一个 tick 内也被闸门挡住。
    markSettled()
    const codeMatch = String(err?.message || '').match(/^([A-Z_]+):/)
    const errAttempts = (err as { attempts?: PlaybackAttempt[] } | null)?.attempts
    // 2.4 归因：失败也尽量带 sourceId，避免报告把同一源拆成 platform/sourceId 两个身份。
    // 优先错误对象自带的 sourceId / detail[0].source；都取不到才退回 platform。
    const errAny = err as { code?: string, sourceId?: string, detail?: Array<{ source?: string }> } | null
    const failureSourceId = errAny?.sourceId ?? errAny?.detail?.[0]?.source
    void recordPlayResult({
      traceId,
      platform: musicInfo.source,
      quality: targetQuality,
      ok: false,
      code: errAny?.code ?? (codeMatch ? codeMatch[1] : 'PLAY_FAIL'),
      latencyMs: Date.now() - startTs,
      sourceId: failureSourceId,
      attempts: errAttempts,
      recordPlay,
      context: context ?? (recordPlay ? (isRefresh ? 'refresh' : 'user') : 'preload'),
    })
    log.diagnose(`[播放诊断] 链接获取失败: 歌=${musicInfo.name} 错误=${err?.message} trace=${traceId} attempts=${errAttempts ? JSON.stringify(errAttempts) : '无'}`)
    throw err
  })
}

export const getPicUrl = async({ musicInfo, listId, isRefresh, allowToggleSource = true, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoOnline
  listId?: string | null
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  if (musicInfo.meta.picUrl && !isRefresh) return musicInfo.meta.picUrl
  return handleGetOnlinePicUrl({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(({ url, musicInfo: targetMusicInfo, isFromCache }) => {
    // picRequest = null
    if (listId) {
      musicInfo.meta.picUrl = url
      void updateListMusics([{ id: listId, musicInfo }])
    }
    // savePic({ musicInfo, url, listId })
    return url
  })
}
export const getLyricInfo = async({ musicInfo, isRefresh, allowToggleSource = true, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoOnline
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  if (!isRefresh) {
    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo) return buildLyricInfo(lyricInfo)
  }

  // lrcRequest = music[musicInfo.source].getLyric(musicInfo)
  return handleGetOnlineLyricInfo({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(async({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
    // lrcRequest = null
    if (isFromCache) return buildLyricInfo(lyricInfo)
    if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, lyricInfo)
    else void saveLyric(targetMusicInfo, lyricInfo)

    return buildLyricInfo(lyricInfo)
  })
}
