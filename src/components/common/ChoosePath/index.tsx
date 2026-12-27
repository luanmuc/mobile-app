import { useState, useRef, forwardRef, useImperativeHandle } from 'react'
import { Platform } from 'react-native'
// import { StyleSheet, View, Text, StatusBar, ScrollView } from 'react-native'

// import { useGetter, useDispatch } from '@/store'
import List, { type ListType } from './List'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { toast, TEMP_FILE_PATH, checkStoragePermissions, requestStoragePermission, requestAllFilesAccessPermission, openAppDetailsPermissionSettings, confirmDialog } from '@/utils/tools'
import { useI18n } from '@/lang'
import { selectFile, unlink } from '@/utils/fs'
import { useUnmounted } from '@/utils/hooks'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'
import { updateSetting } from '@/core/common'

export interface ReadOptions {
  title: string
  isPersist?: boolean
  dirOnly?: boolean
  filter?: string[]
}
const initReadOptions = {}

interface ChoosePathProps {
  onConfirm: (path: string) => void
}

export interface ChoosePathType {
  show: (options: ReadOptions) => void
}

export default forwardRef<ChoosePathType, ChoosePathProps>(({
  onConfirm = () => {},
}: ChoosePathProps, ref) => {
  const t = useI18n()
  const listRef = useRef<ListType>(null)
  const confirmAlertRef = useRef<ConfirmAlertType>(null)
  const [deny, setDeny] = useState(false)
  const readOptions = useRef<ReadOptions>(initReadOptions as ReadOptions)
  const isUnmounted = useUnmounted()

  const handleOpenExternalStorage = async(options: ReadOptions) => {
    readOptions.current = options
    setDeny(false)
    const isGranted = await checkStoragePermissions()
    if (isGranted) {
      listRef.current?.show(options.title, '', options.dirOnly, options.filter)
      return
    }
    if (Platform.OS === 'android' && Number(Platform.Version) >= 30) {
      // Android 11+ 直接弹「所有文件访问」说明并直达系统设置页，返回后自动重查并继续选择
      const granted = await requestAllFilesAccessPermission()
      if (granted) {
        listRef.current?.show(options.title, '', options.dirOnly, options.filter)
      } else {
        toast(t('storage_permission_tip_disagree'), 'long')
      }
      return
    }
    confirmAlertRef.current?.setVisible(true)
  }

  useImperativeHandle(ref, () => ({
    show(options) {
      if (!settingState.setting['common.useSystemFileSelector'] || options.dirOnly) {
        // if (options.isPersist) {
        void handleOpenExternalStorage(options)
        // } else {
        //   void selectManagedFolder().then((dir) => {
        //     if (!dir || isUnmounted.current) return
        //     listRef.current?.show(options.title, dir.path, options.dirOnly, options.filter)
        //   })
        // }
      } else {
        void selectFile({
          extTypes: options.filter,
          toPath: TEMP_FILE_PATH,
        }).then((file) => {
          // console.log(file)
          if (!file || isUnmounted.current) return
          if (options.filter && !options.filter.some(ext => file.data.toLowerCase().endsWith('.' + ext))) {
            toast(t('storage_file_no_match'), 'long')
            void unlink(file.data)
            return
          }
          onConfirm(file.data)
        }).catch(err => {
          if (isUnmounted.current) return
          log.warn('open document failed: ' + err.message)
          void confirmDialog({
            message: t('storage_file_no_select_file_failed_tip'),
            bgClose: false,
          }).then((confirm) => {
            if (!confirm) {
              toast(t('disagree_tip'), 'long')
              return
            }
            updateSetting({ 'common.useSystemFileSelector': false })
            void handleOpenExternalStorage(options)
          })
        })
      }
    },
  }))

  const handleTipsCancel = () => {
    toast(t('disagree_tip'), 'long')
  }
  const handleTipsConfirm = async() => {
    if (deny) {
      confirmAlertRef.current?.setVisible(false)
      void openAppDetailsPermissionSettings()
      return
    }
    const result = await requestStoragePermission()
    if (result === true) {
      confirmAlertRef.current?.setVisible(false)
      listRef.current?.show(readOptions.current.title, '', readOptions.current.dirOnly, readOptions.current.filter)
      return
    }
    if (result == null) {
      // 永久拒绝：不隐藏弹窗，切换为「去设置」提示；原实现隐藏后没有重开导致无法继续
      setDeny(true)
      confirmAlertRef.current?.setVisible(true)
      return
    }
    confirmAlertRef.current?.setVisible(false)
    toast(t('storage_permission_tip_disagree'), 'long')
  }
  const onPathConfirm = (path: string) => {
    listRef.current?.hide()
    onConfirm(path)
  }

  return (
    <>
      <List ref={listRef} onConfirm={onPathConfirm} />
      <ConfirmAlert
        ref={confirmAlertRef}
        onCancel={handleTipsCancel}
        onConfirm={handleTipsConfirm}
        bgHide={false}
        closeBtn={false}
        showConfirm={true}
        cancelText={t('disagree')}
        confirmText={deny ? t('agree_to') : t('agree_go')}
        text={t(deny ? 'storage_permission_tip_disagree_ask_again' : 'storage_permission_tip_request')} />
    </>
  )
})
