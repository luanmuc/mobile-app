import { normalizeFadeMs } from '@/core/player/volumeFadeCurve'
import { withTrackChangeFade, withResumeFade } from '@/core/player/volumeFade'
import { applyEqualizer } from '@/core/player/equalizer'
import { syncNotificationRepeatMode } from '@/core/player/repeatMode'
import { syncLyricButtonByState } from '@/core/desktopLyric'
import { isInitialized, initial as playerInitial, isEmpty, setPause, setPlay, setResource, setStop, initTrackInfo, getPosition } from '@/plugins/player'
import { logger } from '@/utils/logger'
import {
  setStatusText,
} from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import playerActions from '@/store/player/action'
import {
  getList,
  setPlayMusicInfo,
  setMusicInfo,
  setPlayListId,
} from '@/core/player/playInfo'
import {
  clearPlayedList,
  addPlayedList,
  removePlayedList,
} from '@/core/player/playedList'
import {
  clearTempPlayeList,
  removeTempPlayList,
} from '@/core/player/tempPlayList'
import { getMusicUrl, getPicPath, getLyricInfo } from '@/core/music'
import type { MusicDeliveryMeta } from '@/core/music/online'
import { requestMsg } from '@/utils/message'
import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import BackgroundTimer from 'react-native-background-timer'
import { checkIgnoringBatteryOptimization, checkNotificationPermission, debounceBackgroundTimer } from '@/utils/tools'
import { LIST_IDS } from '@/config/constant'
import { addListMusics, removeListMusics } from '@/core/list'
import { addDislikeInfo } from '@/core/dislikeList'
import { formatPlayError } from '@/core/music/utils'
import { isPlaybackSourceEnabled } from '@/config/sourceAvailability'
import { createPlaybackCancelSource, isRateLimitPlaybackError, shouldRetryPlaybackError } from '@/core/music/playbackGuard'
import { isNextTrackPreloadBusy, waitForNextTrackPreloadIdle } from '@/core/player/preloadPriority'

// import { checkMusicFileAvailable } from '@renderer/utils/music'

const createPlaybackTimeout = (delay: number, onTimeout: () => void) => {
  let timeout: number | null = null
  let generation = 0
  const clear = () => {
    generation++
    if (timeout) {
      BackgroundTimer.clearTimeout(timeout)
      timeout = null
    }
  }
  const add = () => {
    clear()
    const current = generation
    timeout = BackgroundTimer.setTimeout(() => {
      if (current !== generation) return
      timeout = null
      onTimeout()
    }, delay)
  }
  return { add, clear }
}
const { add: addDelayNextTimeout, clear: clearDelayNextTimeout } = createPlaybackTimeout(5000, () => {
  if (global.lx.isPlayedStop) return
  void playNext(true)
})
const { add: addLoadTimeout, clear: clearLoadTimeout } = createPlaybackTimeout(100000, () => {
  if (global.lx.isPlayedStop) return
  void playNext(true)
})

/** 清掉取链失败后的 5s 自动跳歌定时器与 100s 取链看门狗（播放成功/停止/切歌时调用）。 */
export const clearPlaybackTimers = () => {
  clearDelayNextTimeout()
  clearLoadTimeout()
}

const createGettingUrlId = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem) => {
  return `${musicInfo.id}`
}

let urlRequestSeq = 0
let fetchInFlight = false

// R179：首曲/随机点歌先按秒播窗口拿到可播 URL（可能是降档），起播后后台再向音源仓要精确高音质；
// 只有当前歌曲仍在播放且拿到更高真实档位时，才用保留进度的资源替换切回，不打断起播。
const QUALITY_RANK: Record<string, number> = { '128k': 1, '192k': 2, '320k': 3, flac: 4, wav: 5, ape: 5, flac24bit: 6 }
const qualityRankOf = (quality?: string) => QUALITY_RANK[String(quality ?? '').toLowerCase()] ?? 0
const UPGRADE_WAIT_MS = 4500
// R180：起播后 300ms 再发起后台升级（先在 playerPlaying 触发下一首预热；若预热仍在飞则继续让路）。
const UPGRADE_START_DELAY_MS = 300
let upgradeTimer: number | null = null
let upgradeGeneration = 0
let activeUpgradeCancel: (() => void) | null = null
interface PendingQualityUpgrade {
  musicInfo: LX.Music.MusicInfoOnline
  requestedQuality: LX.Quality
  deliveredQuality: LX.Quality
  requestId: number
}
let pendingUpgrade: PendingQualityUpgrade | null = null
const cancelPendingUpgrade = () => {
  upgradeGeneration++
  if (upgradeTimer != null) {
    BackgroundTimer.clearTimeout(upgradeTimer)
    upgradeTimer = null
  }
  if (activeUpgradeCancel) {
    const cancel = activeUpgradeCancel
    activeUpgradeCancel = null
    try { cancel() } catch {}
  }
}
const isOnlineMusicInfo = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem): musicInfo is LX.Music.MusicInfoOnline => {
  if (!('source' in musicInfo) || (musicInfo as { source?: string }).source === 'local') return false
  return !('progress' in musicInfo)
}
const armUpgradeTimer = (task: PendingQualityUpgrade, delay = UPGRADE_START_DELAY_MS) => {
  if (upgradeTimer != null) return
  const generation = upgradeGeneration
  upgradeTimer = BackgroundTimer.setTimeout(() => {
    upgradeTimer = null
    if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq || pendingUpgrade !== task) return
    if (global.lx.isPlayedStop) return
    if (!playerState.isPlay) {
      // 刚恢复播放时 isPlay 可能尚未同步；暂停/切歌会递增代际，因此这里只重挂定时器等状态就绪。
      armUpgradeTimer(task, 350)
      return
    }
    const current = playerState.playMusicInfo.musicInfo
    if (!current || current.id !== task.musicInfo.id) return
    void tryUpgradeMusicQuality(task, generation)
  }, delay)
}
const tryUpgradeMusicQuality = async(task: PendingQualityUpgrade, generation: number) => {
  let upgradeMeta: MusicDeliveryMeta | null = null
  const cancelSource = createPlaybackCancelSource()
  activeUpgradeCancel = cancelSource.cancel
  const startedAt = Date.now()
  try {
    // R180：下一首预热优先——预热请求还在飞时先让路，避免抢源仓单源并发/限流额度；
    // 切歌/停止/暂停会递增 generation，等待结束后再校验代际，不再发请求。
    if (isNextTrackPreloadBusy()) {
      logger.info('Player', `下一首预热进行中，当前歌曲后台升级延后: ${task.musicInfo.name}`)
      await waitForNextTrackPreloadIdle()
      if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq) return
    }
    if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq) return
    if (global.lx.isPlayedStop || !playerState.isPlay) return
    logger.info('Player', `后台升级开始: ${task.musicInfo.name} 目标=${task.requestedQuality} 当前=${task.deliveredQuality}`)
    const url = await getMusicUrl({
      musicInfo: task.musicInfo,
      quality: task.requestedQuality,
      isRefresh: true,
      allowToggleSource: false,
      recordPlay: false,
      forUpgrade: true,
      waitForExactMs: UPGRADE_WAIT_MS,
      signal: cancelSource.signal,
      onDeliveryMeta(meta) { upgradeMeta = meta },
    })
    if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq) return
    if (pendingUpgrade === task) pendingUpgrade = null
    if (!url || !upgradeMeta) return
    if (global.lx.isPlayedStop) return
    const meta = upgradeMeta as MusicDeliveryMeta
    if (qualityRankOf(meta.quality) <= qualityRankOf(task.deliveredQuality)) return
    if (meta.fragment) return
    const current = playerState.playMusicInfo.musicInfo
    if (!current || current.id !== task.musicInfo.id) return
    if (!playerState.isPlay) return
    const nowPosition = await getPosition().catch(() => 0)
    if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq) return
    if (!playerState.isPlay) return
    const position = nowPosition > 0 ? nowPosition : playerState.progress.nowPlayTime
    playerActions.setPlayQuality(meta.quality)
    playerActions.setPlayLowBitrate(meta.lowBitrate)
    playerActions.setPlayQualityConfidence(meta.qualityConfidence ?? 'unknown')
    const hasUpgradeSource = (meta.subSource?.length ?? 0) > 0 || (meta.sourcePlatform?.length ?? 0) > 0
    const upgradeSource = hasUpgradeSource
      ? { id: meta.subSource ?? '', name: meta.subSourceName ?? meta.subSource ?? '', platform: meta.sourcePlatform ?? '', fragment: meta.fragment, lowBitrate: meta.lowBitrate, qualityConfidence: meta.qualityConfidence }
      : null
    playerActions.setPlaySource(upgradeSource)
    logger.info('Player', `后台自动升级音质: ${task.musicInfo.name} ${task.deliveredQuality} -> ${meta.quality} 耗时=${Date.now() - startedAt}ms`)
    setResource(task.musicInfo, url, position, true)
  } catch (err: unknown) {
    if (generation !== upgradeGeneration || task.requestId !== urlRequestSeq) return
    if (pendingUpgrade === task) pendingUpgrade = null
    logger.warn('Player', '后台升级高音质失败(保持当前播放): ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    if (activeUpgradeCancel === cancelSource.cancel) activeUpgradeCancel = null
  }
}
const scheduleQualityUpgrade = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, requestId: number, meta: MusicDeliveryMeta) => {
  cancelPendingUpgrade()
  pendingUpgrade = null
  if (!isOnlineMusicInfo(musicInfo)) return
  if (meta.fragment) return
  const requestedQuality = meta.requestedQuality
  const deliveredQuality = meta.quality
  if (qualityRankOf(requestedQuality) <= qualityRankOf(deliveredQuality)) return
  const task: PendingQualityUpgrade = { musicInfo, requestedQuality, deliveredQuality, requestId }
  pendingUpgrade = task
  armUpgradeTimer(task)
}
// 暂停只清定时器不丢任务；恢复播放时若仍是同一首且未取消（切歌/停止会清空）则继续后台升级。
const resumePendingUpgrade = () => {
  const task = pendingUpgrade
  if (!task) return
  if (task.requestId !== urlRequestSeq || global.lx.isPlayedStop) {
    pendingUpgrade = null
    return
  }
  const current = playerState.playMusicInfo.musicInfo
  if (!current || current.id !== task.musicInfo.id) {
    pendingUpgrade = null
    return
  }
  armUpgradeTimer(task)
}

const invalidatePendingUrlRequest = () => {
  urlRequestSeq++
  fetchInFlight = false
  if (cancelDelayRetry) cancelDelayRetry()
  cancelPendingUpgrade()
  pendingUpgrade = null
  global.lx.gettingUrlId = ''
}

// 取消在途取链：立即清定时器/状态，晚到的 Promise 结果会被 requestId 代际校验丢弃，不会自动起播。
const cancelPendingUrlRequest = () => {
  if (!fetchInFlight) return false
  invalidatePendingUrlRequest()
  clearPlaybackTimers()
  setStatusText('')
  return true
}

let cancelDelayRetry: (() => void) | null = null
const delayRetry = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh = false, requestId = urlRequestSeq, onDelivery?: (meta: MusicDeliveryMeta) => void): Promise<string | null> => {
  return new Promise<string | null>((resolve, reject) => {
    const time = getRandom(2, 6)
    setStatusText(global.i18n.t('player__getting_url_delay_retry', { time }))
    const tiemout = setTimeout(() => {
      cancelDelayRetry = null
      if (requestId !== urlRequestSeq) {
        resolve(null)
        return
      }
      getMusicPlayUrl(musicInfo, isRefresh, true, requestId, onDelivery).then((result) => {
        resolve(result)
      }).catch(async(err: any) => {
        reject(err)
      })
    }, time * 1000)
    cancelDelayRetry = () => {
      clearTimeout(tiemout)
      cancelDelayRetry = null
      resolve(null)
    }
  })
}

const getMusicPlayUrl = async(musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh = false, isRetryed = false, requestId = urlRequestSeq, onDelivery?: (meta: MusicDeliveryMeta) => void): Promise<string | null> => {
  // this.musicInfo.url = await getMusicPlayUrl(targetSong, type)
  setStatusText(global.i18n.t('player__getting_url'))
  addLoadTimeout()
  const isCurrentRequest = () => requestId === urlRequestSeq && createGettingUrlId(musicInfo) == global.lx.gettingUrlId
  // v-b45：获取链接中途提示——网络类全链失败最长约18s（3级音质降级×6s竞速），
  // 8s 未返回先给用户"正在切换音源"反馈，避免长时间"获取中"无进展
  const hintTimer = setTimeout(() => {
    if (global.lx.isPlayedStop || !isCurrentRequest()) return
    setStatusText(global.i18n.t('player__switching_source'))
  }, 8000)

  // 取消切换音源功能后：一律使用当前歌曲本身请求播放链接，不再优先使用切换残留的 toggleMusicInfo
  // （历史切换过的歌曲 meta 里残留的 toggleMusicInfo 会导致请求错误平台的坏 URL，反复刷新失败）
  // 用请求代际 + gettingUrlId 守卫：首次播放时 isPlay 常已为 true，不能再用 isPlay 拦回调。
  const onQuality = (quality: LX.Quality, meta?: { lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' }) => {
    if (global.lx.isPlayedStop) return
    if (!isCurrentRequest()) return
    playerActions.setPlayQuality(quality)
    playerActions.setPlayLowBitrate(meta?.lowBitrate === true)
    // R165：置信度随音质一起写入状态，未知/估算交付在播放页/播放栏/通知栏显示后缀
    playerActions.setPlayQualityConfidence(meta?.qualityConfidence ?? 'unknown')
  }

  return getMusicUrl({
    musicInfo,
    isRefresh,
    onQuality,
    // v6.0+：记录实际交付链接的子源（id + 中文名），播放页音源标签展示
    onSource(source) {
      if (global.lx.isPlayedStop) return
      if (!isCurrentRequest()) return
      playerActions.setPlaySource(source)
    },
    onToggleSource(mInfo) {
      if (global.lx.isPlayedStop || !isCurrentRequest()) return
      setStatusText(global.i18n.t('toggle_source_try'))
    },
    onDeliveryMeta: onDelivery,
  }).then(url => {
    clearTimeout(hintTimer)
    if (global.lx.isPlayedStop || !isCurrentRequest()) return null

    logger.musicResolve(
      (musicInfo as LX.Music.MusicInfoOnline).source || 'local',
      musicInfo.id,
      (musicInfo as LX.Music.MusicInfo).name,
      (() => {
        const singer = (musicInfo as LX.Music.MusicInfoOnline).singer
        return Array.isArray(singer) ? singer.join('/') : ''
      })(),
      url,
      // 原来读 playerState.playMusicInfo.toggleQuality —— PlayMusicInfo 只有 musicInfo/listId/isTempPlay
      // 三个字段，该字段从未存在（靠 as any 掩盖），日志 quality 恒为空。改用真实字段 playQuality
      playerState.playQuality ?? '',
    )
    return url
  }).catch(async err => {
    clearTimeout(hintTimer)
    // console.log('err', err.message)
    if (global.lx.isPlayedStop ||
      !isCurrentRequest() ||
      err.message == requestMsg.cancelRequest) return null

    logger.error('MusicResolve', `解析异常: ${(musicInfo as LX.Music.MusicInfo).name} - ${err.message}`)

    // 限流：最多延迟重试一次，避免“服务器繁忙”无限递归。
    if (isRateLimitPlaybackError(err)) {
      if (isRetryed) throw err
      return delayRetry(musicInfo, isRefresh, requestId, onDelivery)
    }
    // 仅网络/服务端瞬时错误立刻再试一次；超时/预算耗尽/确定性失败直接抛给上层。
    if (!isRetryed && shouldRetryPlaybackError(err)) return getMusicPlayUrl(musicInfo, isRefresh, true, requestId, onDelivery)

    throw err
  })
}

export const setMusicUrl = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem, isRefresh?: boolean, resumePlay?: boolean) => {
  // 非刷新时：仅防重复发起同一首歌的取链；是否仍属于当前播放由 handlePlay/invalidate 保证。
  if (!isRefresh && createGettingUrlId(musicInfo) == global.lx.gettingUrlId) return
  playerActions.setPlayQuality('')
  playerActions.setPlayLowBitrate(false)
  playerActions.setPlayQualityConfidence('unknown')
  playerActions.setPlaySource(null)
  if (cancelDelayRetry) cancelDelayRetry()
  const requestId = ++urlRequestSeq
  fetchInFlight = true
  cancelPendingUpgrade()
  pendingUpgrade = null
  let deliveryMeta: MusicDeliveryMeta | null = null
  global.lx.gettingUrlId = createGettingUrlId(musicInfo)
  void getMusicPlayUrl(musicInfo, isRefresh, false, requestId, (meta) => { deliveryMeta = meta }).then((url) => {
    if (requestId !== urlRequestSeq) return
    if (!url) return
    clearDelayNextTimeout()
    // R165：切换音质重取当前歌曲时保留原进度，并按刷新前是否正在播放决定起播/保持暂停
    setResource(musicInfo, url, playerState.progress.nowPlayTime, resumePlay !== false)
    if (deliveryMeta && resumePlay !== false) scheduleQualityUpgrade(musicInfo, requestId, deliveryMeta)
  }).catch((err: any) => {
    if (requestId !== urlRequestSeq) return
    // v4.0：音源失败原因友好化（原为 err.message 大段英文技术细节；诊断链走 log.diagnose）
    setStatusText(formatPlayError(err))
    global.app_event.error()
    addDelayNextTimeout()
  }).finally(() => {
    if (requestId !== urlRequestSeq) return
    fetchInFlight = false
    if (global.lx.gettingUrlId === createGettingUrlId(musicInfo)) global.lx.gettingUrlId = ''
    clearLoadTimeout()
  })
}

// 恢复上次播放的状态
const handleRestorePlay = async(restorePlayInfo: LX.Player.SavedPlayInfo) => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return

  setTimeout(() => {
    global.app_event.setProgress(settingState.setting['player.isSavePlayTime'] ? restorePlayInfo.time : 0, restorePlayInfo.maxTime)
  })

  const playMusicInfo = playerState.playMusicInfo

  await initTrackInfo(musicInfo, playerState.musicInfo).catch((err: unknown) => {
    logger.warn('恢复播放初始化队列失败', err instanceof Error ? err.message : String(err))
  })

  void getPicPath({ musicInfo, listId: playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    ) return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  // A02-007：封面拉取没有 .catch，失败时产生未处理 rejection。对照紧邻的歌词路径 `.catch`
  // 会写状态文案，这里封面失败也应留痕（固定文案 + 错误码，不打 URL）。
  }).catch((err: unknown) => {
    if (musicInfo.id != playMusicInfo.musicInfo?.id) return
    const code = (err as { code?: unknown } | null)?.code
    logger.warn('封面加载失败', typeof code === 'string' ? code : typeof err)
  })

  void getLyricInfo({ musicInfo }).then((lyricInfo) => {
    if (musicInfo.id != playMusicInfo.musicInfo?.id) return
    setMusicInfo({
      lrc: lyricInfo.lyric,
      tlrc: lyricInfo.tlyric,
      lxlrc: lyricInfo.lxlyric,
      rlrc: lyricInfo.rlyric,
      rawlrc: lyricInfo.rawlrcInfo.lyric,
    })
    global.app_event.lyricUpdated()
  }).catch(() => {
    if (musicInfo.id != playMusicInfo.musicInfo?.id) return
    setStatusText(global.i18n.t('lyric__load_error'))
  })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay) addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}


const debouncePlay = debounceBackgroundTimer((musicInfo: LX.Player.PlayMusic) => {
  setMusicUrl(musicInfo)

  void getPicPath({ musicInfo, listId: playerState.playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url) return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  // A02-007：同 handleRestorePlay，补 .catch 避免未处理 rejection。
  }).catch((err: unknown) => {
    if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    const code = (err as { code?: unknown } | null)?.code
    logger.warn('封面加载失败', typeof code === 'string' ? code : typeof err)
  })

  void getLyricInfo({ musicInfo }).then((lyricInfo) => {
    if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    setMusicInfo({
      lrc: lyricInfo.lyric,
      tlrc: lyricInfo.tlyric,
      lxlrc: lyricInfo.lxlyric,
      rlrc: lyricInfo.rlyric,
      rawlrc: lyricInfo.rawlrcInfo.lyric,
    })
    global.app_event.lyricUpdated()
  }).catch(() => {
    if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
    setStatusText(global.i18n.t('lyric__load_error'))
  })
}, 200)

// 处理音乐播放
const handlePlay = async() => {
  global.lx.isPlayedStop &&= false
  resetRandomNextMusicInfo()
  // 先取消上一首在途取链与定时器，再处理任何早退分支（恢复/无歌/禁源），
  // 防止旧 5s 定时器把刚选的歌自动跳过，或旧 URL 晚到自动起播。
  clearPlaybackTimers()
  invalidatePendingUrlRequest()

  if (!isInitialized()) {
    await checkNotificationPermission()
    void checkIgnoringBatteryOptimization()
    await playerInitial({
      volume: settingState.setting['player.volume'],
      playRate: settingState.setting['player.playbackRate'],
      playPitch: settingState.setting['player.playbackPitch'],
      cacheSize: settingState.setting['player.cacheSize'] ? parseInt(settingState.setting['player.cacheSize']) : 0,
      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
      autoResumeAfterInterrupt: settingState.setting['player.autoResumeAfterInterrupt'],
      duckOnTransientDuck: settingState.setting['player.duckOnTransientDuck'],
      isEnableAudioOffload: settingState.setting['player.isEnableAudioOffload'],
    })
    // 播放器初始化完成后补一次均衡器绑定：必须等播放器起来，audioSessionId 才是有效值
    void applyEqualizer()
    // 播放器初始化完成后补一次模式同步（启动早期播放器未就绪时同步被跳过，见 core/init/player/player.ts）
    syncNotificationRepeatMode()
    // 同理补一次「词」按钮状态，否则桌面歌词开着时通知栏图标仍是灰的
    syncLyricButtonByState()
  }

  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo

  if (!musicInfo) return

  // R89：历史/收藏里已有的 au 曲目不再进入取链、也不在启动恢复时绕过校验；给明确提示，而不是加载几秒后报 PLAY_FAIL。
  if (!isPlaybackSourceEnabled((musicInfo as LX.Music.MusicInfoOnline).source)) {
    // 先把可能还在响的上一首停掉，避免 UI 已选中 au 歌但旧音频继续播放。
    await setStop()
    setStatusText(global.i18n.t('player_error_source_disabled'))
    global.app_event.error()
    return
  }

  if (global.lx.restorePlayInfo) {
    const restorePlayInfo = global.lx.restorePlayInfo
    global.lx.restorePlayInfo = null
    await handleRestorePlay(restorePlayInfo)
    return
  }

  logger.player('开始播放', `${(musicInfo as LX.Music.MusicInfo).name} - ${(musicInfo as LX.Music.MusicInfo).singer}`, `来源:${(musicInfo as LX.Music.MusicInfoOnline).source}, id:${musicInfo.id}`)

  await setStop()
  global.app_event.pause()

  clearPlaybackTimers()

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay) addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)

  debouncePlay(musicInfo)
}

/**
 * 播放列表内歌曲
 * @param listId 列表id
 * @param id 歌曲id
 */
export const playListById = async(listId: string, id: string) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  const musicInfo = getList(listId).find(m => m.id == id)
  if (!musicInfo) return
  setPlayMusicInfo(listId, musicInfo)
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId) clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
}

/**
 * 播放列表内歌曲
 * @param listId 列表id
 * @param index 播放的歌曲位置
 */
export const playList = async(listId: string, index: number) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId) clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
}

const handleToggleStop = async() => {
  await stop()
  setTimeout(() => {
    setPlayMusicInfo(null, null)
  })
}


const randomNextMusicInfo = {
  info: null as LX.Player.PlayMusicInfo | null,
  // index: -1,
}
export const resetRandomNextMusicInfo = () => {
  if (randomNextMusicInfo.info) {
    randomNextMusicInfo.info = null
    // randomNextMusicInfo.index = -1
  }
}

export const getNextPlayMusicInfo = async(): Promise<LX.Player.PlayMusicInfo | null> => {
  if (playerState.tempPlayList.length) { // 如果稍后播放列表存在歌曲则直接播放改列表的歌曲
    const playMusicInfo = playerState.tempPlayList[0]
    return playMusicInfo
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) return randomNextMusicInfo.info

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return null
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) { // 移除已播放列表内不存在原列表的歌曲
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo!.id
    }
    // 从已播放列表移除播放列表已删除的歌曲
    let index
    for (index = playedList.findIndex(m => m.musicInfo.id === currentId) + 1; index < playedList.length; index++) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) return playedList[index]
  }
  // const isCheckFile = findNum > 2 // 针对下载列表，如果超过两次都碰到无效歌曲，则过滤整个列表内的无效歌曲
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return null
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  switch (togglePlayMethod) {
    case 'listLoop':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      return null
  }
  if (nextIndex < 0) return null

  const nextPlayMusicInfo = {
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  }

  if (togglePlayMethod == 'random') {
    randomNextMusicInfo.info = nextPlayMusicInfo
    // randomNextMusicInfo.index = nextIndex
  }
  return nextPlayMusicInfo
}

const handlePlayNext = async(playMusicInfo: LX.Player.PlayMusicInfo) => {
  setPlayMusicInfo(playMusicInfo.listId, playMusicInfo.musicInfo, playMusicInfo.isTempPlay)
  await handlePlay()
}
/**
 * 下一曲
 * @param isAutoToggle 是否自动切换
 * @returns
 */
const playNextImpl = async(isAutoToggle = false): Promise<void> => {
  if (playerState.tempPlayList.length) { // 如果稍后播放列表存在歌曲则直接播放改列表的歌曲
    const playMusicInfo = playerState.tempPlayList[0]
    removeTempPlayList(0)
    await handlePlayNext(playMusicInfo)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()

  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList

  if (playedList.length) { // 移除已播放列表内不存在原列表的歌曲
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    // 从已播放列表移除播放列表已删除的歌曲
    let index
    for (index = playedList.findIndex(m => m.musicInfo.id === currentId) + 1; index < playedList.length; index++) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) {
      await handlePlayNext(playedList[index])
      return
    }
  }
  if (randomNextMusicInfo.info) {
    await handlePlayNext(randomNextMusicInfo.info)
    return
  }
  // const isCheckFile = findNum > 2 // 针对下载列表，如果超过两次都碰到无效歌曲，则过滤整个列表内的无效歌曲
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return handleToggleStop()
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  if (!isAutoToggle) {
    switch (togglePlayMethod) {
      case 'list':
      case 'singleLoop':
      case 'none':
        togglePlayMethod = 'listLoop'
    }
  }
  switch (togglePlayMethod) {
    case 'listLoop':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      nextIndex = -1
      return
  }
  if (nextIndex < 0) return

  await handlePlayNext({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * 上一曲
 */
const playPrevImpl = async(isAutoToggle = false): Promise<void> => {
  const playMusicInfo = playerState.playMusicInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()
  const playInfo = playerState.playInfo

  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    // 从已播放列表移除播放列表已删除的歌曲
    let index
    for (index = playedList.findIndex(m => m.musicInfo.id === currentId) - 1; index > -1; index--) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some(m => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index > -1) {
      await handlePlayNext(playedList[index])
      return
    }
  }

  // const isCheckFile = findNum > 2
  let { filteredList, playerIndex } = await filterList({ // 过滤已播放歌曲
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: false,
  })
  if (!filteredList.length) return handleToggleStop()

  // let currentIndex = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex
  if (!playMusicInfo.isTempPlay) {
    let togglePlayMethod = settingState.setting['player.togglePlayMethod']
    if (!isAutoToggle) {
      switch (togglePlayMethod) {
        case 'list':
        case 'singleLoop':
        case 'none':
          togglePlayMethod = 'listLoop'
      }
    }
    switch (togglePlayMethod) {
      case 'random':
        nextIndex = getRandom(0, filteredList.length)
        break
      case 'listLoop':
      case 'list':
        nextIndex = playerIndex === 0 ? filteredList.length - 1 : playerIndex - 1
        break
      case 'singleLoop':
        break
      default:
        nextIndex = -1
        return
    }
    if (nextIndex < 0) return
  }


  await handlePlayNext({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/** 切歌淡入淡出的时长；开关关闭或值非法时返回 0（0 = 完全不碰音量） */
const getFadeMs = () => {
  if (!settingState.setting['player.fadeOnTrackChange']) return 0
  return normalizeFadeMs(settingState.setting['player.fadeDurationMs'])
}

/** 渐变的目标音量：用户设置值（夹到 0–1，非数字回落 1） */
const getFadeTargetVolume = () => {
  const volume = Number(settingState.setting['player.volume'])
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1
}

/**
 * 下一曲（带切歌淡入淡出；开关关闭时直接透传，行为与改动前完全一致）
 */
export const playNext = async(isAutoToggle = false): Promise<void> => {
  await withTrackChangeFade(getFadeMs(), getFadeTargetVolume(), async() => playNextImpl(isAutoToggle))
}

/**
 * 上一曲（带切歌淡入淡出）
 */
export const playPrev = async(isAutoToggle = false): Promise<void> => {
  await withTrackChangeFade(getFadeMs(), getFadeTargetVolume(), async() => playPrevImpl(isAutoToggle))
}

/**
 * 恢复播放
 */
export const play = () => {
  if (playerState.playMusicInfo.musicInfo == null) return
  if (isEmpty()) {
    // 正在为当前歌取链（如等待手动重试）时不重复发起；已取消/已结束则清旧定时器后重新取链。
    if (createGettingUrlId(playerState.playMusicInfo.musicInfo) != global.lx.gettingUrlId) {
      clearDelayNextTimeout()
      setMusicUrl(playerState.playMusicInfo.musicInfo)
    }
    return
  }
  void withResumeFade(getFadeMs(), getFadeTargetVolume(), setPlay).then(() => {
    resumePendingUpgrade()
  })
}

/**
 * 暂停播放
 */
export const pause = async() => {
  clearPlaybackTimers()
  cancelPendingUrlRequest()
  cancelPendingUpgrade()
  await setPause()
}

/**
 * 停止播放
 */
export const stop = async() => {
  clearPlaybackTimers()
  invalidatePendingUrlRequest()
  await setStop()
  setTimeout(() => {
    global.app_event.stop()
  })
}

/**
 * 播放、暂停播放切换
 */
export const togglePlay = () => {
  global.lx.isPlayedStop &&= false
  if (playerState.isPlay) {
    void pause()
    return
  }
  // 取链阶段歌单尚未入原生队列（isPlay=false / 占位曲），此时按暂停语义取消在途取链。
  if (cancelPendingUrlRequest()) {
    void setPause()
    return
  }
  play()
}

/**
 * 收藏当前播放的歌曲
 */
export const collectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void addListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
      : playerState.playMusicInfo.musicInfo,
  ], settingState.setting['list.addMusicLocationType'])
}

/**
 * 取消收藏当前播放的歌曲
 */
export const uncollectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void removeListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo.id
      : playerState.playMusicInfo.musicInfo.id,
  ])
}

/**
 * 不喜欢当前播放的歌曲
 */
export const dislikeMusic = async() => {
  if (!playerState.playMusicInfo.musicInfo) return
  const minfo = 'progress' in playerState.playMusicInfo.musicInfo ? playerState.playMusicInfo.musicInfo.metadata.musicInfo : playerState.playMusicInfo.musicInfo
  await addDislikeInfo([{ name: minfo.name, singer: minfo.singer }])
  await playNext(true)
}

