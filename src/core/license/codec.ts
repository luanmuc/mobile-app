// 授权码编解码：纯函数，无 RN 依赖，便于 Node 侧单测复用（签发工具也会 import 本文件）
// 约束：
// 1) 设备码用 Crockford Base32（无 I/L/O/U，避免手抄歧义）+ 1 位校验位
// 2) 授权码/吊销清单载荷用 base64url（无 padding），签名用 ed25519

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const B64U = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const bytesToHex = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

export const hexToBytes = (hex: string): Uint8Array => {
  const clean = hex.trim().toLowerCase()
  if (clean.length % 2 !== 0) throw new Error('hex length must be even')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
    if (Number.isNaN(byte)) throw new Error('invalid hex string')
    out[i] = byte
  }
  return out
}

export const utf8ToBytes = (text: string): Uint8Array => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text)
  // RN 旧引擎兜底：按 UTF-8 手工编码
  const out: number[] = []
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000
        i++
      }
    }
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return new Uint8Array(out)
}

export const bytesToUtf8 = (bytes: Uint8Array): string => {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes)
  let out = ''
  for (let i = 0; i < bytes.length;) {
    const byte = bytes[i++]
    if (byte < 0x80) out += String.fromCharCode(byte)
    else if (byte < 0xe0) out += String.fromCharCode(((byte & 0x1f) << 6) | (bytes[i++] & 0x3f))
    else if (byte < 0xf0) out += String.fromCharCode(((byte & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f))
    else {
      const code = ((byte & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
      out += String.fromCodePoint(code)
    }
  }
  return out
}

export const base32Encode = (bytes: Uint8Array): string => {
  let bits = 0
  let value = 0
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i]
    bits += 8
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31]
  return out
}

export const base32Decode = (text: string): Uint8Array => {
  const clean = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (let i = 0; i < clean.length; i++) {
    const idx = CROCKFORD.indexOf(clean[i])
    if (idx < 0) throw new Error('invalid base32 char')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

export const base64UrlEncode = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += B64U[b0 >> 2]
    out += B64U[((b0 & 0x03) << 4) | (b1 >> 4)]
    if (i + 1 < bytes.length) out += B64U[((b1 & 0x0f) << 2) | (b2 >> 6)]
    if (i + 2 < bytes.length) out += B64U[b2 & 0x3f]
  }
  return out
}

export const base64UrlDecode = (text: string): Uint8Array => {
  const clean = text.trim().replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (let i = 0; i < clean.length; i++) {
    const idx = B64U.indexOf(clean[i])
    if (idx < 0) throw new Error('invalid base64url char')
    buffer = (buffer << 6) | idx
    bits += 6
    if (bits >= 8) {
      out.push((buffer >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

// 设备码：15 位数据 + 1 位校验位，4-4-4-4 分组
export const DEVICE_CODE_LEN = 16
const DEVICE_DATA_LEN = 15

export const deriveDeviceCode = (digest: Uint8Array): string => {
  const raw = base32Encode(digest).slice(0, DEVICE_DATA_LEN)
  let sum = 0
  for (let i = 0; i < raw.length; i++) sum += CROCKFORD.indexOf(raw[i])
  const code = raw + CROCKFORD[sum % 32]
  return formatDeviceCode(code)
}

export const formatDeviceCode = (code: string): string => {
  const clean = normalizeDeviceCode(code)
  const groups: string[] = []
  for (let i = 0; i < clean.length; i += 4) groups.push(clean.slice(i, i + 4))
  return groups.join('-')
}

export const normalizeDeviceCode = (code: string): string => {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V')
}

// 激活码扫码结果归一化：二维码/相机可能带换行空白，验签前统一去掉。
export const normalizeLicenseScanText = (raw: string): string => raw.replace(/\s+/g, '')

// 只做二维码内容形态预检（真正的格式/签名/设备绑定校验仍由 verify.ts 负责）。
export const isLicenseCodeText = (raw: string): boolean => {
  const text = normalizeLicenseScanText(raw)
  const parts = text.split('.')
  return parts.length === 3 && parts[0] === 'LXLIC1' && /^[A-Za-z0-9_-]+$/.test(parts[1]) && /^[A-Za-z0-9_-]+$/.test(parts[2])
}

export const isValidDeviceCode = (code: string): boolean => {
  const clean = normalizeDeviceCode(code)
  if (clean.length !== DEVICE_CODE_LEN) return false
  const data = clean.slice(0, DEVICE_DATA_LEN)
  let sum = 0
  for (let i = 0; i < data.length; i++) {
    const idx = CROCKFORD.indexOf(data[i])
    if (idx < 0) return false
    sum += idx
  }
  return CROCKFORD[sum % 32] === clean[DEVICE_DATA_LEN]
}
