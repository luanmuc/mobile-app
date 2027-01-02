import { downloadNewVersion, getVersionInfo } from '@/utils/version'
import versionActions from '@/store/version/action'
import versionState, { type InitState } from '@/store/version/state'
import { getIgnoreVersion, getIgnoreVersionFailTipTime, saveIgnoreVersion, saveIgnoreVersionFailTipTime } from '@/utils/data'
import { showVersionModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'
import { toast } from '@/utils/tools'
import { raceWithTimeout } from '@/core/music/timeout'
import { logger, toLogText } from '@/utils/logger'
import { isUpgradeAllowed, refreshUpgradePolicy } from '@/core/license/upgrade'

// 检查更新的总超时：30 秒内未完成视为失败，避免网络异常时无限卡在「检查更新中」
const VERSION_CHECK_TIMEOUT_MS = 30_000

// 版本比较（支持构建序号）：如 "1.9.1" 与 "1.9.1-b8" 比较时，主版本相同则比 b 序号
// compareVer 会把 "1.9.1-b8" 的 -b8 当作负值导致误判为更旧，这里专门处理
const compareVerWithBuild = (currentVer: string, targetVer: string): -1 | 0 | 1 => {
  const parse = (s: string) => {
    const [main, build] = s.split('-')
    const nums = (main || '').split('.').map(n => Number.parseInt(n, 10) || 0)
    const buildNum = build ? (Number.parseInt(build.replace(/[^0-9]/g, ''), 10) || 0) : 0
    return { nums, buildNum }
  }
  const c = parse(currentVer)
  const t = parse(targetVer)
  const len = Math.max(c.nums.length, t.nums.length)
  for (let i = 0; i < len; i++) {
    const cn = c.nums[i] || 0
    const tn = t.nums[i] || 0
    if (cn > tn) return 1
    if (cn < tn) return -1
  }
  if (c.buildNum > t.buildNum) return 1
  if (c.buildNum < t.buildNum) return -1
  return 0
}

export const showModal = () => {
  if (versionState.showModal) return
  versionActions.setVisibleModal(true)
  showVersionModal()
}

export const hideModal = (componentId: string) => {
  if (!versionState.showModal) return
  versionActions.setVisibleModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkUpdate = async() => {
  versionActions.setVersionInfo({ status: 'checking' })
  let versionInfo: InitState['versionInfo'] = { ...versionState.versionInfo }
  try {
    // 总超时兜底：30 秒内未完成视为失败，避免网络异常时无限卡在"检查更新中"
    // 同时刷新签名升级策略（失败沿用本地已验签缓存；无缓存按默认拒绝）
    const [{ version, desc, history }] = await Promise.all([
      raceWithTimeout(getVersionInfo(), VERSION_CHECK_TIMEOUT_MS, { message: 'timeout' }),
      refreshUpgradePolicy(),
    ])
    versionInfo.newVersion = {
      version,
      desc,
      history,
    }
  } catch (err) {
    versionInfo.newVersion = {
      version: '0.0.0',
      desc: '',
      history: [],
    }
  }
  // const versionInfo = {
  //   version: '1.9.0',
  //   desc: '- 更新xxx\n- 修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达',
  //   history: [{ version: '1.8.0', desc: '- 更新xxx22\n- 修复xxx22' }, { version: '1.7.0', desc: '- 更新xxx22\n- 修复xxx22' }],
  // }
  versionInfo.isLatest = false
  if (versionInfo.newVersion.version == '0.0.0') {
    versionInfo.isUnknown = true
    versionInfo.status = 'error'
  } else {
    versionInfo.status = 'idle'
    versionInfo.isUnknown = false
    // 用真实构建版本（process.versions.app，含 b 序号）比较，避免 1.9.1 恒小于 1.9.1-bN 导致永远提示更新
    if (compareVerWithBuild(process.versions.app, versionInfo.newVersion.version) != -1) {
      versionInfo.isLatest = true
    } else {
      // 升级与激活码绑定：未激活/已吊销/不在默认列表或该版本白名单的设备不提示、不下载
      const gate = await isUpgradeAllowed(versionInfo.newVersion.version)
      if (!gate.allowed) {
        logger.info('license', `新版本 ${versionInfo.newVersion.version} 未授权给当前设备（${gate.policy}），按已是最新处理`)
        versionInfo.isLatest = true
        versionInfo.newVersion = {
          version: process.versions.app,
          desc: '',
          history: [],
        }
      }
    }
  }

  versionActions.setVersionInfo(versionInfo)

  if (!versionInfo.isLatest) {
    if (versionInfo.isUnknown) {
      const time = await getIgnoreVersionFailTipTime()
      if (Date.now() - time < 7 * 86400000) return
      saveIgnoreVersionFailTipTime(Date.now())
      toast(global.i18n.t('version_tip_unknown'))
    } else if (versionInfo.newVersion.version != await getIgnoreVersion()) {
      showModal()
    }
  }
  // console.log(compareVer(process.versions.app, versionInfo.version))
  // console.log(process.versions.app, versionInfo.version)
}

export const downloadUpdate = async() => {
  const version = versionState.versionInfo.newVersion?.version
  if (!version) return
  // 下载前按最新授权与策略再判定一次，防止检查后授权被吊销/移出默认列表
  const gate = await isUpgradeAllowed(version)
  if (!gate.allowed) {
    logger.warn('license', `拒绝下载版本 ${version}：当前设备未获升级授权（${gate.policy}）`)
    versionActions.setVersionInfo({
      status: 'idle',
      isLatest: true,
      newVersion: { version: process.versions.app, desc: '', history: [] },
    })
    return
  }
  versionActions.setVersionInfo({ status: 'downloading' })
  versionActions.setProgress({ total: 0, current: 0 })

  downloadNewVersion(version, (total: number, current: number) => {
    // console.log(total, current)
    versionActions.setProgress({ total, current })
  }).then(() => {
    versionActions.setVersionInfo({ status: 'downloaded' })
  }).catch((err) => {
    if (String((err as Error)?.message ?? err).includes('upgrade_not_authorized')) {
      versionActions.setVersionInfo({
        status: 'idle',
        isLatest: true,
        newVersion: { version: process.versions.app, desc: '', history: [] },
      })
    } else {
      versionActions.setVersionInfo({ status: 'error' })
    }
    logger.warn('Update', 'downloadUpdate failed: ' + toLogText(err))
  })
}


export const setIgnoreVersion = (version: InitState['ignoreVersion']) => {
  versionActions.setIgnoreVersion(version)
  saveIgnoreVersion(version)
}
