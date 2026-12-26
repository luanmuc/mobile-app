import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import downloadActions from '@/store/download/action'
import downloadState from '@/store/download/state'
import { toast } from '@/utils/tools'

export const DOWNLOAD_STORAGE_KEY = storageDataPrefix.downloadList

export const stripStatusText = (item: LX.Download.ListItem): LX.Download.ListItem => {
  // statusText 是旧版持久化字段；新版 UI 以 statusKey 为准。落盘前剥离，
  // 避免切到英文/繁体后旧中文从存储里漏到界面。
  const copy: Partial<LX.Download.ListItem> = { ...item }
  delete copy.statusText
  return copy as LX.Download.ListItem
}

export const clearPartPath = (metadata: LX.Download.ListItem['metadata']): LX.Download.ListItem['metadata'] => {
  if (!metadata.partPath) return metadata
  const copy = { ...metadata }
  delete copy.partPath
  return copy
}

export const save = () => {
  void saveData(DOWNLOAD_STORAGE_KEY, downloadState.list.map(stripStatusText))
}

export const updateItem = (item: LX.Download.ListItem) => {
  downloadActions.updateItem(item)
}

// 失败原因按当前语言渲染（旧版把中文直接写进存储，切换语言后会残留中文）
export const getFailReasonText = (reason: LX.Download.DownloadErrorReason): string => {
  switch (reason) {
    case 'network': return global.i18n.t('dl_fail_network')
    case 'cellular': return global.i18n.t('dl_fail_cellular')
    case 'noSource': return global.i18n.t('dl_fail_noSource')
    case 'noWrite': return global.i18n.t('dl_fail_noWrite')
    case 'noSpace': return global.i18n.t('dl_fail_noSpace')
    case 'license': return global.i18n.t('dl_fail_license')
    default: return global.i18n.t('dl_fail_unknown')
  }
}

export const failTask = (task: LX.Download.ListItem, err: any, failReason: LX.Download.DownloadErrorReason = 'unknown') => {
  // error 只存原始信息（HTTP 码 / 异常文本），中文部分交给 UI 按语言渲染，
  // 否则切到英文/繁体后这条失败原因仍然是简体
  const errMsg = (err as Error)?.message ?? ''
  const current = downloadState.list.find(t => t.id === task.id) ?? task
  updateItem({
    ...current,
    status: 'error',
    statusText: global.i18n.t('dl_status_error'),
    statusKey: 'dl_status_error',
    statusParams: undefined,
    error: errMsg,
    errorCode: failReason,
    speed: '',
    metadata: clearPartPath(current.metadata),
  })
  save()
  // 下载失败立即提示原因（含"权限/链接/空间/授权"等具体原因），避免只显示"重试"让用户无从下手
  const reasonText = getFailReasonText(failReason)
  const status = global.i18n.t('dl_status_error')
  toast(errMsg ? global.i18n.t('dl_error_status_detail', { status, reason: reasonText, detail: errMsg }) : global.i18n.t('dl_error_status', { status, reason: reasonText }), 'long')
}
