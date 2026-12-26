import { clearPlaybackTimers, playNext, setMusicUrl } from '@/core/player/player'
import { setStatusText } from '@/core/player/playStatus'
import { getPosition, isEmpty, setStop } from '@/plugins/player'
import { isActive } from '@/utils/tools'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import { setNowPlayTime } from '@/core/player/progress'
import { consumePendingPlayback, recordPlaybackStart } from '@/core/healthLog'
import { logger } from '@/utils/logger'


export default () => {
  let retryNum = 0
  let prevTimeoutId: string | null = null
  let eventSession = 0
  let errorRetryPending = false

  let loadingTimeout: number | null = null
  let delayNextTimeout: number | null = null
  const startLoadingTimeout = () => {
    // console.log('start load timeout')
    clearLoadingTimeout()
    loadingTimeout = BackgroundTimer.setTimeout(() => {
      loadingTimeout = null
      if (global.lx.isPlayedStop) return
      // 如果加载超时，则尝试刷新URL
      if (prevTimeoutId == playerState.musicInfo.id) {
        prevTimeoutId = null
        void playNext(true)
      } else {
        prevTimeoutId = playerState.musicInfo.id
        if (playerState.playMusicInfo.musicInfo) setMusicUrl(playerState.playMusicInfo.musicInfo, true)
      }
    }, 25000)
  }
  const clearLoadingTimeout = () => {
    if (!loadingTimeout) return
    // console.log('clear load timeout')
    BackgroundTimer.clearTimeout(loadingTimeout)
    loadingTimeout = null
  }

  const clearDelayNextTimeout = () => {
    // console.log(this.delayNextTimeout)
    if (!delayNextTimeout) return
    BackgroundTimer.clearTimeout(delayNextTimeout)
    delayNextTimeout = null
  }
  const addDelayNextTimeout = () => {
    clearDelayNextTimeout()
    delayNextTimeout = BackgroundTimer.setTimeout(() => {
      if (global.lx.isPlayedStop) {
        setStatusText('')
        return
      }
      void playNext(true)
    }, 5000)
  }

  const handleLoadstart = () => {
    logger.info('Player', 'handleLoadstart isPlay=' + String(playerState.isPlay))
    // 首曲开始取链时 isPlay 仍为 false，不能再用它当门槛，否则 25s 缓冲看门狗永远不会启动；
    // 只跳过空队列占位曲 / 已停止状态。
    if (global.lx.isPlayedStop || !playerState.musicInfo.id || isEmpty()) return
    startLoadingTimeout()
    setStatusText(global.i18n.t('player__loading'))
  }

  // const handleLoadeddata = () => {
  //   setStatusText(global.i18n.t('player__loading'))
  // }

  // const handleCanplay = () => {
  //   setStatusText('')
  // }

  const handlePlaying = () => {
    setStatusText('')
    clearLoadingTimeout()
    clearDelayNextTimeout()
    clearPlaybackTimers()
    // 取链成功不等于用户听到：只有播放器真正进入 playing，才补一条 playback_start。
    // 必须带当前播放歌曲 ID，避免快速切歌时消费上一首遗留的 pending。
    void recordPlaybackStart(consumePendingPlayback(String(playerState.musicInfo.id ?? '')))
  }

  const handleEmpied = () => {
    clearDelayNextTimeout()
    clearLoadingTimeout()
    clearPlaybackTimers()
  }

  const handleWating = () => {
    setStatusText(global.i18n.t('player__buffering'))
  }

  const handleError = () => {
    if (!playerState.musicInfo.id) return
    clearLoadingTimeout()
    if (global.lx.isPlayedStop) return
    if (playerState.playMusicInfo.musicInfo && retryNum < 2 && !errorRetryPending) { // 若音频URL无效则尝试刷新2次URL
      const musicInfo = playerState.playMusicInfo.musicInfo
      const session = eventSession
      errorRetryPending = true
      retryNum++
      void getPosition().then((position) => {
        if (position) setNowPlayTime(position)
      }).catch((err: unknown) => {
        logger.warn('Player', 'error refresh getPosition failed: ' + (err instanceof Error ? err.message : String(err)))
      }).finally(() => {
        if (session !== eventSession) return
        errorRetryPending = false
        if (playerState.playMusicInfo.musicInfo !== musicInfo) return
        setMusicUrl(playerState.playMusicInfo.musicInfo, true)
        setStatusText(global.i18n.t('player__refresh_url'))
      })
      return
    }
    if (!isEmpty()) void setStop()

    if (isActive()) {
      setStatusText(global.i18n.t('player__error'))
      // 必须走可取消的定时器：切歌/恢复播放/暂停时由 handleSetPlayInfo / handlePlaying / handleEmpied 清掉。
      addDelayNextTimeout()
    } else {
      logger.warn('Player', 'error skip to next')
      void playNext(true)
    }
  }

  const handleSetPlayInfo = () => {
    eventSession++
    errorRetryPending = false
    retryNum = 0
    prevTimeoutId = null
    clearDelayNextTimeout()
    clearLoadingTimeout()
    clearPlaybackTimers()
  }

  // const handlePlayedStop = () => {
  //   clearDelayNextTimeout()
  //   clearLoadingTimeout()
  // }


  global.app_event.on('playerLoadstart', handleLoadstart)
  // global.app_event.on('playerLoadeddata', handleLoadeddata)
  // global.app_event.on('playerCanplay', handleCanplay)
  global.app_event.on('playerPlaying', handlePlaying)
  global.app_event.on('playerWaiting', handleWating)
  global.app_event.on('playerEmptied', handleEmpied)
  global.app_event.on('playerError', handleError)
  global.app_event.on('musicToggled', handleSetPlayInfo)
}
