import TrackPlayer, { Capability, Event, RepeatMode, State } from 'react-native-track-player'
import { normalizePitch } from '@/core/player/pitch'
import { cancelVolumeFade } from '@/core/player/volumeFade'
import BackgroundTimer from 'react-native-background-timer'
import { playMusic as handlePlayMusic } from './playList'
import { existsFile, moveFile, privateStorageDirectoryPath, temporaryDirectoryPath } from '@/utils/fs'
import { toast } from '@/utils/tools'
import { notificationBlankIcon } from '@/config'
// import { PlayerMusicInfo } from '@/store/modules/player/playInfo'


export { useBufferProgress } from './hook'

const emptyIdRxp = /\/\/default$/
const tempIdRxp = /\/\/default$|\/\/default\/\/restorePlay$/
export const isEmpty = (trackId = global.lx.playerTrackId) => {
  // console.log(trackId)
  return !trackId || emptyIdRxp.test(trackId)
}
export const isTempId = (trackId = global.lx.playerTrackId) => !trackId || tempIdRxp.test(trackId)

// export const replacePlayTrack = async(newTrack, oldTrack) => {
//   console.log('replaceTrack')
//   await TrackPlayer.add(newTrack)
//   await TrackPlayer.skip(newTrack.id)
//   await TrackPlayer.remove(oldTrack.id)
// }

// let timeout
// let isFirstPlay = true
// const updateInfo = async track => {
//   if (isFirstPlay) {
//     // timeout = setTimeout(() => {
//     await delayUpdateMusicInfo(track)
//     isFirstPlay = false
//     // }, 500)
//   }
// }


// 解决快速切歌导致的通知栏歌曲信息与当前播放歌曲对不上的问题
// const debouncePlayMusicTools = {
//   prevPlayMusicPromise: Promise.resolve(),
//   trackInfo: {},
//   isDelayUpdate: false,
//   isDebounced: false,
//   delay: 1000,
//   delayTimer: null,
//   debounce(fn, delay = 100) {
//     let timer = null
//     let _tracks = null
//     let _time = null
//     return (tracks, time) => {
//       if (!this.isDebounced && _tracks != null) this.isDebounced = true
//       _tracks = tracks
//       _time = time
//       if (timer) {
//         BackgroundTimer.clearTimeout(timer)
//         timer = null
//       }
//       if (this.isDelayUpdate) {
//         if (this.updateDelayTimer) {
//           BackgroundTimer.clearTimeout(this.updateDelayTimer)
//           this.updateDelayTimer = null
//         }
//         timer = BackgroundTimer.setTimeout(() => {
//           timer = null
//           let tracks = _tracks
//           let time = _time
//           _tracks = null
//           _time = null
//           this.isDelayUpdate = false
//           fn(tracks, time)
//         }, delay)
//       } else {
//         this.isDelayUpdate = true
//         fn(tracks, time)
//         this.updateDelayTimer = BackgroundTimer.setTimeout(() => {
//           this.updateDelayTimer = null
//           this.isDelayUpdate = false
//         }, this.delay)
//       }
//     }
//   },
//   delayUpdateMusicInfo() {
//     if (this.delayTimer) BackgroundTimer.clearTimeout(this.delayTimer)
//     this.delayTimer = BackgroundTimer.setTimeout(() => {
//       this.delayTimer = null
//       if (this.trackInfo.tracks && this.trackInfo.tracks.length) delayUpdateMusicInfo(this.trackInfo.tracks[0])
//     }, this.delay)
//   },
//   init() {
//     return this.debounce((tracks, time) => {
//       tracks = [...tracks]
//       this.trackInfo.tracks = tracks
//       this.trackInfo.time = time
//       return this.prevPlayMusicPromise.then(() => {
//         // console.log('run')
//         if (this.trackInfo.tracks === tracks) {
//           this.prevPlayMusicPromise = handlePlayMusic(tracks, time).then(() => {
//             if (this.isDebounced) {
//               this.delayUpdateMusicInfo()
//               this.isDebounced = false
//             }
//           })
//         }
//       })
//     }, 200)
//   },
// }

const playMusic = ((fn: (musicInfo: LX.Player.PlayMusic, url: string, time: number, autoPlay: boolean) => void, delay = 800) => {
  let delayTimer: number | null = null
  let isDelayRun = false
  let timer: number | null = null
  let _musicInfo: LX.Player.PlayMusic | null = null
  let _url = ''
  let _time = 0
  let _autoPlay = true
  return (musicInfo: LX.Player.PlayMusic, url: string, time: number, autoPlay = true) => {
    _musicInfo = musicInfo
    _url = url
    _time = time
    _autoPlay = autoPlay
    if (timer) {
      BackgroundTimer.clearTimeout(timer)
      timer = null
    }
    if (isDelayRun) {
      if (delayTimer) {
        BackgroundTimer.clearTimeout(delayTimer)
        delayTimer = null
      }
      timer = BackgroundTimer.setTimeout(() => {
        timer = null
        let musicInfo = _musicInfo
        let url = _url
        let time = _time
        let autoPlay = _autoPlay
        _musicInfo = null
        _url = ''
        _time = 0
        _autoPlay = true
        isDelayRun = false
        fn(musicInfo!, url, time, autoPlay)
      }, delay)
    } else {
      isDelayRun = true
      fn(musicInfo, url, time, autoPlay)
      delayTimer = BackgroundTimer.setTimeout(() => {
        delayTimer = null
        isDelayRun = false
      }, 500)
    }
  }
})((musicInfo, url, time, autoPlay) => {
  handlePlayMusic(musicInfo, url, time, autoPlay)
})

export const setResource = (musicInfo: LX.Player.PlayMusic, url: string, duration?: number, autoPlay = true) => {
  playMusic(musicInfo, url, duration ?? 0, autoPlay)
}

// 播放器未初始化时（进程冷启动、setupPlayer 尚未完成、或 destroy 之后），
// 原生 binder.getPlayback() 为 null，任何播放控制调用都会在主线程抛 NullPointerException 直接崩掉。
// 这里统一在 JS 侧拦住，等初始化完成后再放行（初始化内部会自己调用 setVolume/setPlaybackRate）。
const isReady = () => global.lx.playerStatus.isInitialized

export const setPlay = async() => { if (!isReady()) return; await TrackPlayer.play() }
export const getPosition = async() => isReady() ? TrackPlayer.getPosition() : 0
export const getDuration = async() => isReady() ? TrackPlayer.getDuration() : 0
export const setStop = async() => {
  if (!isReady()) return
  await TrackPlayer.stop()
  if (!isEmpty()) await TrackPlayer.skipToNext()
}
export const setLoop = async(loop: boolean) => {
  if (!isReady()) return
  await TrackPlayer.setRepeatMode(loop ? RepeatMode.Off : RepeatMode.Track)
}

export const setPause = async() => { if (!isReady()) return; await TrackPlayer.pause() }
// export const skipToNext = () => TrackPlayer.skipToNext()
export const setCurrentTime = async(time: number) => { if (!isReady()) return; await TrackPlayer.seekTo(time) }
export const setVolume = async(num: number) => {
  if (!isReady()) return
  // 程序音量：用于初始化恢复设定值、睡眠淡出收尾等（不触发焦点策略的 USER_VOLUME）
  await TrackPlayer.setVolume(num)
}
export const setUserVolume = async(num: number) => {
  if (!isReady()) return
  // 用户手动改音量优先：先作废任何进行中的渐变，否则渐变会在下一帧把用户的值覆盖回去
  cancelVolumeFade()
  const player = TrackPlayer as unknown as { setUserVolume?: (volume: number) => Promise<void> }
  if (typeof player.setUserVolume == 'function') await player.setUserVolume(num)
  else await TrackPlayer.setVolume(num) // 兼容旧 RNTP lock：至少不崩
}
export interface PlayerFocusOptions {
  handleAudioFocus?: boolean
  autoResumeAfterInterrupt?: boolean
  duckOnTransientDuck?: boolean
}
export const updateFocusOptions = async(options: PlayerFocusOptions) => {
  if (!isReady()) return
  // 走独立桥，避免为了改焦点开关而调用 TrackPlayer.updateOptions 把通知栏按钮重置为空
  const player = TrackPlayer as unknown as { updateFocusOptions?: (options: PlayerFocusOptions) => Promise<void> }
  if (typeof player.updateFocusOptions != 'function') return
  await player.updateFocusOptions(options)
}
export const setPlaybackRate = async(num: number) => { if (!isReady()) return; await TrackPlayer.setRate(num) }
/**
 * 音高：与 setPlaybackRate 是 ExoPlayer PlaybackParameters 的两个独立维度。
 * 内核侧 setPitch 会沿用当前 speed，setRate 会沿用当前 pitch，互不覆盖。
 */
export const getAudioSessionId = async(): Promise<number> => {
  if (!isReady()) return 0
  // 与 setPitch 同理：旧 sha 没有这个桥方法，守卫后返回 0（均衡器会静默跳过）
  const player = TrackPlayer as unknown as { getAudioSessionId?: () => Promise<number> }
  if (typeof player.getAudioSessionId != 'function') return 0
  return player.getAudioSessionId()
}
export const setPlaybackPitch = async(num: number) => {
  if (!isReady()) return
  // setPitch 是 rntp fork 新增的桥方法（上游 npm 包 2.1.2 没有）。
  // 这里做存在性守卫：旧包直接跳过（音高面板变成无效控件但不崩），装上新 fork 后自动生效。
  const player = TrackPlayer as unknown as { setPitch?: (pitch: number) => Promise<void> }
  if (typeof player.setPitch != 'function') return
  await player.setPitch(normalizePitch(num))
}
export interface NowPlayingTitles {
  title?: string
  artist?: string
  album?: string
  lyric?: string
}
export const updateNowPlayingTitles = async(titles: NowPlayingTitles) => {
  // console.log('set playing titles', titles)
  if (!isReady()) return
  return TrackPlayer.updateNowPlayingTitles(titles)
}

export const resetPlay = async() => Promise.all([setPause(), setCurrentTime(0)])

export const isCached = async(url: string) => isReady() ? TrackPlayer.isCached(url) : false
export const getCacheSize = async() => isReady() ? TrackPlayer.getCacheSize() : 0
export const clearCache = async() => { if (!isReady()) return; return TrackPlayer.clearCache() }
export const migratePlayerCache = async() => {
  const newCachePath = privateStorageDirectoryPath + '/TrackPlayer'
  if (await existsFile(newCachePath)) return
  const oldCachePath = temporaryDirectoryPath + '/TrackPlayer'
  if (!await existsFile(oldCachePath)) return
  let timeout: number | null = BackgroundTimer.setTimeout(() => {
    timeout = null
    toast(global.i18n.t('player_cache_migrating'), 'long')
  }, 2_000)
  await moveFile(oldCachePath, newCachePath).finally(() => {
    if (timeout) BackgroundTimer.clearTimeout(timeout)
  })
}

export const destroy = async() => {
  if (global.lx.playerStatus.isIniting || !global.lx.playerStatus.isInitialized) return
  await TrackPlayer.destroy()
  global.lx.playerStatus.isInitialized = false
}

type PlayStatus = 'None' | 'Ready' | 'Playing' | 'Paused' | 'Stopped' | 'Buffering' | 'Connecting'

export const onStateChange = async(listener: (state: PlayStatus) => void) => {
  const sub = TrackPlayer.addEventListener(Event.PlaybackState, state => {
    let _state: PlayStatus
    switch (state) {
      case State.Ready:
        _state = 'Ready'
        break
      case State.Playing:
        _state = 'Playing'
        break
      case State.Paused:
        _state = 'Paused'
        break
      case State.Stopped:
        _state = 'Stopped'
        break
      case State.Buffering:
        _state = 'Buffering'
        break
      case State.Connecting:
        _state = 'Connecting'
        break
      case State.None:
      default:
        _state = 'None'
        break
    }
    listener(_state)
  })

  return () => {
    sub.remove()
  }
}

/**
 * Subscription player state chuange event
 * @param options state change event
 * @returns remove event function
 */
// export const playState = callback => TrackPlayer.addEventListener('playback-state', callback)

export const updateOptions = async(options = {
  // Whether the player should stop running when the app is closed on Android
  // stopWithApp: true,

  // An array of media controls capabilities
  // Can contain CAPABILITY_PLAY, CAPABILITY_PAUSE, CAPABILITY_STOP, CAPABILITY_SEEK_TO,
  // CAPABILITY_SKIP_TO_NEXT, CAPABILITY_SKIP_TO_PREVIOUS, CAPABILITY_SET_RATING
  capabilities: [
    Capability.Play,
    Capability.Pause,
    Capability.Stop,
    Capability.SeekTo,
    Capability.SkipToNext,
    Capability.SkipToPrevious,
  ],

  notificationCapabilities: [
    Capability.Play,
    Capability.Pause,
    Capability.Stop,
    Capability.SkipToNext,
    Capability.SkipToPrevious,
  ],

  // // An array of capabilities that will show up when the notification is in the compact form on Android
  compactCapabilities: [
    Capability.Play,
    Capability.Pause,
    Capability.Stop,
    Capability.SkipToNext,
  ],

  // Icons for the notification on Android (if you don't like the default ones)
  // playIcon: require('./play-icon.png'),
  // pauseIcon: require('./pause-icon.png'),
  // stopIcon: require('./stop-icon.png'),
  // previousIcon: require('./previous-icon.png'),
  // nextIcon: require('./next-icon.png'),
  // HyperOS 会把通知 smallIcon 作为品牌角标叠在专辑封面右下角；
  // 用全透明图标让封面只显示专辑图（状态栏通知图标也会不可见，Android 仍满足 smallIcon 必填）
  icon: notificationBlankIcon,
}) => {
  return TrackPlayer.updateOptions(options)
}

// export const setMaxCache = async size => {
//   // const currentTrack = await TrackPlayer.getCurrentTrack()
//   // if (!currentTrack) return
//   // console.log(currentTrack)
//   // const currentTime = await TrackPlayer.getPosition()
//   // const state = await TrackPlayer.getState()
//   // await stop()
//   // await TrackPlayer.destroy()
//   // await TrackPlayer.setupPlayer({ maxCacheSize: size * 1024, maxBuffer: 1000, waitForBuffer: true })
//   // await updateOptions()
//   // await TrackPlayer.seekTo(currentTime)
//   // switch (state) {
//   //   case TrackPlayer.STATE_PLAYING:
//   //   case TrackPlayer.STATE_BUFFERING:
//   //     await TrackPlayer.play()
//   //     break
//   //   default:
//   //     break
//   // }
// }

// export {
//   useProgress,
// }

export { updateMetaData, initTrackInfo } from './playList'
