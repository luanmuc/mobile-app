import { storageDataPrefix, storageDataPrefixOld } from '@/config/constant'
import defaultSetting from '@/config/defaultSetting'
import { getData, removeData, saveData } from '@/plugins/storage'
import migrateSetting from './migrateSetting'
import settingState from '@/store/setting/state'
import { migrateMetaData, migrateListData } from './migrate'
import { exitApp, tipDialog } from '@/utils/tools'
import { compareVer } from '@/utils'

// 业务相关工具方法


const primitiveType = ['string', 'boolean', 'number']
const checkPrimitiveType = (val: any): boolean => val === null || primitiveType.includes(typeof val)

const mergeSetting = (originSetting: LX.AppSetting, targetSetting?: Partial<LX.AppSetting> | null): {
  setting: LX.AppSetting
  updatedSettingKeys: Array<keyof LX.AppSetting>
  updatedSetting: Partial<LX.AppSetting>
} => {
  let originSettingCopy: LX.AppSetting = { ...originSetting }
  // const defaultVersion = targetSettingCopy.version
  const updatedSettingKeys: Array<keyof LX.AppSetting> = []
  const updatedSetting: Partial<LX.AppSetting> = {}

  if (targetSetting) {
    const originSettingKeys = Object.keys(originSettingCopy)
    const targetSettingKeys = Object.keys(targetSetting)

    if (originSettingKeys.length > targetSettingKeys.length) {
      for (const key of targetSettingKeys as Array<keyof LX.AppSetting>) {
        const targetValue: any = targetSetting[key]
        const isPrimitive = checkPrimitiveType(targetValue)
        // if (checkPrimitiveType(value)) {
        if (!isPrimitive || targetValue == originSettingCopy[key] || originSettingCopy[key] === undefined) continue
        updatedSettingKeys.push(key)
        updatedSetting[key] = targetValue
        // @ts-expect-error
        originSettingCopy[key] = targetValue
        // } else {
        //   if (!isPrimitive && currentValue != undefined) handleMergeSetting(value, currentValue)
        // }
      }
    } else {
      for (const key of originSettingKeys as Array<keyof LX.AppSetting>) {
        const targetValue: any = targetSetting[key]
        const isPrimitive = checkPrimitiveType(targetValue)
        // if (checkPrimitiveType(value)) {
        if (!isPrimitive || targetValue == originSettingCopy[key]) continue
        updatedSettingKeys.push(key)
        updatedSetting[key] = targetValue
        // @ts-expect-error
        originSettingCopy[key] = targetValue
        // } else {
        //   if (!isPrimitive && currentValue != undefined) handleMergeSetting(value, currentValue)
        // }
      }
    }
  }

  return {
    setting: originSettingCopy,
    updatedSettingKeys,
    updatedSetting,
  }
}
export const updateSetting = (setting?: Partial<LX.AppSetting> | null, isInit: boolean = false) => {
  let originSetting: LX.AppSetting
  if (isInit) {
    originSetting = { ...defaultSetting }
  } else originSetting = settingState.setting

  const result = mergeSetting(originSetting, setting)

  result.setting.version = defaultSetting.version

  return result
}

export const initSetting = async() => {
  let setting: Partial<LX.AppSetting> | null = await getData(storageDataPrefix.setting)


  // try migrate setting before v1
  if (!setting) {
    const config = await getData<{ setting?: any }>(storageDataPrefixOld.setting)
    if (config != null) {
      setting = migrateSetting(config)
      try {
        await migrateListData()
        await migrateMetaData()
      } catch (err: any) {
        void tipDialog({
          title: '数据迁移失败 (Failed to migrate data)',
          message: `请截图并在 GitHub 反馈。为了防止数据丢失，应用将停止运行。错误信息：\n${(err.stack ?? err.message) as string}`,
          btnText: 'Exit',
          bgClose: false,
        }).then(() => {
          exitApp()
        })
        throw err
      }
      await removeData(storageDataPrefixOld.setting)
    }
  }

  // console.log(setting)

  // 定制版设置迁移：按版本号升级默认值（老用户升级后自动应用新默认值）
  // 防御：version 非字符串（数据被写坏/手改成数字）时跳过迁移，避免 compareVer 里 split 报错
  if (setting && typeof setting.version === 'string' && setting.version) {
    // v2.1 迁移
    if (compareVer(setting.version, '2.1') < 0) {
      setting['common.allowProgressBarSeek'] = false
    }
    // v2.2 迁移
    if (compareVer(setting.version, '2.2') < 0) {
      setting['player.isShowLyricTranslation'] = false
      setting['player.isShowLyricRoma'] = false
      setting['playDetail.isShowLyricProgressSetting'] = true
      setting['playDetail.style.align'] = 'center'
      setting['desktopLyric.textPosition.x'] = 'center'
      setting['desktopLyric.textPosition.y'] = 'center'
      setting['common.sourceNameType'] = 'real'
    }
    // v2.3 迁移：同步上游 v1.9.2「默认禁用音频卸载」，老用户升级后自动关闭（可手动重开）
    if (compareVer(setting.version, '2.3') < 0) {
      if (setting['player.isEnableAudioOffload']) setting['player.isEnableAudioOffload'] = false
    }
    // v2.4 迁移：b157 新增「音源在线更新状态」相关键，老用户本地存储里没有，补默认值。
    // 只补缺失键，不覆盖用户已有的值。
    if (compareVer(setting.version, '2.4') < 0) {
      if (setting['common.sourceUpdateLastCheckAt'] == null) setting['common.sourceUpdateLastCheckAt'] = 0
    }
    // v2.5 迁移：五项遮罩浓度预设调整为 10 / 10 / 50 / 10 / 50（主界面 / 底部播放栏 / 侧边栏 / 播放页 / 设置页）
    if (compareVer(setting.version, '2.5') < 0) {
      setting['theme.bgOpacity'] = 10
      setting['theme.playerbarBgOpacity'] = 10
      setting['theme.sidebarBgOpacity'] = 50
      setting['theme.playBgOpacity'] = 10
      setting['theme.settingsBgOpacity'] = 50
    }
    // v2.6 迁移：R172 按用户截图预设「搜索设置 / 播放设置」两页默认值（老用户升级自动应用，后续手动调整仍可保存）
    if (compareVer(setting.version, '2.6') < 0) {
      setting['search.isShowHotSearch'] = true
      setting['search.isShowHistorySearch'] = false
      setting['player.isSavePlayTime'] = true
      setting['player.isAutoCleanPlayedList'] = false
      setting['player.isHandleAudioFocus'] = true
      setting['player.autoResumeAfterInterrupt'] = true
      setting['player.duckOnTransientDuck'] = true
      setting['player.isEnableAudioOffload'] = false
      setting['player.isShowBluetoothLyric'] = true
      setting['player.isShowBluetoothFullLyric'] = true
      setting['player.isShowNotificationLyric'] = true
      setting['player.isShowNotificationImage'] = true
      setting['player.isShowLyricTranslation'] = true
      setting['player.isShowLyricRoma'] = true
      setting['player.isS2t'] = false
      setting['player.cacheSize'] = '1024'
      setting['player.playQuality'] = 'flac24bit'
    }
    // v2.7 迁移（R178）：R172 的 v2.6 迁移把老用户统一覆盖成 flac24bit，b6~b8 实测导致
    // 首曲多跑一档 6s 预算（多数平台仅 1 源声明支持），且降档后请求档槽位无缓存可命中。
    // 这里只修复仍停留在 R172 强制值的用户（恢复到 flac）；之后用户手动切换不再覆盖。
    if (compareVer(setting.version, '2.7') < 0) {
      if (setting['player.playQuality'] === 'flac24bit') setting['player.playQuality'] = 'flac'
    }
  }

  const updatedSetting = updateSetting(setting, true)
  void saveData(storageDataPrefix.setting, updatedSetting.setting)

  return updatedSetting
}
