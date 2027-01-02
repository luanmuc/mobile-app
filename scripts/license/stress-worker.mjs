#!/usr/bin/env node
/**
 * 离线授权压力/边界用例的执行体（ESM，直接加载 src/core/license/*.ts）
 *
 * 由 scripts/check_license_stress.js 拉起；每跑完一项输出一行 JSON：
 *   {"id":"LS1","ok":true,"detail":"2000 次验签 3.1s"}
 * 父进程只做「断言 ID 齐全 + ok 全为 true」，这样台账计数稳定、失败可定位。
 *
 * 为什么拆成子进程：App 侧 codec/verify 是 TS，Node 需要用 --experimental-strip-types 直载；
 * 父脚本是 CJS 门禁风格，不适合自己跑 TS。两段各司其职，也避免门禁脚本被密码学细节污染。
 */
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')

const codec = await import(path.join(REPO_ROOT, 'src/core/license/codec.ts'))
const verify = await import(path.join(REPO_ROOT, 'src/core/license/verify.ts'))
const ed = await import('@noble/ed25519')
const { sha512 } = await import('@noble/hashes/sha512')
ed.etc.sha512Async = async(m) => sha512(m)

const emit = (id, ok, detail) => {
  process.stdout.write(`${JSON.stringify({ id, ok, detail })}\n`)
}

const runCase = async(id, fn) => {
  const t0 = Date.now()
  try {
    const detail = await fn()
    emit(id, true, `${detail ?? ''}${detail ? ' · ' : ''}${Date.now() - t0}ms`)
  } catch (e) {
    emit(id, false, `${e && e.message ? e.message : e} · ${Date.now() - t0}ms`)
  }
}

const priv = Buffer.from(ed.utils.randomPrivateKey()).toString('hex')
const priv2 = Buffer.from(ed.utils.randomPrivateKey()).toString('hex')
const pub = Buffer.from(await ed.getPublicKeyAsync(Buffer.from(priv, 'hex'))).toString('hex')
const devA = verify.deriveDeviceCodeFromMaterial('stress-device-A')
const devB = verify.deriveDeviceCodeFromMaterial('stress-device-B')
const now = Math.floor(Date.now() / 1000)
const payload = { v: 1, dev: devA, exp: 0, seq: 1, id: 'LX-STRESS-1', iat: now }
const code = await verify.buildLicenseText(payload, priv)

// ---------- LS1：批量正常验签 ----------
await runCase('LS1', async() => {
  const N = 2000
  for (let i = 0; i < N; i++) {
    const r = await verify.parseLicenseText(code, devA, pub)
    if (!r.payload) throw new Error(`第 ${i} 次验签失败：${r.error}`)
  }
  return `${N} 次验签全部通过`
})

// ---------- LS2：批量单字符篡改，必须 100% 拒绝 ----------
await runCase('LS2', async() => {
  const N = 2000
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let accepted = 0
  for (let i = 0; i < N; i++) {
    // 改签名段里的一位（避开末尾 slack 位：改倒数第 3~10 位都落在有效位上）
    const pos = code.length - 3 - (i % 8)
    // +1 + (i % 63)：长度 64 的字母表里加 64 会绕回原字符，等于没改（首轮实跑踩过）
    const ch = alphabet[(alphabet.indexOf(code[pos]) + 1 + (i % 63)) % alphabet.length]
    const bad = code.slice(0, pos) + ch + code.slice(pos + 1)
    const r = await verify.parseLicenseText(bad, devA, pub)
    if (r.payload) accepted++
    if (r.payload) break
  }
  if (accepted) throw new Error(`篡改码被接受 ${accepted} 次`)
  return `${N} 次篡改全部拒绝`
})

// ---------- LS3：并发解析一致性 ----------
await runCase('LS3', async() => {
  const N = 200
  const results = await Promise.all(Array.from({ length: N }, () => verify.parseLicenseText(code, devA, pub)))
  const bad = results.filter(r => !r.payload || r.payload.id !== payload.id).length
  if (bad) throw new Error(`${bad}/${N} 并发结果不一致`)
  return `${N} 并发一致`
})

// ---------- LS4：大吊销清单匹配性能与正确性 ----------
await runCase('LS4', async() => {
  const devices = Array.from({ length: 1000 }, (_, i) => verify.deriveDeviceCodeFromMaterial(`revoked-${i}`))
  devices[500] = devA
  const list = {
    v: 1,
    seq: 10,
    updatedAt: new Date().toISOString(),
    devices,
    licenses: Array.from({ length: 1000 }, (_, i) => `LX-REV-${i}`),
  }
  const t0 = Date.now()
  let hit = 0
  let miss = 0
  for (let i = 0; i < 1000; i++) {
    if (verify.isRevokedBy(list, { dev: devA, id: 'LX-STRESS-1' })) hit++
    if (!verify.isRevokedBy(list, { dev: devB, id: 'LX-STRESS-2' })) miss++
  }
  const ms = Date.now() - t0
  if (hit !== 1000 || miss !== 1000) throw new Error(`命中/不命中错误 hit=${hit} miss=${miss}`)
  if (ms > 2000) throw new Error(`1000×1000 匹配耗时 ${ms}ms 超 2s`)
  return `2000 条清单 / 1000 次查询 ${ms}ms`
})

// ---------- LS5：1MB 垃圾输入 ----------
await runCase('LS5', async() => {
  const junk = 'A'.repeat(1024 * 1024)
  const t0 = Date.now()
  const r = await verify.parseLicenseText(junk, devA, pub)
  const ms = Date.now() - t0
  if (r.payload) throw new Error('垃圾输入被当成合法码')
  if (ms > 500) throw new Error(`拒绝 1MB 垃圾耗时 ${ms}ms 超 500ms`)
  return `拒绝并 ${ms}ms 返回`
})

// ---------- LS6：超长备注（10 万字符） ----------
await runCase('LS6', async() => {
  const note = '备'.repeat(100000)
  const longCode = await verify.buildLicenseText({ ...payload, note }, priv)
  const r = await verify.parseLicenseText(longCode, devA, pub)
  if (r.payload?.note?.length !== 100000) throw new Error(`备注长度 ${r.payload?.note?.length}`)
  return `10 万字符备注往返（码长 ${longCode.length}）`
})

// ---------- LS7：随机字节 fuzz ----------
await runCase('LS7', async() => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.= /'
  let threw = 0
  for (let i = 0; i < 500; i++) {
    const len = 1 + Math.floor(Math.random() * 200)
    let s = ''
    for (let j = 0; j < len; j++) s += alphabet[Math.floor(Math.random() * alphabet.length)]
    try {
      const r = await verify.parseLicenseText(s, devA, pub)
      if (r.payload) throw new Error(`随机串被接受：${s.slice(0, 40)}`)
    } catch (e) {
      // 「被接受」是逻辑错误，不是崩溃；其余异常都算未兜住
      if (String(e.message).startsWith('随机串被接受')) { threw++; break }
      threw++
      break
    }
  }
  if (threw) throw new Error('随机输入触发了未兜底异常')
  return '500 组随机串全部安全拒绝'
})

// ---------- LS8：seq 边界矩阵 ----------
await runCase('LS8', async() => {
  const cases = [
    [0, 0, true], [-1, 0, true], [5, 5, true], [5, 4, false], [0, 1, true],
    [5, Number.NaN, false], [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, true],
  ]
  for (const [local, remote, expect] of cases) {
    const got = verify.shouldApplyRevoke(local, remote)
    if (got !== expect) throw new Error(`shouldApplyRevoke(${local}, ${remote}) = ${got}，期望 ${expect}`)
  }
  return '7 组边界符合预期（含 NaN 回滚拒绝）'
})

// ---------- LS9：设备码批量派生 ----------
await runCase('LS9', async() => {
  const seen = new Set()
  for (let i = 0; i < 10000; i++) {
    const d = verify.deriveDeviceCodeFromMaterial(`bulk-${i}`)
    if (!codec.isValidDeviceCode(d)) throw new Error(`第 ${i} 个设备码校验位不自洽：${d}`)
    seen.add(codec.normalizeDeviceCode(d))
  }
  if (seen.size < 9990) throw new Error(`10000 个设备码只有 ${seen.size} 个不同（碰撞异常）`)
  return `10000 个派生 / ${seen.size} 个唯一`
})

// ---------- LS10：100KB base64url 往返 ----------
await runCase('LS10', async() => {
  for (let round = 0; round < 20; round++) {
    const bytes = new Uint8Array(100 * 1024)
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    const enc = codec.base64UrlEncode(bytes)
    const dec = codec.base64UrlDecode(enc)
    if (Buffer.compare(Buffer.from(dec), Buffer.from(bytes)) !== 0) throw new Error(`第 ${round} 轮往返不一致`)
  }
  return '20 轮 100KB 往返一致'
})

// ---------- LS11：原型污染 ----------
await runCase('LS11', async() => {
  const evil = JSON.stringify({ ...payload, __proto__: { polluted: 'yes' }, constructor: { prototype: { polluted2: 'yes' } } })
  // 直接签一段带原型键的载荷（模拟「发布者手滑/工具被投毒」的最坏输入）
  const payloadPart = codec.base64UrlEncode(codec.utf8ToBytes(evil))
  const sig = await ed.signAsync(codec.utf8ToBytes(payloadPart), Buffer.from(priv, 'hex'))
  const text = `LXLIC1.${payloadPart}.${codec.base64UrlEncode(sig)}`
  const r = await verify.parseLicenseText(text, devA, pub)
  if (!r.payload) throw new Error(`带 __proto__ 的合法载荷被拒：${r.error}`)
  if (({}).polluted !== undefined || ({}).polluted2 !== undefined) throw new Error('Object.prototype 被污染')
  return '带 __proto__/constructor 的载荷解析后原型干净'
})

// ---------- LS12：10MB 超长输入 ----------
await runCase('LS12', async() => {
  const huge = `LXLIC1.${'A'.repeat(10 * 1024 * 1024)}.AAAA`
  const t0 = Date.now()
  const r = await verify.parseLicenseText(huge, devA, pub)
  const ms = Date.now() - t0
  if (r.payload) throw new Error('10MB 输入被接受')
  if (ms > 3000) throw new Error(`10MB 输入处理 ${ms}ms 超 3s`)
  return `拒绝并 ${ms}ms 返回`
})

// ---------- LS13：中文 / emoji 备注 ----------
await runCase('LS13', async() => {
  const note = '老张的备用机 🎵 — 内部授权'
  const c = await verify.buildLicenseText({ ...payload, note }, priv)
  const r = await verify.parseLicenseText(c, devA, pub)
  if (r.payload?.note !== note) throw new Error('中文/emoji 备注往返不一致')
  return '中文+emoji 往返一致'
})

// ---------- LS14：两段码拼接 ----------
await runCase('LS14', async() => {
  const joined = `${code}.${code}`
  const r = await verify.parseLicenseText(joined, devA, pub)
  if (r.payload) throw new Error('两段码拼接被接受')
  return '拼接码被拒'
})

// ---------- LS15：时间边界 ----------
await runCase('LS15', async() => {
  const expired = await verify.buildLicenseText({ ...payload, exp: now - 1 }, priv)
  const fresh = await verify.buildLicenseText({ ...payload, exp: now + 60 }, priv)
  const forever = await verify.buildLicenseText({ ...payload, exp: 0 }, priv)
  if ((await verify.parseLicenseText(expired, devA, pub)).payload) throw new Error('exp=now-1 未被拒')
  if (!(await verify.parseLicenseText(fresh, devA, pub)).payload) throw new Error('exp=now+60 被误拒')
  if (!(await verify.parseLicenseText(forever, devA, pub)).payload) throw new Error('exp=0 永久被误拒')
  return '过期拒 / 未到期过 / 永久过'
})

// ---------- LS16：吊销清单签名边界 ----------
await runCase('LS16', async() => {
  const list = { v: 1, seq: 2 ** 31, updatedAt: new Date().toISOString(), devices: [devA], licenses: [] }
  const text = await verify.buildRevokeText(list, priv)
  const ok = await verify.parseRevokeList(text, pub)
  if (ok.list?.seq !== 2 ** 31) throw new Error('大 seq 清单解析失败')
  const forged = await verify.buildRevokeText({ ...list, seq: 1 }, priv2)
  const bad = await verify.parseRevokeList(forged, pub)
  if (bad.list) throw new Error('他人私钥签的清单被接受')
  return 'seq=2^31 可解析 / 他人签名被拒'
})

// ---------- LS19：升级策略大规模列表 + 强制默认拒绝 ----------
await runCase('LS19', async() => {
  const N = 5000
  const allowLicenses = Array.from({ length: N }, (_, i) => `LX-BULK-${i}`)
  const allowDevices = Array.from({ length: N }, (_, i) => verify.deriveDeviceCodeFromMaterial(`bulk-dev-${i}`))
  const releases = Array.from({ length: 100 }, (_, i) => ({
    version: `1.9.${i}-b${i}`,
    allowLicenses: [`LX-REL-${i}`],
    allowDevices: [],
    denyLicenses: i % 2 ? [`LX-BULK-${i}`] : [],
    denyDevices: [],
  }))
  const policy = {
    v: 1,
    seq: 100,
    updatedAt: new Date().toISOString(),
    defaultAllow: false,
    allowLicenses,
    allowDevices,
    denyLicenses: [],
    denyDevices: [],
    releases,
  }
  const t0 = Date.now()
  const signed = await verify.buildUpgradePolicyText(policy, priv)
  const parsed = await verify.parseUpgradePolicy(signed, pub)
  const parseMs = Date.now() - t0
  if (!parsed.list) throw new Error(`大策略验签解析失败：${parsed.error}`)
  if (parseMs > 3000) throw new Error(`大策略解析 ${parseMs}ms 超 3s`)
  const hit = verify.evaluateUpgradePolicy(parsed.list, '1.9.50-b50', { licenseId: 'LX-REL-50', deviceCode: devA })
  if (!hit.allowed || hit.policy !== 'explicit_allow') throw new Error('大策略单版本白名单判定失败')
  const miss = verify.evaluateUpgradePolicy(parsed.list, '1.9.50-b50', { licenseId: 'LX-NOT-IN-LIST', deviceCode: devA })
  if (miss.allowed || miss.policy !== 'default_deny') throw new Error('大策略未命中默认列表时未拒绝')
  const forged = await verify.buildUpgradePolicyText({ ...policy, seq: 101, defaultAllow: true }, priv)
  const bad = await verify.parseUpgradePolicy(forged, pub)
  if (bad.list) throw new Error('defaultAllow=true 的签名策略被接受')
  return `${N} 授权 + ${N} 设备 + 100 版本覆盖解析 ${parseMs}ms / 默认拒绝不可绕过`
})

process.exitCode = 0
