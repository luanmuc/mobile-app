import { getMusicUrl } from '@/core/music'
import { getNextPlayMusicInfo, resetRandomNextMusicInfo } from '@/core/player/player'
import { checkUrl } from '@/utils/request'
import { isCached } from '@/plugins/player/utils'
import { logger } from '@/utils/logger'

// 两段式预取（R170）：
// 1. 起播 1 秒后预热下一曲，覆盖“播放几秒就手动切歌”的场景；
// 2. 末尾 10 秒做一次保底检查：缺失/失败补取；预取结果已超过 100 秒则强制刷新
//    （未验真链接只有 2 分钟短 TTL，给切歌时刻留 20 秒安全余量）。
// 未验真/片段/过期的缓存规则完全由 data.ts 与源仓控制，这里不放大 TTL。
const PRELOAD_EARLY_SEC = 1
const PRELOAD_TAIL_SEC = 10
const PRELOAD_MIN_INTERVAL_SEC = 3
const PRELOAD_MAX_RETRIES = 2
const PRELOAD_REFRESH_AGE_MS = 100 * 1000

const preloadMusicInfo = {
  isLoading: false,
  lastAttemptProgress: -Infinity,
  info: null as LX.Player.PlayMusicInfo | null,
  loaded: false,
  loadedAt: 0,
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
  preloadMusicInfo.failedAttempts = 0
  preloadMusicInfo.tailAttempted = false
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
    const url = await getMusicUrl({ musicInfo: info.musicInfo, isRefresh: forceRefresh, recordPlay: false }).catch(() => '')
    if (seq !== preloadSeq) return
    if (!url) {
      preloadMusicInfo.loaded = false
      preloadMusicInfo.loadedAt = 0
      preloadMusicInfo.failedAttempts++
      return
    }
    preloadMusicInfo.loaded = true
    preloadMusicInfo.loadedAt = Date.now()
    preloadMusicInfo.failedAttempts = 0
    logger.info('Player', 'preload url: ' + String(url))
    const [cached, available] = await Promise.all([isCached(url), checkUrl(url).then(() => true).catch(() => false)])
    if (seq !== preloadSeq) return
    if (!cached && !available) {
      const refreshed = await getMusicUrl({ musicInfo: info.musicInfo, isRefresh: true, recordPlay: false }).catch(() => '')
      if (seq !== preloadSeq) return
      if (refreshed) {
        preloadMusicInfo.loadedAt = Date.now()
      } else {
        preloadMusicInfo.loaded = false
        preloadMusicInfo.loadedAt = 0
        preloadMusicInfo.failedAttempts++
      }
      logger.info('Player', 'preload url refresh: ' + String(refreshed))
    }
  } catch (err: unknown) {
    if (seq === preloadSeq) {
      preloadMusicInfo.loaded = false
      preloadMusicInfo.loadedAt = 0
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
    const isTail = duration > PRELOAD_TAIL_SEC && duration - currentTime < PRELOAD_TAIL_SEC
    if (isTail) {
      if (preloadMusicInfo.tailAttempted || preloadMusicInfo.isLoading) return
      const stale = preloadMusicInfo.loaded && preloadMusicInfo.loadedAt > 0 && Date.now() - preloadMusicInfo.loadedAt >= PRELOAD_REFRESH_AGE_MS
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
    if (preloadMusicInfo.loaded || preloadMusicInfo.isLoading) return
    if (preloadMusicInfo.failedAttempts > PRELOAD_MAX_RETRIES) return
    if (!canStartPreload(currentTime)) return
    void preloadNextMusicUrl(currentTime, false)
  }

  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.state_event.on('configUpdated', handleConfigUpdated)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)
}
