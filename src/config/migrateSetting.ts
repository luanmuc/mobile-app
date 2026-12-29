import { compareVer } from '@/utils'

export default (setting: any): Partial<LX.AppSetting> => {
  setting = { ...setting }

  // 迁移 v1 之前的配置
  if (compareVer(setting.version as string, '2.0') < 0) {
    setting['player.startupAutoPlay'] = setting.startupAutoPlay
    setting['player.togglePlayMethod'] = setting.player?.togglePlayMethod
    setting['player.isSavePlayTime'] = setting.player?.isSavePlayTime
    setting['player.cacheSize'] = setting.player?.cacheSize
    setting['player.timeoutExit'] = setting.player?.timeoutExit
    setting['player.timeoutExitPlayed'] = setting.player?.timeoutExitPlayed
    setting['player.isHandleAudioFocus'] = setting.player?.isHandleAudioFocus
    setting['player.isShowLyricTranslation'] = setting.player?.isShowLyricTranslation
    setting['player.isShowLyricRoma'] = setting.player?.isShowLyricRoma
    setting['player.isShowNotificationImage'] = setting.player?.isShowNotificationImage
    setting['player.isS2t'] = setting.player?.isS2t
    setting['playDetail.portrait.style.lrcFontSize'] = setting.player?.portrait?.style?.lrcFontSize
    setting['playDetail.landscape.style.lrcFontSize'] = setting.player?.landscape?.style?.lrcFontSize
    setting['desktopLyric.enable'] = setting.desktopLyric?.enable
    setting['desktopLyric.isLock'] = setting.desktopLyric?.isLock
    setting['desktopLyric.width'] = setting.desktopLyric?.width
    setting['desktopLyric.maxLineNum'] = setting.desktopLyric?.maxLineNum
    setting['desktopLyric.isSingleLine'] = setting.desktopLyric?.isSingleLine
    setting['desktopLyric.showToggleAnima'] = setting.desktopLyric?.showToggleAnima
    setting['desktopLyric.position.x'] = setting.desktopLyric?.position?.x
    setting['desktopLyric.position.y'] = setting.desktopLyric?.position?.y
    setting['desktopLyric.textPosition.x'] = setting.desktopLyric?.textPosition?.x
    setting['desktopLyric.textPosition.y'] = setting.desktopLyric?.textPosition?.y
    setting['desktopLyric.style.fontSize'] = setting.desktopLyric?.style?.fontSize
    setting['desktopLyric.style.opacity'] = setting.desktopLyric?.style?.opacity
    setting['list.isClickPlayList'] = setting.list?.isClickPlayList
    setting['list.addMusicLocationType'] = setting.list?.addMusicLocationType
    setting['common.themeId'] = setting.themeId
    setting['common.isAutoTheme'] = setting.isAutoTheme
    setting['common.langId'] = setting.langId
    setting['common.apiSource'] = setting.apiSource
    setting['common.sourceNameType'] = setting.sourceNameType
    setting['common.shareType'] = setting.shareType
    setting['common.isAgreePact'] = setting.isAgreePact
    setting['theme.id'] = setting.themeId
  }

  // 清理已下线主题残留：内置主题精简为「绿意盎然」「近墨者黑」，旧主题统一回退
  const removedThemeIds = new Set([
    'hyperos', 'hyperos_dark',
    'blue', 'blue_plus', 'orange', 'brown', 'red', 'pink', 'purple', 'grey',
    'ming', 'blue2', 'black', 'mid_autumn', 'naruto', 'happy_new_year',
  ])
  if (removedThemeIds.has(setting['theme.id'] as string)) setting['theme.id'] = 'green'
  if (removedThemeIds.has(setting['theme.lightId'] as string)) setting['theme.lightId'] = 'green'
  if (removedThemeIds.has(setting['theme.darkId'] as string)) setting['theme.darkId'] = 'china_ink'

  // 播放页「允许通过拖拽歌词调整播放进度」默认开启（用户要求）：老版本升级后自动勾选
  if (compareVer(setting.version as string, '1.9.1-b31') < 0) {
    setting['playDetail.isShowLyricProgressSetting'] = true
  }

  // 按用户确认的播放设置：蓝牙歌词 / 完整蓝牙歌词 默认开启（老版本升级后自动勾选）
  if (compareVer(setting.version as string, '1.9.1-b37') < 0) {
    setting['player.isShowBluetoothLyric'] = true
    setting['player.isShowBluetoothFullLyric'] = true
  }

  // 定制版迁移统一在 setting.ts 的 initSetting 里按版本号处理
  // 这里只保留 v1→v2 大版本结构迁移，不再放默认值迁移块

  return setting
}
