/**
 * 授权系统中的「纯逻辑」层：只依赖 @noble/* 与 ./codec，不碰 RN / 存储 / 网络。
 * 目的是让 Node 侧（签发工具、门禁脚本、自测）和 App 侧共用同一套口径，
 * 避免"工具签出来的码 App 验不过"这类最坑的漂移。
 */
import * as ed from '@noble/ed25519'
import { sha256 } from '@noble/hashes/sha256'
import { sha512 } from '@noble/hashes/sha512'

import { LICENSE_PREFIX, REVOKE_PREFIX } from './pubkey.ts'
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
}

export interface RevokeList {
  v: number
  seq: number
  updatedAt: string
  devices: string[]
  licenses: string[]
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

/** seq 回滚保护：远端序号必须 >= 本地，否则视为回放攻击/脏数据，忽略 */
export const shouldApplyRevoke = (localSeq: number, remoteSeq: number): boolean => remoteSeq >= localSeq

export const isRevokedBy = (list: RevokeList | null, payload: Pick<LicensePayload, 'dev' | 'id'> | null): boolean => {
  if (!list || !payload) return false
  const dev = normalizeDeviceCode(payload.dev)
  return list.devices.some(item => normalizeDeviceCode(item) === dev) || list.licenses.includes(payload.id)
}

/** 由设备指纹原料派生设备码：App 与工具/测试共用，保证口径一致 */
export const deriveDeviceCodeFromMaterial = (material: string): string => deriveDeviceCode(sha256(utf8ToBytes(material)))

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
