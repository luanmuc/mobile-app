// import { getPlayInfo } from '@/utils/data'
// import { log } from '@/utils/log'
import { init as musicSdkInit } from '@/utils/musicSdk'
import { getUserLists, setUserList } from '@/core/list'
import { setNavActiveId } from '../common'
import { getViewPrevState } from '@/utils/data'
import { bootLog } from '@/utils/bootLog'
import { getDislikeInfo, setDislikeInfo } from '@/core/dislikeList'
import { unlink } from '@/utils/fs'
import { TEMP_FILE_PATH } from '@/utils/tools'
import { getData, removeData } from '@/plugins/storage'
import { LEGACY_DEFAULT_LIST_ID, storageDataPrefix } from '@/config/constant'
import { initDownloadList } from '@/core/downloadManager'
// import { play, playList } from '../player/player'

// 旧版本会在首次启动时自动写这个键并关闭电池优化提示；保留键名用于一次性迁移清理
const LEGACY_BATTERY_TIP_HIDDEN_KEY = '@has_set_battery_tip_hidden'
// 数据同步功能已整体下线：启动时清掉旧版本遗留的同步凭据/主机/历史，避免不可见数据常驻
const LEGACY_SYNC_STORAGE_KEYS = ['@sync_auth_key', '@sync_host', '@sync_host_history']

// const initPrevPlayInfo = async(appSetting: LX.AppSetting) => {
//   const info = await getPlayInfo()
//   global.lx.restorePlayInfo = null
//   if (!info?.listId || info.index < 0) return
//   const list = await getListMusics(info.listId)
//   if (!list[info.index]) return
//   global.lx.restorePlayInfo = info
//   await playList(info.listId, info.index)

//   if (appSetting['player.startupAutoPlay']) setTimeout(play)
// }

export default async(appSetting: LX.AppSetting) => {
  // 试听列表（default）已下线：清理旧版本遗留的本地歌曲缓存键，避免不可见数据继续占用空间
  await removeData(storageDataPrefix.list + LEGACY_DEFAULT_LIST_ID).catch(() => {})
  await Promise.all(LEGACY_SYNC_STORAGE_KEYS.map(async key => { await removeData(key).catch(() => {}) }))
  // 迁移旧版自动隐藏标记：清掉旧隐藏位，让首次播放/后台播放恢复电池优化提醒
  const hasLegacyBatteryTipHidden = await getData<string>(LEGACY_BATTERY_TIP_HIDDEN_KEY)
  if (hasLegacyBatteryTipHidden) {
    await removeData(storageDataPrefix.ignoringBatteryOptimizationTipEnable)
    await removeData(LEGACY_BATTERY_TIP_HIDDEN_KEY)
  }
  // await Promise.all([
  //   initUserApi(), // 自定义API
  // ]).catch(err => log.error(err))
  void musicSdkInit() // 初始化音乐sdk
  bootLog('User list init...')
  setUserList(await getUserLists()) // 获取用户列表
  setDislikeInfo(await getDislikeInfo()) // 获取不喜欢列表
  bootLog('User list inited.')
  // 恢复上次停留的页面；新装用户默认 nav_top（排行榜）由 DEFAULT_SETTING.viewPrevState.id 保证
  setNavActiveId((await getViewPrevState()).id)
  void initDownloadList() // 恢复下载任务列表
  void unlink(TEMP_FILE_PATH)
  // await initPrevPlayInfo(appSetting).catch(err => log.error(err)) // 初始化上次的歌曲播放信息
}
