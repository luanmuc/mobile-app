import { getMusicUrl } from '@/core/music'
import { getNextPlayMusicInfo, resetRandomNextMusicInfo } from '@/core/player/player'
import { checkUrl } from '@/utils/request'
import { isCached } from '@/plugins/player/utils'
import { logger } from '@/utils/logger'

// 两段式预取（R170）→ 即时预热 + 保鲜 + 内存交接（R171）：
// 1. 真正进入 playerPlaying 就立刻预热下一曲（不再等到播放 1 秒后，给源仓取链多留 1 秒余量）；
// 2. 进度 tick 兜底补触发；同曲没拿到队列/失败时按 3 秒间隔重试，最多 2 次；
// 3. 预取结果按 expiresAt / 未验真 2 分钟短 TTL / 片段 60 秒上限提前刷新（未验真约 90 秒滚动刷新），
//    避免“歌放久了，下一曲链接还没切就过期”；末尾 10 秒再做一次保底检查；
// 4. 预取得到的链接由 online.ts 写入内存交接区（单次消费、同样按 TTL 过期），切歌时直接命中，
//    包括 cacheable=false 的试听片段；磁盘缓存规则不变（不长期缓存未验真/片段）。
const PRELOAD_EARLY_SEC = 1
const PRELOAD_TAIL_SEC = 10
const PRELOAD_MIN_INTERVAL_SEC = 3
const PRELOAD_MAX_RETRIES = 2
const PRELOAD_REFRESH_AGE_MS = 100 * 1000
const PRELOAD_REFRESH_UNVERIFIED_AGE_MS = 90 * 1000
const PRELOAD_REFRESH_NONCACHEABLE_AGE_MS = 45 * 1000
const PRELOAD_EXPIRY_MARGIN_MS = 30 * 1000
const PRELOAD_MIN_REFRESH_LIFE_MS = 10 * 1000
const PRELOAD_TAIL_EXPIRY_MARGIN_MS = 20 * 1000

interface PreloadDeliveryMeta {
  expiresAt?: number
  verified?: boolean
  cacheable?: boolean
}

const preloadMusicInfo = {
  isLoading: false,
  lastAttemptProgress: -Infinity,
  info: null as LX.Player.PlayMusicInfo | null,
  loaded: false,
  loadedAt: 0,
  loadedExpiresAt: 0,
  loadedVerified: true,
  loadedCacheable: true,
  failedAttempts: 0,
  tailAttempted: false,
}
let preloadSeq = 0
const resetPreloadInfo = () => {
  preloadSeq++
  preloadMusicInfo.isLoading = false
  preloadMusicInfo.lastAttemptProgress = -Infinity
  preloadMusicInfo.info = null
  preloadMusicInfo.loaded = false
  preloadMusicInfo.loadedAt = 0
  preloadMusicInfo.loadedExpiresAt = 0
  preloadMusicInfo.loadedVerified = true
  preloadMusicInfo.loadedCacheable = true
  preloadMusicInfo.failedAttempts = 0
  preloadMusicInfo.tailAttempted = false
}
const clearLoadedState = () => {
  preloadMusicInfo.loaded = false
  preloadMusicInfo.loadedAt = 0
  preloadMusicInfo.loadedExpiresAt = 0
  preloadMusicInfo.loadedVerified = true
  preloadMusicInfo.loadedCacheable = true
}
const applyDeliveryMeta = (meta: PreloadDeliveryMeta | null | undefined) => {
  preloadMusicInfo.loadedExpiresAt = Number(meta?.expiresAt) || 0
  preloadMusicInfo.loadedVerified = meta?.verified !== false
  preloadMusicInfo.loadedCacheable = meta?.cacheable !== false
}
const getRefreshAt = () => {
  if (!preloadMusicInfo.loaded || !preloadMusicInfo.loadedAt) return 0
  let refreshAt = Infinity
  if (preloadMusicInfo.loadedExpiresAt > 0) {
    const lifeMs = preloadMusicInfo.loadedExpiresAt - preloadMusicInfo.loadedAt
    // 按实际寿命取安全余量（长寿命最多提前 30 秒，短寿命最多 1/4），并限制保底刷新频率不低于 10 秒一次
    const margin = lifeMs > 0
      ? Math.min(PRELOAD_EXPIRY_MARGIN_MS, Math.max(5_000, Math.floor(lifeMs / 4)))
      : PRELOAD_EXPIRY_MARGIN_MS
    refreshAt = Math.min(refreshAt, Math.max(preloadMusicInfo.loadedAt + PRELOAD_MIN_REFRESH_LIFE_MS, preloadMusicInfo.loadedExpiresAt - margin))
  }
  if (!preloadMusicInfo.loadedVerified) {
    refreshAt = Math.min(refreshAt, preloadMusicInfo.loadedAt + PRELOAD_REFRESH_UNVERIFIED_AGE_MS)
  }
  if (!preloadMusicInfo.loadedCacheable) {
    refreshAt = Math.min(refreshAt, preloadMusicInfo.loadedAt + PRELOAD_REFRESH_NONCACHEABLE_AGE_MS)
  }
  return refreshAt
}
const canStartPreload = (curTime: number) => {
  return !preloadMusicInfo.isLoading && curTime - preloadMusicInfo.lastAttemptProgress >= PRELOAD_MIN_INTERVAL_SEC
}
const preloadNextMusicUrl = async(curTime: number, forceRefresh: boolean) => {
  if (!canStartPreload(curTime)) return
  const seq = preloadSeq
  preloadMusicInfo.isLoading = true
  preloadMusicInfo.lastAttemptProgress = curTime
  logger.info('Player', `preload next music url (${forceRefresh ? 'refresh' : 'warmup'})`)
  try {
    const info = preloadMusicInfo.info ?? await getNextPlayMusicInfo()
    if (seq !== preloadSeq) return
    if (!info) return
    preloadMusicInfo.info = info
    let deliveryMeta: PreloadDeliveryMeta | null = null
    const url = await getMusicUrl({
      musicInfo: info.musicInfo,
      isRefresh: forceRefresh,
      recordPlay: false,
      onDeliveryMeta(meta) {
        deliveryMeta = meta
      },
    }).catch(() => '')
    if (seq !== preloadSeq) return
    if (!url) {
      clearLoadedState()
      preloadMusicInfo.failedAttempts++
      return
    }
    preloadMusicInfo.loaded = true
    preloadMusicInfo.loadedAt = Date.now()
    preloadMusicInfo.failedAttempts = 0
    applyDeliveryMeta(deliveryMeta)
    logger.info('Player', 'preload url: ' + String(url))
    const [cached, available] = await Promise.all([isCached(url), checkUrl(url).then(() => true).catch(() => false)])
    if (seq !== preloadSeq) return
    if (!cached && !available) {
      let refreshedMeta: PreloadDeliveryMeta | null = null
      const refreshed = await getMusicUrl({
        musicInfo: info.musicInfo,
        isRefresh: true,
        recordPlay: false,
        onDeliveryMeta(meta) {
          refreshedMeta = meta
        },
      }).catch(() => '')
      if (seq !== preloadSeq) return
      if (refreshed) {
        preloadMusicInfo.loaded = true
        preloadMusicInfo.loadedAt = Date.now()
        applyDeliveryMeta(refreshedMeta)
      } else {
        clearLoadedState()
        preloadMusicInfo.failedAttempts++
      }
      logger.info('Player', 'preload url refresh: ' + String(refreshed))
    }
  } catch (err: unknown) {
    if (seq === preloadSeq) {
      clearLoadedState()
      preloadMusicInfo.failedAttempts++
    }
    logger.warn('Player', 'preload next music failed: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    if (seq === preloadSeq) preloadMusicInfo.isLoading = false
  }
}

export default () => {
  const handleSetPlayInfo = () => {
    resetPreloadInfo()
  }

  // 真正起播即预热：比等进度 1 秒更早拿到下一曲，用户播 2~3 秒就切也有余量
  const handlePlayerPlaying = () => {
    if (preloadMusicInfo.loaded || preloadMusicInfo.isLoading) return
    if (preloadMusicInfo.failedAttempts > PRELOAD_MAX_RETRIES) return
    void preloadNextMusicUrl(0, false)
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (!keys.includes('player.togglePlayMethod')) return
    if (!preloadMusicInfo.info || preloadMusicInfo.info.isTempPlay) return
    resetRandomNextMusicInfo()
    resetPreloadInfo()
  }

  const handlePlayProgressChanged: typeof global.state_event.playProgressChanged = (progress) => {
    const duration = progress.maxPlayTime
    const currentTime = progress.nowPlayTime
    if (!duration || !Number.isFinite(currentTime) || currentTime < PRELOAD_EARLY_SEC) return
    const now = Date.now()
    const isTail = duration > PRELOAD_TAIL_SEC && duration - currentTime < PRELOAD_TAIL_SEC
    if (isTail) {
      if (preloadMusicInfo.tailAttempted || preloadMusicInfo.isLoading) return
      const refreshAt = getRefreshAt()
      const expiresSoon = preloadMusicInfo.loadedExpiresAt > 0 && preloadMusicInfo.loadedExpiresAt - now <= PRELOAD_TAIL_EXPIRY_MARGIN_MS
      const stale = preloadMusicInfo.loaded && preloadMusicInfo.loadedAt > 0 && (
        now - preloadMusicInfo.loadedAt >= PRELOAD_REFRESH_AGE_MS ||
        (refreshAt > 0 && now >= refreshAt) ||
        expiresSoon
      )
      const needRefresh = !preloadMusicInfo.loaded || stale
      if (!needRefresh) {
        preloadMusicInfo.tailAttempted = true
        return
      }
      if (!canStartPreload(currentTime)) return
      preloadMusicInfo.tailAttempted = true
      void preloadNextMusicUrl(currentTime, true)
      return
    }
    if (preloadMusicInfo.loaded) {
      // 滚动保鲜：未验真短 TTL 将到期、URL 自带 expiresAt 临近或片段内存交接临近上限时后台刷新一次
      const refreshAt = getRefreshAt()
      if (refreshAt > 0 && Number.isFinite(refreshAt) && now >= refreshAt &&
        preloadMusicInfo.failedAttempts <= PRELOAD_MAX_RETRIES && canStartPreload(currentTime)) {
        void preloadNextMusicUrl(currentTime, true)
      }
      return
    }
    if (preloadMusicInfo.isLoading) return
    if (preloadMusicInfo.failedAttempts > PRELOAD_MAX_RETRIES) return
    if (!canStartPreload(currentTime)) return
    void preloadNextMusicUrl(currentTime, false)
  }

  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.app_event.on('playerPlaying', handlePlayerPlaying)
  global.state_event.on('configUpdated', handleConfigUpdated)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)
}
