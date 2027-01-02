import {
  saveLyric,
  saveMusicUrl,
  saveMusicSource,
  getMusicUrlEntry as getStoreMusicUrlEntry,
  getStoreMusicSource,
  deleteMusicUrl,
  isMusicSourceDisabled,
} from '@/utils/data'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { createSourceDisabledError, isPlayableCandidate, throwIfPlaybackCanceled, type PlaybackCancelSignal } from './playbackGuard'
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

export interface MusicDeliveryMeta {
  url: string
  requestedQuality: LX.Quality
  quality: LX.Quality
  fromCache: boolean
  expiresAt: number
  verified: boolean
  cacheable: boolean
  fragment: boolean
  lowBitrate: boolean
  qualityConfidence: 'exact' | 'estimated' | 'unknown'
  subSource?: string
  subSourceName?: string
  sourcePlatform?: string
}

// R171：下一曲预取的内存交接区。预取成功后即使结果 cacheable=false（试听片段/不可落盘）或磁盘写入尚未完成，
// 下一次真正播放也能直接拿到刚取好的链接，不再重新等源仓 1~2 秒；条目只存在内存、单次消费、严格按
// verified=false 2 分钟 / expiresAt 提前 5 秒失效 / 片段 60 秒上限收敛，不放大任何长期缓存语义。
const PREFETCH_HANDOFF_MAX_ENTRIES = 8
const PREFETCH_HANDOFF_SAFETY_MS = 5_000
const PREFETCH_HANDOFF_UNVERIFIED_TTL_MS = 2 * 60 * 1000
const PREFETCH_HANDOFF_VERIFIED_TTL_MS = 30 * 60 * 1000
const PREFETCH_HANDOFF_NONCACHEABLE_TTL_MS = 60 * 1000
const prefetchHandoffMap = new Map<string, {
  url: string
  deliveredQuality: LX.Quality
  deliveredAt: number
  validUntil: number
  expiresAt: number
  verified: boolean
  cacheable: boolean
  fragment: boolean
  lowBitrate: boolean
  qualityConfidence: 'exact' | 'estimated' | 'unknown'
  source: { id: string, name: string, platform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' } | null
}>()
const prefetchHandoffKey = (musicInfo: { id: string }, quality: LX.Quality) => `${musicInfo.id}_${quality}`
const prunePrefetchHandoffs = (now: number) => {
  for (const [key, entry] of prefetchHandoffMap) {
    if (now >= entry.validUntil) prefetchHandoffMap.delete(key)
  }
  while (prefetchHandoffMap.size >= PREFETCH_HANDOFF_MAX_ENTRIES) {
    const oldest = prefetchHandoffMap.keys().next().value
    if (oldest === undefined) break
    prefetchHandoffMap.delete(oldest)
  }
}
const savePrefetchHandoff = (musicInfo: { id: string }, meta: MusicDeliveryMeta) => {
  if (!meta.url) return
  const now = Date.now()
  prunePrefetchHandoffs(now)
  const expiresAt = Number(meta.expiresAt) || 0
  if (expiresAt > 0 && expiresAt - now <= PREFETCH_HANDOFF_SAFETY_MS) return
  const maxAge = !meta.cacheable
    ? PREFETCH_HANDOFF_NONCACHEABLE_TTL_MS
    : !meta.verified
        ? PREFETCH_HANDOFF_UNVERIFIED_TTL_MS
        : PREFETCH_HANDOFF_VERIFIED_TTL_MS
  const validUntil = expiresAt > 0 ? Math.min(now + maxAge, expiresAt - PREFETCH_HANDOFF_SAFETY_MS) : now + maxAge
  if (validUntil <= now) return
  const source = (meta.subSource ?? meta.sourcePlatform ?? (meta.fragment ? 'fragment' : ''))
    ? { id: meta.subSource ?? '', name: meta.subSourceName ?? meta.subSource ?? '', platform: meta.sourcePlatform ?? '', fragment: meta.fragment, lowBitrate: meta.lowBitrate, qualityConfidence: meta.qualityConfidence }
    : null
  prefetchHandoffMap.set(prefetchHandoffKey(musicInfo, meta.requestedQuality), {
    url: meta.url,
    deliveredQuality: meta.quality,
    deliveredAt: now,
    validUntil,
    expiresAt,
    verified: meta.verified,
    cacheable: meta.cacheable,
    fragment: meta.fragment,
    lowBitrate: meta.lowBitrate,
    qualityConfidence: meta.qualityConfidence,
    source,
  })
}
const takePrefetchHandoff = (musicInfo: { id: string }, requestedQuality: LX.Quality) => {
  const key = prefetchHandoffKey(musicInfo, requestedQuality)
  const entry = prefetchHandoffMap.get(key)
  if (!entry) return null
  prefetchHandoffMap.delete(key)
  if (Date.now() >= entry.validUntil) return null
  // R178：预取拿到的片段（试听版）不得直接交接给真实播放——
  // 真实点播必须再走一次完整取链；否则预取瞬间全源失败拿到 6s 片段后，切歌会直接锁死成试听版。
  if (entry.fragment) {
    log.diagnose(`[播放诊断] 预取交接丢弃片段: 歌=${musicInfo.id} 实际档=${entry.deliveredQuality}`)
    return null
  }
  return entry
}

let lastLicenseModalAt = 0
const showLicenseModalThrottled = () => {
  const now = Date.now()
  if (now - lastLicenseModalAt < 2000) return
  lastLicenseModalAt = now
  // 动态引入避免 core/music → navigation → screens → core/music 的静态环
  void import('@/navigation').then(({ showLicenseModal }) => { showLicenseModal() }).catch(() => {})
}

export const getMusicUrl = async({ musicInfo, quality, isRefresh, allowToggleSource = true, onToggleSource = () => {}, onQuality = () => {}, onSource = () => {}, onFragment = () => {}, recordPlay = true, context, onDeliveryMeta, waitForExactMs, forUpgrade = false, signal }: {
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
  /** R170/R171：向预取器回报交付元信息（过期时间/验真/是否片段/实际档位），用于按需刷新与内存交接 */
  onDeliveryMeta?: (meta: MusicDeliveryMeta) => void
  /** R179：后台自动升级高音质时传给音源仓的精确档等待窗口（毫秒）；普通播放不传，保持秒播 */
  waitForExactMs?: number
  /** R179：后台升级请求不写下一曲预取交接、不重复记 App 侧 preload 账 */
  forUpgrade?: boolean
  /** R180：可取消信号（后台升级切歌/停止/暂停时中止并通知源仓 cancelMusicUrl） */
  signal?: PlaybackCancelSignal
}): Promise<string> => {
  throwIfPlaybackCanceled(signal)
  // 离线授权门禁（v1.9.4-b4）：取在线播放链是「这首能不能出声」的唯一出口，
  // 放在最前面是为了连原生平台（kw/kg/tx 等内置 SDK）和 URL 缓存一起挡住——
  // 只在脚本加载处设卡，未授权用户仍能靠内置 SDK 直接播放。
  if (!await isUnlocked()) {
    showLicenseModalThrottled()
    throw Object.assign(new Error('未授权：本机尚未激活，请到「设置 → 关于 → 本机授权」输入激活码'), { code: 'LICENSE' })
  }
  throwIfPlaybackCanceled(signal)
  // R89：au 默认关闭。这里先于 URL 缓存/音质降级拦掉，历史/收藏里的 au 曲目不会复用旧链。
  if (!isPlaybackSourceEnabled(musicInfo.source)) throw createSourceDisabledError(musicInfo.source)
  // if (!musicInfo._types[type]) {
  //   // 兼容旧版酷我源搜索列表过滤128k音质的bug
  //   if (!(musicInfo.source == 'kw' && type == '128k')) throw new Error('该歌曲没有可播放的音频')

  //   // return Promise.reject(new Error('该歌曲没有可播放的音频'))
  // }
  const targetQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
  const requestedQuality = targetQuality
  // 一次播放请求一个 traceId；缓存命中也要用它关联后续 playerPlaying。
  const traceId = createHealthTraceId()
  // v1.9.4-b70/R165：URL 缓存严格同档命中——只查当前请求档槽，删除高→低/低→高跨档遍历。
  // 之前请求 flac 被降档写入 128k 槽后，再次选无损会直接命中 128k 缓存，再也不尝试真无损；
  // 反向请求 128k 也可能命中旧 FLAC 槽越档返回。降档结果仍按实际交付档单独存槽，
  // 供用户之后确实选择该档时复用；坏形态或来自已停用健康子源的条目直接清掉并重新取链。
  // R171：预取内存交接优先于磁盘缓存（单次消费）。覆盖 cacheable=false 的试听片段与“预取刚返回、磁盘还没写完”的竞态；
  // 实际音质/子源/片段标记按预取时交付结果原样回传，不伪装升档。
  if (!isRefresh && recordPlay) {
    const handoff = takePrefetchHandoff(musicInfo, requestedQuality)
    if (handoff && isPlayableCandidate(handoff.url)) {
      onQuality(handoff.deliveredQuality, { lowBitrate: handoff.lowBitrate, qualityConfidence: handoff.qualityConfidence })
      onSource(handoff.source ? { ...handoff.source, fragment: handoff.fragment, lowBitrate: handoff.lowBitrate, qualityConfidence: handoff.qualityConfidence } : null)
      onFragment(handoff.fragment)
      const platform = handoff.source?.platform ?? musicInfo.source
      if (recordPlay) {
        setPendingPlayback({
          traceId,
          musicId: String(musicInfo.id),
          platform,
          quality: handoff.deliveredQuality,
          sourceId: handoff.source?.id,
        })
        void recordPlayResult({
          traceId,
          platform,
          quality: handoff.deliveredQuality,
          ok: true,
          latencyMs: 0,
          sourceId: handoff.source?.id,
          fragment: handoff.fragment,
          recordPlay: true,
          recordChain: false,
          context: context ?? 'user',
        })
      }
      const handoffMeta: MusicDeliveryMeta = {
        url: handoff.url,
        requestedQuality,
        quality: handoff.deliveredQuality,
        fromCache: true,
        // R171：保留预取时真实寿命/验真/可缓存标记，供下一曲预取器按同口径滚动刷新或临期重取，不能伪装成长期有效缓存
        expiresAt: handoff.expiresAt,
        verified: handoff.verified,
        cacheable: handoff.cacheable,
        fragment: handoff.fragment,
        lowBitrate: handoff.lowBitrate,
        qualityConfidence: handoff.qualityConfidence,
        subSource: handoff.source?.id,
        subSourceName: handoff.source?.name,
        sourcePlatform: handoff.source?.platform,
      }
      onDeliveryMeta?.(handoffMeta)
      log.diagnose(`[播放诊断] 预取交接命中: 歌=${musicInfo.name} 实际档=${handoff.deliveredQuality} 片段=${handoff.fragment ? '是' : '否'} source=${handoff.source?.id ?? '无'} trace=${traceId}`)
      return handoff.url
    }
  }

  let cachedUrl = ''
  let cachedQuality = targetQuality
  let cachedSource: Awaited<ReturnType<typeof getStoreMusicSource>> = null
  if (!isRefresh) {
    // R178：请求档槽位现在可记录「实际交付档」（降档复用），读取时必须用条目里的真实档位，
    // 不能再把 320k 缓存的 URL 当 flac24bit 展示；找不到条目才回落到旧版无 quality 字段的请求档解析。
    const entry = await getStoreMusicUrlEntry(musicInfo, targetQuality)
    if (entry) {
      if (!isPlayableCandidate(entry.url)) {
        await deleteMusicUrl(musicInfo, targetQuality)
      } else {
        const deliveredQuality = entry.quality
        const source = (await getStoreMusicSource(musicInfo, deliveredQuality)) ?? (deliveredQuality === targetQuality ? null : await getStoreMusicSource(musicInfo, targetQuality))
        const sourceDisabled = source?.id && typeof isMusicSourceDisabled === 'function'
          ? await isMusicSourceDisabled(source.id)
          : false
        if (sourceDisabled) {
          await deleteMusicUrl(musicInfo, targetQuality)
        } else {
          cachedUrl = entry.url
          cachedQuality = deliveredQuality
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
    onDeliveryMeta?.({
      url: cachedUrl,
      requestedQuality,
      quality: cachedQuality,
      fromCache: true,
      expiresAt: 0,
      // 旧缓存缺少验证标记时按保守处理（unknown），预取器会按未验真节奏滚动刷新，不长期吃旧链
      verified: cachedQualityConfidence !== 'unknown',
      cacheable: true,
      fragment: cachedFragment,
      lowBitrate: cachedLowBitrate,
      qualityConfidence: cachedQualityConfidence,
      subSource: cachedSource?.id,
      subSourceName: cachedSource?.name,
      sourcePlatform: cachedSource?.platform,
    })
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
  const urlPromise = handleGetOnlineMusicUrl({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource, traceId, signal, ...(waitForExactMs && waitForExactMs > 0 ? { waitForExactMs } : {}) }).then(({ url, quality: targetQuality, musicInfo: targetMusicInfo, isFromCache, subSource, subSourceName, sourcePlatform, fragment, lowBitrate = false, qualityConfidence = 'exact', qualityCeilingApplied = false, attempts, expiresAt = 0, verified = true, cacheable = true }) => {
    if (requestSettled) {
      log.diagnose(`[播放诊断] 链接获取晚到成功已丢弃: 歌=${musicInfo.name} 耗时=${Date.now() - startTs}ms trace=${traceId}`)
      return url
    }
    markSettled()

    const source = (subSource || sourcePlatform || fragment === true)
      ? { id: subSource || '', name: subSourceName || subSource || '', platform: sourcePlatform || '', fragment, lowBitrate, qualityConfidence }
      : null
    const cacheMeta = { expiresAt, verified, cacheable }
    const deliveryMeta: MusicDeliveryMeta = {
      url,
      requestedQuality,
      quality: targetQuality,
      fromCache: isFromCache,
      expiresAt,
      verified,
      cacheable,
      fragment: fragment === true,
      lowBitrate,
      qualityConfidence,
      subSource,
      subSourceName,
      sourcePlatform,
    }
    if (!recordPlay && !forUpgrade) savePrefetchHandoff(musicInfo, deliveryMeta)
    onDeliveryMeta?.(deliveryMeta)
    // R178：请求档槽位与交付档槽位都写入，并在条目里记录 quality=真实交付档。
    // 这样「设置 flac24bit → 实交付 320k」下一首冷启动请求 flac24bit 能秒命中而不是重跑整条降档链，
    // 同时展示/统计按 320k（不冒充请求档）；切换音质走 isRefresh 仍会强制重取。
    if (targetMusicInfo.id != musicInfo.id && !isFromCache) {
      void saveMusicUrl(targetMusicInfo, targetQuality, url, { ...cacheMeta, quality: targetQuality })
      if (source) void saveMusicSource(targetMusicInfo, targetQuality, source)
    }
    const cacheSlots = requestedQuality === targetQuality ? [targetQuality] : [requestedQuality, targetQuality]
    for (const slot of cacheSlots) {
      void saveMusicUrl(musicInfo, slot, url, { ...cacheMeta, quality: targetQuality })
      if (source) void saveMusicSource(musicInfo, slot, source)
    }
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
    if (!forUpgrade) {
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
    }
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
    if (!forUpgrade) {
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
    }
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
