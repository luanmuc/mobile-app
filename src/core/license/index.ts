/**
 * 离线授权（激活码）系统 —— App 侧胶水层
 *
 * 纯逻辑在 ./verify.ts（Node 侧工具与自测共用同一口径），这里只做：
 * 设备码原料采集、AsyncStorage 落库、吊销清单拉取、门禁判定、激活后热加载。
 *
 * 设计约束（与用户对齐）：
 * 1) 不建服务器：ed25519 私钥只在发布者本机，公钥内嵌 APK，离线验签。
 * 2) 绑定设备 + 永久有效（exp=0）。
 * 3) 可撤销：签名吊销清单 revoked.json 托管在 GitHub raw（静态文件），启动异步拉取。
 *
 * 边界（别误以为能防住什么）：客户端校验天生可绕（改包/Hook）。这里防的是
 * "把 APK 转手给别人直接用"，真正的强约束只能来自服务端，本方案刻意不上服务端。
 */
import { sha256 } from '@noble/hashes/sha256'

import { getData, saveData, removeData } from '@/plugins/storage'
import { logger } from '@/utils/logger'

import { LICENSE_PUBLIC_KEY_HEX, REVOKE_LIST_URL } from './pubkey'
import {
  bytesToHex,
  deriveDeviceCode,
  formatDeviceCode,
  normalizeDeviceCode,
  utf8ToBytes,
} from './codec'
import {
  buildFallbackDeviceMaterial,
  buildStableDeviceMaterial,
  isRevokedBy,
  nowSec,
  parseLicenseText,
  parseRevokeList,
  shouldApplyRevoke,
  type LicensePayload,
  type RevokeList,
} from './verify'

export type { LicensePayload, RevokeList } from './verify'
export { isLicenseCodeText, normalizeLicenseScanText } from './codec'

export interface LicenseRecord {
  text: string
  payload: LicensePayload
  activatedAt: number
}

export interface LicenseStatus {
  activated: boolean
  deviceCode: string
  /** 本机系统设备名（厂商 + 型号，如 Xiaomi 23127PN0CC），用于发布者登记/按设备名吊销 */
  deviceName: string
  payload: LicensePayload | null
  /** 是否被吊销 */
  revoked: boolean
  revokeSeq: number
  /** 吊销清单最近一次成功校验的时间戳（毫秒），0 = 从未成功 */
  revokeUpdatedAt: number
}

export type ActivateResult = { ok: true } | { ok: false, error: string }

const LICENSE_KEY = '@license_v1'
const REVOKE_KEY = '@license_revoked_v1'
const INSTALL_ID_KEY = '@license_install_id'

// 用单一 holder 持有内存缓存：避免多处 `let` 在 await 之后被并发赋值（也避开 require-atomic-updates
// 把「读-改-写」误判成竞态）。这里语义上就是「进程内一次缓存」，串行覆盖是预期行为。
const cache: {
  deviceCode: string | null
  record: LicenseRecord | null | undefined
  revoke: { list: RevokeList | null, checkedAt: number } | undefined
} = { deviceCode: null, record: undefined, revoke: undefined }
// 设备标识/设备码/安装号的单飞 Promise：冷启动时启动门禁、授权弹窗 reload/refreshRevocation 可能同时调用，
// 若各跑一遍 getInstallId 会各自生成随机安装号并互相覆盖，拿到两个不同设备码。
let identityPromise: Promise<{ androidId: string, sigSha: string }> | null = null
let deviceCodePromise: Promise<string> | null = null
let installIdPromise: Promise<string> | null = null
let deviceNamePromise: Promise<string> | null = null

const randomInstallId = (): string => {
  const bytes = new Uint8Array(16)
  const cryptoObj = (globalThis as any)?.crypto
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes)
  } else {
    // 只是让设备码不可被随手推算，不是密钥材料；无随机源时用时间+Math.random 凑够熵
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    const t = Date.now()
    for (let i = 0; i < 8; i++) bytes[i] ^= (t >> (i * 8)) & 0xff
  }
  return bytesToHex(bytes)
}

const readInstallId = async(): Promise<string | null> => {
  try {
    const id = await getData<string>(INSTALL_ID_KEY)
    return typeof id === 'string' && id.length >= 16 ? id : null
  } catch {
    return null
  }
}

/** 仅原生稳定标识缺失时兜底：沿用旧版首次安装随机号并持久化 */
const getInstallId = async(): Promise<string> => {
  if (installIdPromise) return installIdPromise
  const promise = (async(): Promise<string> => {
    let id = await readInstallId()
    if (!id) {
      id = randomInstallId()
      await saveData(INSTALL_ID_KEY, id)
    }
    return id
  })()
  installIdPromise = promise
  try {
    return await promise
  } catch (e) {
    if (installIdPromise === promise) installIdPromise = null
    throw e
  }
}

const getDeviceIdentity = async(): Promise<{ androidId: string, sigSha: string }> => {
  if (identityPromise) return identityPromise
  const promise = (async(): Promise<{ androidId: string, sigSha: string }> => {
    let androidId = ''
    let sigSha = ''
    try {
      const utils = await import('@/utils/nativeModules/utils')
      androidId = (await utils.getAndroidId()) ?? ''
      sigSha = (await utils.getAppSignatureSha256()) ?? ''
    } catch (e) {
      logger.warn('license', `读取设备标识失败: ${(e as Error)?.message ?? e}`)
    }
    return { androidId, sigSha }
  })()
  identityPromise = promise
  try {
    return await promise
  } catch (e) {
    if (identityPromise === promise) identityPromise = null
    throw e
  }
}

/** 设备码（R173 稳定版）：ANDROID_ID + APK 签名证书 SHA-256 → sha256 → Base32(16)。
 *  不再掺首次安装随机号：清除软件数据/同签名重装后设备码不变，重新粘贴同一激活码即可，无需重签。
 *  原生标识缺失时回退旧版随机安装号方案，避免把不同设备算成同一设备码。 */
export const getDeviceCode = async(): Promise<string> => {
  if (cache.deviceCode) return cache.deviceCode
  if (deviceCodePromise) return deviceCodePromise
  const promise = (async(): Promise<string> => {
    const { androidId, sigSha } = await getDeviceIdentity()
    let material: string
    if (androidId && sigSha) {
      material = buildStableDeviceMaterial(androidId, sigSha)
    } else {
      const installId = await getInstallId()
      material = buildFallbackDeviceMaterial(androidId, sigSha, installId)
      logger.warn('license', '设备稳定标识不完整，回退首次安装随机号派生设备码')
    }
    const code = deriveDeviceCode(sha256(utf8ToBytes(material)))
    cache.deviceCode = code
    return code
  })()
  deviceCodePromise = promise
  try {
    return await promise
  } catch (e) {
    if (deviceCodePromise === promise) deviceCodePromise = null
    throw e
  }
}

const readRevokeCache = async(): Promise<{ list: RevokeList | null, checkedAt: number }> => {
  if (cache.revoke) return cache.revoke
  const raw = await getData<{ list: RevokeList, checkedAt: number }>(REVOKE_KEY)
  cache.revoke = { list: raw?.list ?? null, checkedAt: raw?.checkedAt ?? 0 }
  return cache.revoke
}

const loadRecord = async(): Promise<LicenseRecord | null> => {
  if (cache.record !== undefined) return cache.record
  const record = await getData<LicenseRecord>(LICENSE_KEY)
  if (!record?.text) {
    cache.record = null
    return null
  }
  const deviceCode = await getDeviceCode()
  const { payload, error } = await parseLicenseText(record.text, deviceCode, LICENSE_PUBLIC_KEY_HEX)
  if (!payload) {
    logger.warn('license', `本地授权码已失效: ${error ?? '未知原因'}`)
    cache.record = null
    return null
  }
  cache.record = { ...record, payload }
  return cache.record
}

export const activateLicense = async(text: string): Promise<ActivateResult> => {
  const deviceCode = await getDeviceCode()
  const { payload, error } = await parseLicenseText(text, deviceCode, LICENSE_PUBLIC_KEY_HEX)
  if (!payload?.id) return { ok: false, error: error ?? '授权码无效' }

  const revokeCache = await readRevokeCache()
  if (isRevokedBy(revokeCache.list, payload)) return { ok: false, error: '这个授权码/这台设备已被发布者吊销' }

  const record: LicenseRecord = { text: text.replace(/\s+/g, ''), payload, activatedAt: Date.now() }
  await saveData(LICENSE_KEY, record)
  cache.record = record
  logger.info('license', `激活成功 id=${payload.id} exp=${payload.exp || '永久'}`)
  return { ok: true }
}

export const deactivateLicense = async(): Promise<void> => {
  await removeData(LICENSE_KEY)
  cache.record = null
}

/** 拉取并验签吊销清单；网络失败/验签失败都保持本地缓存不动（离线不误伤） */
export const refreshRevocation = async(): Promise<boolean> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => { controller.abort() }, 8000) : null
  const init: RequestInit = { headers: { 'Cache-Control': 'no-cache' } }
  if (controller) init.signal = controller.signal
  try {
    const res = await fetch(REVOKE_LIST_URL, init)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.text()).trim()
    if (!body) throw new Error('empty body')

    const { list, error } = await parseRevokeList(body, LICENSE_PUBLIC_KEY_HEX)
    if (!list) throw new Error(error ?? 'invalid revoke list')

    const revokeCache = await readRevokeCache()
    const localSeq = revokeCache.list?.seq ?? -1
    if (!shouldApplyRevoke(localSeq, list.seq)) {
      logger.warn('license', `吊销清单 seq 回滚（本地 ${localSeq} > 远端 ${list.seq}），忽略`)
      return false
    }

    const next = list.seq === localSeq && revokeCache.list
      ? { list: revokeCache.list, checkedAt: Date.now() }
      : { list, checkedAt: Date.now() }
    await saveData(REVOKE_KEY, next)
    cache.revoke = next
    if (list.seq === localSeq && revokeCache.list) {
      logger.info('license', `吊销清单已校验（seq 未变）seq=${list.seq}`)
    } else {
      logger.info('license', `吊销清单已更新 seq=${list.seq} 设备${list.devices.length} 授权${list.licenses.length}`)
    }
    return true
  } catch (e) {
    logger.warn('license', `吊销清单拉取失败（沿用本地缓存）: ${(e as Error)?.message ?? e}`)
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

const isLicenseExpired = (payload: LicensePayload | null | undefined): boolean => {
  return !!payload?.exp && payload.exp > 0 && payload.exp < nowSec()
}

const getLocalDeviceName = async(): Promise<string> => {
  if (deviceNamePromise) return deviceNamePromise
  const promise = (async(): Promise<string> => {
    try {
      const utils = await import('@/utils/nativeModules/utils')
      const name = await utils.getDeviceName()
      return typeof name === 'string' && name.trim() ? name.trim() : 'Unknown'
    } catch (e) {
      logger.warn('license', `读取设备名失败: ${(e as Error)?.message ?? e}`)
      return 'Unknown'
    }
  })()
  deviceNamePromise = promise
  try {
    return await promise
  } catch (e) {
    if (deviceNamePromise === promise) deviceNamePromise = null
    throw e
  }
}

export const getLicenseStatus = async(): Promise<LicenseStatus> => {
  const deviceCode = await getDeviceCode()
  const deviceName = await getLocalDeviceName()
  const record = await loadRecord()
  const revokeCache = await readRevokeCache()
  const revoked = isRevokedBy(revokeCache.list, record?.payload ?? null)
  return {
    activated: !!record && !revoked && !isLicenseExpired(record.payload),
    deviceCode,
    deviceName,
    payload: record?.payload ?? null,
    revoked,
    revokeSeq: revokeCache.list?.seq ?? -1,
    revokeUpdatedAt: revokeCache.checkedAt,
  }
}

/** 门禁判定：已激活 + 未被吊销 + 未过期 */
export const isUnlocked = async(): Promise<boolean> => {
  try {
    const record = await loadRecord()
    if (!record) return false
    const revokeCache = await readRevokeCache()
    if (isRevokedBy(revokeCache.list, record.payload)) {
      logger.warn('license', '授权已被吊销，锁定音源')
      return false
    }
    if (isLicenseExpired(record.payload)) {
      logger.warn('license', '授权已过期，锁定音源')
      return false
    }
    return true
  } catch (e) {
    logger.error('license', `门禁判定异常（按未授权处理）: ${(e as Error)?.message ?? e}`)
    return false
  }
}

/** 激活成功后热加载音源，不必重启 App */
export const reloadSources = async(): Promise<void> => {
  try {
    const [{ default: initUserApi }, { default: settingState }] = await Promise.all([
      import('@/core/init/userApi'),
      import('@/store/setting/state'),
    ])
    await initUserApi(settingState.setting)
    // 光有列表还不够：当前选中的源要真正 loadScript 才会出链；否则用户激活后仍要重启
    const { setApiSource } = await import('@/core/apiSource')
    await setApiSource(settingState.setting['common.apiSource'])
    logger.info('license', '已重新加载音源')
  } catch (e) {
    logger.error('license', `重新加载音源失败: ${(e as Error)?.message ?? e}`)
  }
  try {
    const { resumeDownloadsAfterLicense } = await import('@/core/downloadManager')
    resumeDownloadsAfterLicense()
  } catch (e) {
    logger.error('license', `唤醒下载队列失败: ${(e as Error)?.message ?? e}`)
  }
}

export const formatDeviceCodeForShow = (code: string): string => formatDeviceCode(normalizeDeviceCode(code))
