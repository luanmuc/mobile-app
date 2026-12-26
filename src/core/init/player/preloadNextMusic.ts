import { getMusicUrl } from '@/core/music'
import { getNextPlayMusicInfo, resetRandomNextMusicInfo } from '@/core/player/player'
import { checkUrl } from '@/utils/request'
import playerState from '@/store/player/state'
import { isCached } from '@/plugins/player/utils'
import { logger } from '@/utils/logger'


const preloadMusicInfo = {
  isLoading: false,
  preProgress: 0,
  info: null as LX.Player.PlayMusicInfo | null,
}
let preloadSeq = 0
const resetPreloadInfo = () => {
  preloadSeq++
  preloadMusicInfo.preProgress = 0
  preloadMusicInfo.info = null
  preloadMusicInfo.isLoading = false
}
const preloadNextMusicUrl = async(curTime: number) => {
  if (preloadMusicInfo.isLoading || curTime - preloadMusicInfo.preProgress < 3) return
  const seq = preloadSeq
  preloadMusicInfo.isLoading = true
  logger.info('Player', 'preload next music url')
  try {
    const info = await getNextPlayMusicInfo()
    if (seq !== preloadSeq) return
    if (info) {
      preloadMusicInfo.info = info
      const url = await getMusicUrl({ musicInfo: info.musicInfo, recordPlay: false }).catch(() => '')
      if (seq !== preloadSeq) return
      if (url) {
        logger.info('Player', 'preload url: ' + String(url))
        const [cached, available] = await Promise.all([isCached(url), checkUrl(url).then(() => true).catch(() => false)])
        if (seq !== preloadSeq) return
        if (!cached && !available) {
          const url = await getMusicUrl({ musicInfo: info.musicInfo, isRefresh: true, recordPlay: false }).catch(() => '')
          logger.info('Player', 'preload url refresh: ' + String(url))
        }
      }
    }
  } catch (err: unknown) {
    logger.warn('Player', 'preload next music failed: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    if (seq === preloadSeq) preloadMusicInfo.isLoading = false
  }
}

export default () => {
  const setProgress = (time: number) => {
    if (!playerState.musicInfo.id) return
    preloadMusicInfo.preProgress = time
  }

  const handleSetPlayInfo = () => {
    resetPreloadInfo()
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (!keys.includes('player.togglePlayMethod')) return
    if (!preloadMusicInfo.info || preloadMusicInfo.info.isTempPlay) return
    resetRandomNextMusicInfo()
    resetPreloadInfo()
    preloadMusicInfo.preProgress = playerState.progress.nowPlayTime
  }

  const handlePlayProgressChanged: typeof global.state_event.playProgressChanged = (progress) => {
    const duration = progress.maxPlayTime
    if (duration > 10 && duration - progress.nowPlayTime < 10 && !preloadMusicInfo.info) {
      void preloadNextMusicUrl(progress.nowPlayTime)
    }
  }

  global.app_event.on('setProgress', setProgress)
  global.app_event.on('musicToggled', handleSetPlayInfo)
  global.state_event.on('configUpdated', handleConfigUpdated)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)
}
