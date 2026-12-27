import { AppState, NativeEventEmitter, NativeModules } from 'react-native'

const { UtilsModule } = NativeModules

export const exitApp = UtilsModule.exitApp

export const getSupportedAbis = UtilsModule.getSupportedAbis

export const installApk = (filePath: string, fileProviderAuthority: string) => UtilsModule.installApk(filePath, fileProviderAuthority)


export const screenkeepAwake = () => {
  if (global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = true
  UtilsModule.screenkeepAwake()
}
export const screenUnkeepAwake = () => {
  // console.log('screenUnkeepAwake')
  if (!global.lx.isScreenKeepAwake) return
  global.lx.isScreenKeepAwake = false
  UtilsModule.screenUnkeepAwake()
}

export const getWIFIIPV4Address = UtilsModule.getWIFIIPV4Address as () => Promise<string>

export const getDeviceName = async(): Promise<string> => {
  return UtilsModule.getDeviceName().then((deviceName: string) => deviceName || 'Unknown')
}

export const isNotificationsEnabled = UtilsModule.isNotificationsEnabled as () => Promise<boolean>
// Android 11+ 判断"所有文件访问"权限；Android 10- 判断普通存储写权限（日志公共目录写入前置条件）
export const isExternalStorageManager = UtilsModule.isExternalStorageManager as () => Promise<boolean>
// 权限设置页直达（不可用时原生回退应用详情页；方法缺失时返回 false）
export const openAppDetailsSettings = async(): Promise<boolean> => {
  if (typeof UtilsModule.openAppDetailsSettings !== 'function') return false
  try { return !!(await UtilsModule.openAppDetailsSettings()) } catch { return false }
}
export const openAllFilesPermissionSettings = async(): Promise<boolean> => {
  if (typeof UtilsModule.openAllFilesPermissionSettings !== 'function') return false
  try { return !!(await UtilsModule.openAllFilesPermissionSettings()) } catch { return false }
}
export const canRequestPackageInstalls = async(): Promise<boolean> => {
  if (typeof UtilsModule.canRequestPackageInstalls !== 'function') return true
  try { return !!(await UtilsModule.canRequestPackageInstalls()) } catch { return true }
}
export const openUnknownAppSourcesSettings = async(): Promise<boolean> => {
  if (typeof UtilsModule.openUnknownAppSourcesSettings !== 'function') return false
  try { return !!(await UtilsModule.openUnknownAppSourcesSettings()) } catch { return false }
}
// 下载空间检查：按目标目录所在卷查询可用字节数（SD 卡/自定义目录）；不可用时返回 null
const getFreeSpaceNative = UtilsModule.getFreeSpace as ((path: string) => Promise<number | null>) | undefined
export const getFreeSpace = async(path: string): Promise<number | null> => {
  if (typeof getFreeSpaceNative !== 'function') return null
  try {
    return (await getFreeSpaceNative(path)) ?? null
  } catch {
    return null
  }
}
// 离线授权用：ANDROID_ID（按「签名+用户+设备」派生，8.0+）与 APK 签名证书 SHA-256；不可用时返回 null
export const getAndroidId = async(): Promise<string | null> => {
  try {
    return (await UtilsModule.getAndroidId()) ?? null
  } catch {
    return null
  }
}
// 离线授权扫码：打开系统相机扫二维码，返回扫到的文本（取消/无权限时 reject 带 code）
export const scanQrCode = async(): Promise<string> => {
  if (typeof UtilsModule.scanQrCode !== 'function') {
    throw Object.assign(new Error('当前平台不支持扫码'), { code: 'E_UNSUPPORTED' })
  }
  return UtilsModule.scanQrCode()
}
export const getAppSignatureSha256 = async(): Promise<string | null> => {
  try {
    return (await UtilsModule.getAppSignatureSha256()) ?? null
  } catch {
    return null
  }
}

export const requestNotificationPermission = async() => new Promise<boolean>((resolve) => {
  let subscription = AppState.addEventListener('change', (state) => {
    if (state != 'active') return
    subscription.remove()
    setTimeout(() => {
      void isNotificationsEnabled().then(resolve)
    }, 1000)
  })
  // A08-018：上游原样缺 catch —— native 调用 reject 时 Promise 永不 resolve
  // （返回前台后的检查也不再执行），AppState 订阅句柄永久泄漏。
  UtilsModule.openNotificationPermissionActivity().then((result: boolean) => {
    if (result) return
    subscription.remove()
    resolve(false)
  }).catch(() => {
    subscription.remove()
    resolve(false)
  })
})

export const shareText = async(shareTitle: string, title: string, text: string): Promise<void> => {
  UtilsModule.shareText(shareTitle, title, text)
}

export const shareFile = async(filePath: string, shareTitle: string, title: string): Promise<void> =>
  UtilsModule.shareFile(filePath, 'com.luanmuc.lxmusic.provider', shareTitle, title)

export const openFileInFileManager = async(filePath: string): Promise<boolean> =>
  UtilsModule.openFileInFileManager(filePath, 'com.luanmuc.lxmusic.provider')

export const getSystemLocales = async(): Promise<string> => {
  return UtilsModule.getSystemLocales()
}

export const onScreenStateChange = (handler: (state: 'ON' | 'OFF') => void): () => void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-state', event => {
    handler(event.state as 'ON' | 'OFF')
  })

  return () => {
    eventListener.remove()
  }
}

export const getWindowSize = async(): Promise<{ width: number, height: number }> => {
  return UtilsModule.getWindowSize()
}

export const onWindowSizeChange = (handler: (size: { width: number, height: number }) => void): () => void => {
  UtilsModule.listenWindowSizeChanged()
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const eventEmitter = new NativeEventEmitter(UtilsModule)
  const eventListener = eventEmitter.addListener('screen-size-changed', event => {
    handler(event as { width: number, height: number })
  })

  return () => {
    eventListener.remove()
  }
}

export const isIgnoringBatteryOptimization = async(): Promise<boolean> => {
  return UtilsModule.isIgnoringBatteryOptimization()
}

export const requestIgnoreBatteryOptimization = async() => new Promise<boolean>((resolve) => {
  let subscription = AppState.addEventListener('change', (state) => {
    if (state != 'active') return
    subscription.remove()
    setTimeout(() => {
      void isIgnoringBatteryOptimization().then(resolve)
    }, 1000)
  })
  // A08-018：同 requestNotificationPermission，缺 catch 会导致 Promise 悬挂 + 订阅泄漏。
  UtilsModule.requestIgnoreBatteryOptimization().then((result: boolean) => {
    if (result) return
    subscription.remove()
    resolve(false)
  }).catch(() => {
    subscription.remove()
    resolve(false)
  })
})

/**
 * 下载完成后写入音频标签（借鉴 Spotube 写元数据）
 * @param filePath 音频文件路径
 * @param title 标题
 * @param artist 歌手
 * @param album 专辑（可为空）
 * @param coverPath 本地封面图路径（可为空，为空则只写文本标签）
 */
export const writeAudioTag = async(filePath: string, title: string, artist: string, album: string, coverPath?: string): Promise<boolean> =>
  UtilsModule.writeAudioTag(filePath, title, artist, album, coverPath ?? '')
