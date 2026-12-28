import { LEGACY_DEFAULT_LIST_ID, LIST_IDS } from '@/config/constant'
import { createList, getListMusics, overwriteList, overwriteListFull } from '@/core/list'
import { filterMusicList, fixNewMusicInfoQuality, toNewMusicInfo } from '@/utils'
import { log } from '@/utils/log'
import { confirmDialog, handleReadFile, handleSaveFile, showImportTip, toast } from '@/utils/tools'
import listState from '@/store/list/state'
import { logger, toLogText } from '@/utils/logger'


const getAllLists = async() => {
  const lists = []
  lists.push(await getListMusics(listState.loveList.id).then(musics => ({ ...listState.loveList, list: musics })))

  for await (const list of listState.userList) {
    lists.push(await getListMusics(list.id).then(musics => ({ ...list, list: musics })))
  }

  return lists
}
const importOldListData = async(lists: any[]) => {
  const allLists = await getAllLists()
  const failed: string[] = []
  for (const list of lists ?? []) {
    if (list?.id === LEGACY_DEFAULT_LIST_ID) continue
    try {
      const targetList = allLists.find(l => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList((list.list as any[]).map(m => toNewMusicInfo(m)))
      } else {
        const listInfo = {
          name: list.name,
          id: list.id,
          list: filterMusicList((list.list as any[]).map(m => toNewMusicInfo(m))),
          source: list.source,
          sourceListId: list.sourceListId,
          locationUpdateTime: list.locationUpdateTime ?? null,
        }
        allLists.push(listInfo as LX.List.UserListInfoFull)
      }
    } catch (err) {
      // 只记序号，避免对 any 取值触发 unsafe 规则；完整错误进日志便于排查
      failed.push(`第${failed.length + 1}项`)
      log.error(err instanceof Error ? err.message : String(err))
    }
  }
  // A05-003：原 allLists.shift()! 在过滤后为空时会解引用 undefined（运行期 TypeError）；
  // 且逐条 try/catch 把坏列表静默跳过，用户不知道备份数据有部分没导进来。
  if (failed.length) log.warn(`[backup] 导入时跳过 ${failed.length} 个异常列表：${failed.join(', ')}`)
  const loveList = allLists.find(l => l.id === LIST_IDS.LOVE)?.list ?? []
  const userList = allLists.filter(l => l.id !== LIST_IDS.LOVE)
  await overwriteListFull({ loveList, userList: userList as LX.List.UserListInfoFull[] })
}
const importNewListData = async(lists: Array<LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull>) => {
  const allLists = await getAllLists()
  const failed: string[] = []
  for (const list of lists ?? []) {
    if (list?.id === LEGACY_DEFAULT_LIST_ID) continue
    try {
      const targetList = allLists.find(l => l.id == list.id)
      if (targetList) {
        targetList.list = filterMusicList(list.list).map(m => fixNewMusicInfoQuality(m))
      } else {
        const data = {
          name: list.name,
          id: list.id,
          list: filterMusicList(list.list).map(m => fixNewMusicInfoQuality(m)),
          source: (list as LX.List.UserListInfoFull).source,
          sourceListId: (list as LX.List.UserListInfoFull).sourceListId,
          locationUpdateTime: (list as LX.List.UserListInfoFull).locationUpdateTime ?? null,
        }
        allLists.push(data as LX.List.UserListInfoFull)
      }
    } catch (err) {
      // 只记序号，避免对 any 取值触发 unsafe 规则；完整错误进日志便于排查
      failed.push(`第${failed.length + 1}项`)
      log.error(err instanceof Error ? err.message : String(err))
    }
  }
  // A05-003：原 allLists.shift()! 在过滤后为空时会解引用 undefined（运行期 TypeError）；
  // 且逐条 try/catch 把坏列表静默跳过，用户不知道备份数据有部分没导进来。
  if (failed.length) log.warn(`[backup] 导入时跳过 ${failed.length} 个异常列表：${failed.join(', ')}`)
  const loveList = allLists.find(l => l.id === LIST_IDS.LOVE)?.list ?? []
  const userList = allLists.filter(l => l.id !== LIST_IDS.LOVE)
  await overwriteListFull({ loveList, userList: userList as LX.List.UserListInfoFull[] })
}

/**
 * 导入单个列表
 * @param listData
 * @param position
 * @returns
 */
export const handleImportListPart = async(listData: LX.ConfigFile.MyListInfoPart['data'], position: number = listState.userList.length) => {
  if (listData.id === LEGACY_DEFAULT_LIST_ID) {
    log.warn('[backup] 试听列表已下线，忽略旧版试听列表片段导入')
    toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
    return
  }
  const targetList = listState.allList.find(l => l.id === listData.id)
  if (targetList) {
    const confirm = await confirmDialog({
      message: global.i18n.t('list_import_part_confirm', { importName: listData.name, localName: targetList.name }),
      cancelButtonText: global.i18n.t('list_import_part_button_cancel'),
      confirmButtonText: global.i18n.t('list_import_part_button_confirm'),
      bgClose: false,
    })
    if (confirm) {
      listData.name = targetList.name
      void overwriteList(listData).then(() => {
        toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
      }).catch((err) => {
        log.error(err)
        toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
      })
      return
    }
    listData.id += `__${Date.now()}`
  }
  const userList = listData as LX.List.UserListInfoFull
  void createList({
    name: userList.name,
    id: userList.id,
    list: userList.list,
    source: userList.source,
    sourceListId: userList.sourceListId,
    position: Math.max(position, -1),
  }).then(() => {
    toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
  }).catch((err) => {
    log.error(err)
    toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
  })
}

const showConfirm = async() => {
  return confirmDialog({
    message: global.i18n.t('list_import_part_confirm_tip'),
    cancelButtonText: global.i18n.t('dialog_cancel'),
    confirmButtonText: global.i18n.t('confirm_button_text'),
    bgClose: false,
  })
}
const importPlayList = async(path: string) => {
  let configData: any
  try {
    configData = await handleReadFile(path)
  } catch (error: any) {
    log.error(error.stack)
    throw error
  }

  switch (configData.type) {
    case 'defautlList': // 旧版试听列表备份已随功能下线停止导入
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      showImportTip(configData.type)
      break
    case 'playList':
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await importOldListData(configData.data)
      break
    case 'playList_v2':
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      await importNewListData(configData.data)
      break
    case 'allData':
      if (!await showConfirm()) return true
      // 兼容0.6.2及以前版本的列表数据：其中的试听列表（default）条目已随功能下线忽略
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      if (configData.playList) await importOldListData(configData.playList)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      else showImportTip(configData.type)
      break
    case 'allData_v2':
      if (!await showConfirm()) return true
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      if (configData.playList) await importNewListData(configData.playList)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      else showImportTip(configData.type)
      break
    case 'playListPart':
      configData.data.list = filterMusicList((configData.data as LX.ConfigFile.MyListInfoPart['data']).list.map(m => toNewMusicInfo(m)))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      void handleImportListPart(configData.data)
      return true
    case 'playListPart_v2':
      configData.data.list = filterMusicList((configData.data as LX.ConfigFile.MyListInfoPart['data']).list).map(m => fixNewMusicInfoQuality(m))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
      void handleImportListPart(configData.data)
      return true
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    default: showImportTip(configData.type)
  }
}

export const handleImportList = (path: string) => {
  logger.info('Backup', toLogText(path))
  toast(global.i18n.t('setting_backup_part_import_list_tip_unzip'))
  void importPlayList(path).then((skipTip) => {
    if (skipTip) return
    toast(global.i18n.t('setting_backup_part_import_list_tip_success'))
  }).catch((err) => {
    log.error(err)
    toast(global.i18n.t('setting_backup_part_import_list_tip_error'))
  })
}


const exportAllList = async(path: string) => {
  const data = JSON.parse(JSON.stringify({
    type: 'playList_v2',
    data: await getAllLists(),
  }))

  // A05-002：原实现 catch 吞错后正常返回，导致 handleExportList 的 .then 仍然弹「导出成功」，
  // 而 .catch 永远不会触发 —— 权限/磁盘满/路径不可写时用户看到成功但文件没落盘（静默失效 + 反向提示）。
  // 这里不再吞错，交给 handleExportList 的 .catch 弹失败 toast。
  await handleSaveFile(path + '/lx_list.lxmc', data)
}
export const handleExportList = (path: string) => {
  toast(global.i18n.t('setting_backup_part_export_list_tip_zip'))
  void exportAllList(path).then(() => {
    toast(global.i18n.t('setting_backup_part_export_list_tip_success'))
  }).catch((err: any) => {
    log.error(err.message)
    toast(global.i18n.t('setting_backup_part_export_list_tip_failed') + ': ' + (err.message as string))
  })
}
