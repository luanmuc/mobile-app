/**
 * 授权系统中的「纯逻辑」层：只依赖 @noble/* 与 ./codec，不碰 RN / 存储 / 网络。
 * 目的是让 Node 侧（签发工具、门禁脚本、自测）和 App 侧共用同一套口径，
 * 避免"工具签出来的码 App 验不过"这类最坑的漂移。
 */
import * as ed from '@noble/ed25519'
import { sha256 } from '@noble/hashes/sha256'
import { sha512 } from '@noble/hashes/sha512'

import { LICENSE_PREFIX, REVOKE_PREFIX, UPGRADE_PREFIX } from './pubkey.ts'
import {
  base64UrlDecode,
  base64UrlEncode,
  bytesToUtf8,
  deriveDeviceCode,
  formatDeviceCode,
  hexToBytes,
  normalizeDeviceCode,
  utf8ToBytes,
} from './codec.ts'

ed.etc.sha512Async = async(message: Uint8Array) => sha512(message)

export interface LicensePayload {
  v: number
  /** 绑定的设备码（形如 ABCD-EFGH-JKMN-PQRS） */
  dev: string
  /** 过期时间（秒）；0 = 永久 */
  exp: number
  /** 单调递增序号，便于发布者追溯 */
  seq: number
  /** 授权 id，吊销与去重靠它 */
  id: string
  /** 签发时间（秒） */
  iat: number
  /** 备注（谁在用），只对发布者有意义 */
  note?: string
  /** 发布者给这次授权自定义的设备名（随激活码签名，便于按名称识别/吊销） */
  deviceName?: string
}

export interface RevokeList {
  v: number
  seq: number
  updatedAt: string
  devices: string[]
  licenses: string[]
}

export interface UpgradeReleasePolicy {
  /** 目标版本（如 1.9.5-b6）；单版本覆盖（可选） */
  version: string
  /** 单版本额外允许的授权 ID / 设备码（在默认列表基础上叠加） */
  allowLicenses?: string[]
  allowDevices?: string[]
  /** 单版本显式拒绝（优先于所有允许列表，可临时屏蔽默认列表中的设备） */
  denyLicenses?: string[]
  denyDevices?: string[]
}

export interface UpgradePolicyList {
  v: number
  seq: number
  updatedAt: string
  /** 必须为 false：默认所有设备都不能自动收到升级，只能显式加入默认列表 */
  defaultAllow: boolean
  /** 默认列表：这些授权 ID / 设备码可收到升级（显式 deny 优先） */
  allowLicenses: string[]
  allowDevices: string[]
  denyLicenses: string[]
  denyDevices: string[]
  /** 单版本额外覆盖（不写则沿用全局默认列表/默认拒绝） */
  releases: UpgradeReleasePolicy[]
}

export const nowSec = (): number => Math.floor(Date.now() / 1000)

export const verifySignedBlob = async(prefix: string, text: string, publicKeyHex: string): Promise<{ payload: string | null, error: string | null }> => {
  const cleaned = text.replace(/\s+/g, '')
  const parts = cleaned.split('.')
  if (parts.length !== 3) return { payload: null, error: '格式不对（应为三段，用 . 分隔），可能复制不全' }
  if (parts[0] !== prefix) return { payload: null, error: `前缀不符（应为 ${prefix}）` }
  const [, payloadPart, sigPart] = parts
  try {
    const sig = base64UrlDecode(sigPart)
    if (sig.length !== 64) return { payload: null, error: '签名长度不对' }
    const ok = await ed.verifyAsync(sig, utf8ToBytes(payloadPart), hexToBytes(publicKeyHex))
    if (!ok) return { payload: null, error: '验签失败：内容被改过，或不是本软件密钥签发的' }
  } catch (e) {
    return { payload: null, error: `验签异常：${(e as Error)?.message ?? e}` }
  }
  return { payload: payloadPart, error: null }
}

export const parseLicenseText = async(text: string, deviceCode: string, publicKeyHex: string): Promise<{ payload: LicensePayload | null, error: string | null }> => {
  const verified = await verifySignedBlob(LICENSE_PREFIX, text, publicKeyHex)
  if (!verified.payload) return { payload: null, error: verified.error }

  let payload: LicensePayload
  try {
    payload = JSON.parse(bytesToUtf8(base64UrlDecode(verified.payload))) as LicensePayload
  } catch {
    return { payload: null, error: '授权码内容无法解析' }
  }
  if (!payload || typeof payload.dev !== 'string' || typeof payload.id !== 'string') {
    return { payload: null, error: '授权码缺少必要字段' }
  }
  if (normalizeDeviceCode(payload.dev) !== normalizeDeviceCode(deviceCode)) {
    return {
      payload: null,
      error: `授权码不是发给这台设备的（码内 ${formatDeviceCode(payload.dev)}，本机 ${deviceCode}）`,
    }
  }
  if (payload.exp && payload.exp > 0 && payload.exp < nowSec()) {
    return { payload: null, error: '授权码已过期' }
  }
  return { payload, error: null }
}

export const parseRevokeList = async(text: string, publicKeyHex: string): Promise<{ list: RevokeList | null, error: string | null }> => {
  const verified = await verifySignedBlob(REVOKE_PREFIX, text, publicKeyHex)
  if (!verified.payload) return { list: null, error: verified.error }
  try {
    const list = JSON.parse(bytesToUtf8(base64UrlDecode(verified.payload))) as RevokeList
    if (!list || typeof list.seq !== 'number' || !Array.isArray(list.devices) || !Array.isArray(list.licenses)) {
      return { list: null, error: '吊销清单字段不完整' }
    }
    return { list, error: null }
  } catch {
    return { list: null, error: '吊销清单无法解析' }
  }
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string')

export const parseUpgradePolicy = async(text: string, publicKeyHex: string): Promise<{ list: UpgradePolicyList | null, error: string | null }> => {
  const verified = await verifySignedBlob(UPGRADE_PREFIX, text, publicKeyHex)
  if (!verified.payload) return { list: null, error: verified.error }
  try {
    const raw = JSON.parse(bytesToUtf8(base64UrlDecode(verified.payload))) as UpgradePolicyList
    if (!raw || raw.v !== 1 || typeof raw.seq !== 'number' || typeof raw.defaultAllow !== 'boolean' || !Array.isArray(raw.releases)) {
      return { list: null, error: '升级策略字段不完整' }
    }
    if (raw.defaultAllow) {
      return { list: null, error: '升级策略必须默认拒绝（defaultAllow=false）' }
    }
    for (const key of ['allowLicenses', 'allowDevices', 'denyLicenses', 'denyDevices'] as const) {
      if (raw[key] != null && !isStringList(raw[key])) {
        return { list: null, error: `升级策略 ${key} 字段不合法` }
      }
    }
    const releases: UpgradeReleasePolicy[] = []
    for (const item of raw.releases) {
      if (!item || typeof item.version !== 'string' || !item.version.trim()) {
        return { list: null, error: '升级策略 release.version 不合法' }
      }
      for (const key of ['allowLicenses', 'allowDevices', 'denyLicenses', 'denyDevices'] as const) {
        if (item[key] != null && !isStringList(item[key])) {
          return { list: null, error: `升级策略 release.${key} 字段不合法` }
        }
      }
      releases.push({
        ...item,
        allowLicenses: item.allowLicenses ?? [],
        allowDevices: item.allowDevices ?? [],
        denyLicenses: item.denyLicenses ?? [],
        denyDevices: item.denyDevices ?? [],
      })
    }
    return {
      list: {
        ...raw,
        allowLicenses: raw.allowLicenses ?? [],
        allowDevices: raw.allowDevices ?? [],
        denyLicenses: raw.denyLicenses ?? [],
        denyDevices: raw.denyDevices ?? [],
        releases,
      },
      error: null,
    }
  } catch {
    return { list: null, error: '升级策略内容无法解析' }
  }
}

export interface UpgradeEvaluation {
  allowed: boolean
  /** explicit_allow / explicit_deny / default_deny / no_policy */
  policy: 'explicit_allow' | 'explicit_deny' | 'default_deny' | 'no_policy'
}

/** 评估某版本升级是否对当前授权开放：默认拒绝，必须命中默认列表或版本白名单；任何显式 deny 优先 */
export const evaluateUpgradePolicy = (
  list: UpgradePolicyList | null | undefined,
  version: string,
  identity: { licenseId?: string, deviceCode?: string },
): UpgradeEvaluation => {
  if (!list) return { allowed: false, policy: 'no_policy' }
  const licenseId = identity.licenseId ?? ''
  const deviceCode = normalizeDeviceCode(identity.deviceCode ?? '')
  const target = list.releases.find(item => item.version === version)
  const hasLicense = (arr: string[] | undefined) => !!licenseId && (arr ?? []).includes(licenseId)
  const hasDevice = (arr: string[] | undefined) => !!deviceCode && (arr ?? []).some(d => normalizeDeviceCode(d) === deviceCode)

  if (hasLicense(list.denyLicenses) || hasDevice(list.denyDevices) ||
    hasLicense(target?.denyLicenses) || hasDevice(target?.denyDevices)) {
    return { allowed: false, policy: 'explicit_deny' }
  }
  if (hasLicense(list.allowLicenses) || hasDevice(list.allowDevices) ||
    hasLicense(target?.allowLicenses) || hasDevice(target?.allowDevices)) {
    return { allowed: true, policy: 'explicit_allow' }
  }
  return { allowed: false, policy: 'default_deny' }
}

/** seq 回滚保护：远端序号必须 >= 本地，否则视为回放攻击/脏数据，忽略 */
export const shouldApplyRevoke = (localSeq: number, remoteSeq: number): boolean => remoteSeq >= localSeq

export const isRevokedBy = (list: RevokeList | null, payload: Pick<LicensePayload, 'dev' | 'id'> | null): boolean => {
  if (!list || !payload) return false
  const dev = normalizeDeviceCode(payload.dev)
  return list.devices.some(item => normalizeDeviceCode(item) === dev) || list.licenses.includes(payload.id)
}

/** 由设备指纹原料派生设备码：App 与工具/测试共用，保证口径一致 */
export const deriveDeviceCodeFromMaterial = (material: string): string => deriveDeviceCode(sha256(utf8ToBytes(material)))

/** R173 稳定设备码原料：只含 ANDROID_ID 与 APK 签名证书 SHA-256，清除软件数据/同签名重装后不变 */
export const buildStableDeviceMaterial = (androidId: string, sigSha: string): string =>
  `lx-license-v2|${androidId}|${sigSha}`

/** 原生稳定标识缺失时的兜底设备码原料（带首次安装随机号）；正常路径不使用 */
export const buildFallbackDeviceMaterial = (androidId: string, sigSha: string, installId: string): string =>
  `lx-license-v2-fallback|${androidId}|${sigSha}|${installId}`

export const buildLicenseText = async(payload: LicensePayload, privateKeyHex: string): Promise<string> => {
  const payloadPart = base64UrlEncode(utf8ToBytes(JSON.stringify(payload)))
  const sig = await ed.signAsync(utf8ToBytes(payloadPart), hexToBytes(privateKeyHex))
  return `${LICENSE_PREFIX}.${payloadPart}.${base64UrlEncode(sig)}`
}

export const buildRevokeText = async(list: RevokeList, privateKeyHex: string): Promise<string> => {
  const payloadPart = base64UrlEncode(utf8ToBytes(JSON.stringify(list)))
  const sig = await ed.signAsync(utf8ToBytes(payloadPart), hexToBytes(privateKeyHex))
  return `${REVOKE_PREFIX}.${payloadPart}.${base64UrlEncode(sig)}`
}

export const buildUpgradePolicyText = async(list: UpgradePolicyList, privateKeyHex: string): Promise<string> => {
  const payloadPart = base64UrlEncode(utf8ToBytes(JSON.stringify(list)))
  const sig = await ed.signAsync(utf8ToBytes(payloadPart), hexToBytes(privateKeyHex))
  return `${UPGRADE_PREFIX}.${payloadPart}.${base64UrlEncode(sig)}`
}
