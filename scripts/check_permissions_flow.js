#!/usr/bin/env node
/**
 * 权限流程回归门禁（静态断言）：
 * - 首次启动权限不再叠在协议/激活弹窗上，暂不选择持久化，不再申请未使用的媒体权限
 * - Android 11+「所有文件访问」、安装未知应用、相机权限都有直达设置页 / 返回重查 / 可跳过路径
 * - 下载、导出/选目录、本地扫描、清缓存、电池优化提示口径一致
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const exists = rel => fs.existsSync(path.join(ROOT, rel))

let pass = 0
let fail = 0
const check = (id, ok, message) => {
  if (ok) {
    pass++
    console.log(`  ✓ ${id} ${message}`)
  } else {
    fail++
    console.error(`  ✗ ${id} ${message}`)
  }
}

const manifest = read('android/app/src/main/AndroidManifest.xml')
const utilsJava = read('android/app/src/main/java/cn/toside/music/mobile/utils/UtilsModule.java')
const nativeUtils = read('src/utils/nativeModules/utils.ts')
const tools = read('src/utils/tools.ts')
const appTs = read('src/app.ts')
const initIndex = read('src/core/init/index.ts')
const pactModal = read('src/navigation/components/PactModal.tsx')
const licenseModal = read('src/navigation/components/LicenseModal.tsx')
const dataInit = read('src/core/init/dataInit.ts')
const downloadFs = read('src/core/download/downloadFs.ts')
const downloadSettings = read('src/screens/Home/Views/Download/Settings.tsx')
const choosePath = read('src/components/common/ChoosePath/index.tsx')
const listAction = read('src/screens/Home/Views/Mylist/MyList/listAction.ts')
const versionJs = read('src/utils/version.js')
const cleanCache = read('src/screens/Home/Views/Setting/settings/CleanCache.tsx')
const constantTs = read('src/config/constant.ts')

const manifestNoMedia = !/<uses-permission[^>]+android:name="android\.permission\.READ_MEDIA_(AUDIO|IMAGES|VIDEO)"/.test(manifest)
const manifestCorePerms = [
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.CAMERA',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
].every(p => manifest.includes(`android:name="${p}"`))
check('PRM1', manifestNoMedia && manifestCorePerms, 'Manifest 保留必要权限，移除未使用的 READ_MEDIA_AUDIO/IMAGES/VIDEO')

const javaSettings = [
  'ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION',
  'ACTION_MANAGE_UNKNOWN_APP_SOURCES',
  'ACTION_APPLICATION_DETAILS_SETTINGS',
  'canRequestPackageInstalls',
  'openAllFilesPermissionSettings',
  'openUnknownAppSourcesSettings',
  'startAppDetailsSettings',
].every(s => utilsJava.includes(s))
check('PRM2', javaSettings, '原生 UtilsModule 提供所有文件/安装未知应用/应用详情设置页直达与查询')

const nativeWrappers = [
  'openAppDetailsSettings',
  'openAllFilesPermissionSettings',
  'canRequestPackageInstalls',
  'openUnknownAppSourcesSettings',
].every(s => nativeUtils.includes(`export const ${s}`))
check('PRM3', nativeWrappers, 'nativeModules/utils 暴露安全异步权限设置桥接方法')

const noOldStartup = !/setTimeout\(async\(\) => \{[\s\S]*?requestStoragePermission/.test(appTs) &&
  !appTs.includes('PermissionsAndroid') &&
  !appTs.includes('READ_MEDIA_AUDIO')
check('PRM4', noOldStartup, 'app.ts 移除固定 3 秒首启权限弹窗与 Android 13 媒体权限申请')

const startupSkip = constantTs.includes("startupPermissionTip: '@startup_permission_tip'") &&
  tools.includes('startupPermissionRequesting') &&
  tools.includes('requestStartupPermissions') &&
  tools.includes('storageDataPrefix.startupPermissionTip') &&
  tools.includes('Number(Platform.Version) >= 30') &&
  tools.includes('permission_not_now')
check('PRM5', startupSkip, '首启存储权限仅 Android 10- 且只问一次（持久化跳过键、防重入）')

const startupGated = initIndex.includes('requestStartupPermissions') &&
  pactModal.includes('requestStartupPermissions') &&
  licenseModal.includes('requestStartupPermissions') &&
  initIndex.includes('if (!unlocked)') &&
  pactModal.includes('if (!unlocked)')
check('PRM6', startupGated, '首启权限只在协议已同意且授权已解锁后触发，激活成功后也会触发')

const settingsReturn = tools.includes('waitForAppSettingsReturn') &&
  tools.includes("AppState.addEventListener('change'") &&
  tools.includes('openAllFilesPermissionSettings') &&
  tools.includes('isExternalStorageManager().catch') &&
  tools.includes('openUnknownAppSourcesSettings') &&
  tools.includes('canRequestPackageInstalls().catch')
check('PRM7', settingsReturn, '所有文件访问/安装未知应用均直达设置页，返回前台自动重查并继续')

const batteryMigration = dataInit.includes('LEGACY_BATTERY_TIP_HIDDEN_KEY') &&
  dataInit.includes('removeData(storageDataPrefix.ignoringBatteryOptimizationTipEnable)') &&
  dataInit.includes('removeData(LEGACY_BATTERY_TIP_HIDDEN_KEY)') &&
  !dataInit.includes('saveData(LEGACY_BATTERY_TIP_HIDDEN_KEY') &&
  !dataInit.includes('saveData(storageDataPrefix.ignoringBatteryOptimizationTipEnable')
check('PRM8', batteryMigration, '移除首启自动隐藏电池优化提示，并迁移清理旧隐藏标记')

const downloadFsOk = downloadFs.includes('ensurePublicStoragePermission') &&
  downloadFs.includes('requestStoragePermission()') &&
  downloadFs.includes('customDir.startsWith(\'/storage/\')') &&
  downloadFs.includes('showPermissionSettingsDialog') &&
  !downloadFs.includes('Linking.openSettings') &&
  !downloadFs.includes('promptAllFilesPermission')
check('PRM9', downloadFsOk, '公共下载目录/自定义 /storage 路径统一走权限口径，永久拒绝可直达设置页')

const choosePathOk = choosePath.includes('requestAllFilesAccessPermission') &&
  choosePath.includes('openAppDetailsPermissionSettings') &&
  choosePath.includes('showConfirm={true}') &&
  choosePath.includes('confirmText={deny ? t(\'agree_to\') : t(\'agree_go\')}') &&
  !choosePath.includes('showConfirm={!deny}')
check('PRM10', choosePathOk, 'ChoosePath Android 11+ 直弹所有文件访问引导，永久拒绝后弹窗保持并可去设置')

const downloadSettingsOk = downloadSettings.includes('requestAllFilesAccessPermission') &&
  downloadSettings.includes('requestStoragePermission') &&
  downloadSettings.includes('showPermissionSettingsDialog') &&
  downloadSettings.includes('value.includes(\'/storage/\')')
check('PRM11', downloadSettingsOk, '下载设置保存公共目录前先完成权限预检（私有目录免权限）')

const listActionOk = listAction.includes('dir.startsWith(\'/storage/\')') &&
  listAction.includes('checkStoragePermissions') &&
  listAction.includes('requestStoragePermission') &&
  listAction.includes('showPermissionSettingsDialog')
check('PRM12', listActionOk, '扫描本地下载目录前校验/申请公共存储权限，私有目录直接扫描')

const cameraOk = licenseModal.includes('cameraDenied') &&
  licenseModal.includes('openAppDetailsPermissionSettings') &&
  licenseModal.includes('去系统设置授权相机') &&
  licenseModal.includes('E_PERMISSION_DENIED')
check('PRM13', cameraOk, '扫码被拒相机权限时给出直达系统设置按钮，同时保留粘贴激活码跳过路径')

const versionOk = versionJs.includes('requestUnknownAppSourcesPermission') &&
  versionJs.indexOf('requestUnknownAppSourcesPermission') < versionJs.indexOf('await installApk(')
check('PRM14', versionOk, '安装更新前检查安装未知应用权限，授权返回后自动继续 installApk')

const cleanCacheResetOk = cleanCache.includes('resetStartupPermissionTip') &&
  cleanCache.includes('resetNotificationPermissionCheck') &&
  cleanCache.includes('resetIgnoringBatteryOptimizationCheck') &&
  (cleanCache.match(/resetStartupPermissionTip\(\)/g) || []).length >= 2 &&
  (cleanCache.match(/resetNotificationPermissionCheck\(\)/g) || []).length >= 2 &&
  (cleanCache.match(/resetIgnoringBatteryOptimizationCheck\(\)/g) || []).length >= 2
check('PRM15', cleanCacheResetOk && !exists('src/screens/Home/Views/Setting/settings/Other/ResourceCache.tsx'), '活跃清缓存页（一键全部+资源缓存）同时重置启动权限/通知/电池优化提醒，且不再校验旧 ResourceCache')

let i18nOk = true
const langFiles = ['src/lang/zh-cn.json', 'src/lang/en-us.json', 'src/lang/zh-tw.json']
const requiredKeys = [
  'permission_not_now',
  'permission_open_settings_title',
  'permission_open_settings_msg',
  'permission_storage_title',
  'permission_storage_msg',
  'version_install_permission_title',
  'version_install_permission_msg',
]
const counts = []
for (const rel of langFiles) {
  if (!exists(rel)) { i18nOk = false; continue }
  const data = JSON.parse(read(rel))
  counts.push(Object.keys(data).length)
  if (!requiredKeys.every(k => typeof data[k] === 'string' && data[k].length > 0)) i18nOk = false
  const allFiles = data.dl_alert_all_files_msg || ''
  if (!allFiles.includes('所有') && !allFiles.includes('all files') && !allFiles.includes('所有檔案')) i18nOk = false
  if (!/自动继续|continue automatically|自動繼續/.test(allFiles)) i18nOk = false
}
if (new Set(counts).size !== 1) i18nOk = false
check('PRM16', i18nOk, `三语权限文案齐全且键数一致（${counts.join('/')}）`)

console.log(`\n===== 权限流程：${pass} 通过 / ${fail} 失败 =====`)
process.exit(fail ? 1 : 0)
