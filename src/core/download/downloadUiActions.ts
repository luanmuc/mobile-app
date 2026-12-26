import { Platform, Linking, Share } from 'react-native'
import { LIST_IDS } from '@/config/constant'
import downloadActions from '@/store/download/action'
import downloadState from '@/store/download/state'
import { playList } from '@/core/player/player'
import { existsFile } from '@/utils/fs'
import { toast } from '@/utils/tools'
import { openFileInFileManager, shareFile as nativeShareFile } from '@/utils/nativeModules/utils'
import { save } from './downloadStorage'

/**
 * 清空所有已完成的任务
 */
export const clearCompleted = async() => {
  const newList = downloadState.list.filter(t => !t.isComplate)
  // 只清列表、不删文件：入口文案是「清空已完成」，用户不会预期已下载的歌曲被删掉。
  // 真要连文件删，走 removeDownload（删除单个任务会同时删文件）。
  downloadActions.setList(newList)
  save()
  toast(global.i18n.t('toast_cleared_finished'))
}

/**
 * 移动任务顺序（上移/下移）：只在未完成的活跃任务段内交换，不跨越已完成任务
 */
export const moveTask = async(taskId: string, direction: 'up' | 'down') => {
  const list = [...downloadState.list]
  const active = list.filter(t => !t.isComplate)
  const activeIndex = active.findIndex(t => t.id === taskId)
  if (activeIndex < 0) return
  const targetActiveIndex = direction === 'up' ? activeIndex - 1 : activeIndex + 1
  if (targetActiveIndex < 0 || targetActiveIndex >= active.length) return
  ;[active[activeIndex], active[targetActiveIndex]] = [active[targetActiveIndex], active[activeIndex]]
  // 按原列表中未完成任务的槽位回填新顺序，已完成任务位置保持不变
  let cursor = 0
  const reordered = list.map(t => t.isComplate ? t : active[cursor++])
  downloadActions.setList(reordered)
  save()
}

/**
 * 播放已下载的歌曲
 */
export const playDownload = async(index: number) => {
  const completedList = downloadState.list.filter(t => t.isComplate)
  const task = completedList[index]
  if (!task?.metadata.filePath) return
  try {
    // 播放下载列表：getList('download') 返回已完成任务（ListItem 结构），
    // 播放器会通过 'progress' in musicInfo 走本地文件播放分支
    await playList(LIST_IDS.DOWNLOAD, index)
  } catch (e) {
    toast(global.i18n.t('toast_play_failed'))
  }
}

/**
 * 打开已下载的文件
 */
export const openDownloadedFile = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || !task.isComplate || !task.metadata.filePath) {
    toast(global.i18n.t('toast_file_not_exist'))
    return
  }
  try {
    const exists = await existsFile(task.metadata.filePath)
    if (!exists) {
      toast(global.i18n.t('toast_file_deleted'))
      return
    }
    if (Platform.OS === 'android') {
      // Android：原生 Intent 跳转系统文件管理器，并定位到该文件
      await openFileInFileManager(task.metadata.filePath)
    } else {
      await Linking.openURL(`file://${task.metadata.filePath}`)
    }
  } catch (e) {
    toast(global.i18n.t('toast_cannot_open_file'))
  }
}

/**
 * 分享已下载的文件
 */
export const shareDownloadedFile = async(taskId: string) => {
  const task = downloadState.list.find(t => t.id === taskId)
  if (!task || !task.isComplate || !task.metadata.filePath) {
    toast(global.i18n.t('toast_file_not_exist'))
    return
  }
  try {
    const exists = await existsFile(task.metadata.filePath)
    if (!exists) {
      toast(global.i18n.t('toast_file_deleted'))
      return
    }
    if (Platform.OS === 'android') {
      // Android：原生 FileProvider 分享文件（Share.share 的 url 字段安卓不支持）
      await nativeShareFile(task.metadata.filePath, global.i18n.t('dl_share_title'), task.metadata.musicInfo.name)
    } else {
      await Share.share({
        url: `file://${task.metadata.filePath}`,
        title: task.metadata.musicInfo.name,
      })
    }
  } catch (e) {
    toast(global.i18n.t('toast_share_failed'))
  }
}
