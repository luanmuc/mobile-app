import { addPlayedList, clearPlayedList } from '@/core/player/playedList'
import { pause, playNext } from '@/core/player/player'
import { setStatusText, setIsPlay } from '@/core/player/playStatus'
// import { resetPlayerMusicInfo } from '@/core/player/playInfo'
import { isInitialized, setStop, updateFocusOptions } from '@/plugins/player'
import { delayUpdateMusicInfo } from '@/plugins/player/playList'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { syncNotificationRepeatMode } from '@/core/player/repeatMode'


export default async(setting: LX.AppSetting) => {
  // 启动时把播放模式同步给通知栏按钮
  // 注意：播放器尚未初始化时原生 manager.getPlayback() 为 null，直接调会崩主线程（b68 打不开的根因），
  // 所以这里只在已初始化时同步；首次初始化由 handlePlay 里的 playerInitial 之后补一次
  if (isInitialized()) syncNotificationRepeatMode()

  const setPlayStatus = () => {
    setIsPlay(true)
  }
  const setPauseStatus = () => {
    setIsPlay(false)
    if (global.lx.isPlayedStop) void pause()
  }

  const handleEnded = () => {
    // setTimeout(() => {
    if (global.lx.isPlayedStop) {
      setStatusText(global.i18n.t('player__end'))
      return
    }
    // resetPlayerMusicInfo()
    // global.app_event.stop()
    global.app_event.setProgress(0)
    setStatusText(global.i18n.t('player__end'))
    void playNext(true)
    // })
  }

  const setStopStatus = () => {
    setIsPlay(false)
    setStatusText('')
    void setStop()
  }

  const updatePic = () => {
    if (!settingState.setting['player.isShowNotificationImage']) return
    if (playerState.playMusicInfo.musicInfo && playerState.musicInfo.pic) {
      delayUpdateMusicInfo(playerState.musicInfo)
    }
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys, settings) => {
    if (keys.includes('player.togglePlayMethod')) {
      const newValue = settings['player.togglePlayMethod']
      if (playerState.playedList.length) clearPlayedList()
      const playMusicInfo = playerState.playMusicInfo
      if (newValue == 'random' && playMusicInfo.musicInfo && !playMusicInfo.isTempPlay) addPlayedList({ ...(playMusicInfo as LX.Player.PlayMusicInfo) })
      // 模式变了就同步通知栏图标：播放页（横屏/竖屏）、设置页、通知栏点击，最终都走 updateSetting 这条路径
      syncNotificationRepeatMode(newValue)
    }
    if (
      keys.includes('player.isHandleAudioFocus') ||
      keys.includes('player.autoResumeAfterInterrupt') ||
      keys.includes('player.duckOnTransientDuck')
    ) {
      // 焦点三开关改为运行时下发（P2-8）：播放器已初始化时立即生效；未初始化时保持设置值，下次初始化读取
      const handleAudioFocus = settings['player.isHandleAudioFocus'] ?? settingState.setting['player.isHandleAudioFocus']
      const autoResumeAfterInterrupt = settings['player.autoResumeAfterInterrupt'] ?? settingState.setting['player.autoResumeAfterInterrupt']
      const duckOnTransientDuck = settings['player.duckOnTransientDuck'] ?? settingState.setting['player.duckOnTransientDuck']
      void updateFocusOptions({
        handleAudioFocus,
        autoResumeAfterInterrupt,
        duckOnTransientDuck,
      })
    }
  }


  global.app_event.on('play', setPlayStatus)
  global.app_event.on('pause', setPauseStatus)
  global.app_event.on('error', setPauseStatus)
  global.app_event.on('stop', setStopStatus)
  global.app_event.on('playerEnded', handleEnded)
  global.app_event.on('picUpdated', updatePic)
  global.state_event.on('configUpdated', handleConfigUpdated)
}
