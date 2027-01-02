#!/usr/bin/env node
/**
 * 离线授权系统自测（真跑密码学，不是读源码断言）
 *
 * 覆盖：
 *   设备码：确定性 / 格式 / 校验位 / 抄写容错（o→0、L→1、小写、空格）
 *   授权码：正常签发→验签通过；改一个字节→失败；换设备→失败；过期→失败；前缀错→失败
 *   吊销：清单签发→验签通过；seq 回滚被拒；按设备码/授权 id 命中
 *   codec：base64url / hex / utf8 往返
 *
 * 运行：node --experimental-strip-types --no-warnings scripts/license/selftest.mjs
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')

const codec = await import(path.join(REPO_ROOT, 'src/core/license/codec.ts'))
const verify = await import(path.join(REPO_ROOT, 'src/core/license/verify.ts'))
const manifestFetch = await import(path.join(REPO_ROOT, 'src/core/license/manifestFetch.ts'))

const ed = await import('@noble/ed25519')
const { sha512 } = await import('@noble/hashes/sha512')
ed.etc.sha512Async = async(m) => sha512(m)

let passed = 0
const ok = (name, cond) => {
  assert.ok(cond, name)
  passed++
  console.log(`  ✓ ${name}`)
}

const priv = Buffer.from(ed.utils.randomPrivateKey()).toString('hex')
const pub = Buffer.from(await ed.getPublicKeyAsync(Buffer.from(priv, 'hex'))).toString('hex')

// ---------- 设备码 ----------
const devA = verify.deriveDeviceCodeFromMaterial('material-A')
const devA2 = verify.deriveDeviceCodeFromMaterial('material-A')
const devB = verify.deriveDeviceCodeFromMaterial('material-B')
ok('设备码确定性（同原料同码）', devA === devA2)
ok('设备码区分不同原料', devA !== devB)
ok('设备码格式 4-4-4-4', /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/.test(devA))
ok('设备码校验位自洽', codec.isValidDeviceCode(devA))
ok('设备码校验位能抓错字', !codec.isValidDeviceCode(devA.slice(0, -1) + (devA.endsWith('Z') ? 'Y' : 'Z')))
ok('抄写容错：小写/空格/无横线', codec.normalizeDeviceCode(` ${devA.toLowerCase().replace(/-/g, ' ')} `) === codec.normalizeDeviceCode(devA))
ok('抄写容错：O→0 L→1', codec.normalizeDeviceCode('OOOO-LLLL') === codec.normalizeDeviceCode('0000-1111'))

// R173 稳定设备码：仅 ANDROID_ID + 签名证书，不掺首次安装随机号；清除数据/同签名重装不变
const stableA = verify.deriveDeviceCodeFromMaterial(verify.buildStableDeviceMaterial('android-id-A', 'sig-sha-A'))
const stableA2 = verify.deriveDeviceCodeFromMaterial(verify.buildStableDeviceMaterial('android-id-A', 'sig-sha-A'))
const stableOtherSig = verify.deriveDeviceCodeFromMaterial(verify.buildStableDeviceMaterial('android-id-A', 'sig-sha-B'))
const stableOtherDevice = verify.deriveDeviceCodeFromMaterial(verify.buildStableDeviceMaterial('android-id-B', 'sig-sha-A'))
ok('稳定设备码：同机同签名恒定（清数据/重装不变）', stableA === stableA2 && codec.isValidDeviceCode(stableA))
ok('稳定设备码：换签名或换设备会变', stableA !== stableOtherSig && stableA !== stableOtherDevice)
ok('稳定设备码：原料不含首次安装随机号（v2 前缀）', verify.buildStableDeviceMaterial('android-id-A', 'sig-sha-A') === 'lx-license-v2|android-id-A|sig-sha-A')
const fallback1 = verify.deriveDeviceCodeFromMaterial(verify.buildFallbackDeviceMaterial('', '', 'install-1'))
const fallback2 = verify.deriveDeviceCodeFromMaterial(verify.buildFallbackDeviceMaterial('', '', 'install-2'))
ok('兜底设备码：原生标识缺失时按安装号区分，且不同于稳定码', fallback1 !== fallback2 && fallback1 !== stableA)

// ---------- 授权码 ----------
const basePayload = { v: 1, dev: devA, exp: 0, seq: 1, id: 'LX-TEST-1', iat: Math.floor(Date.now() / 1000), note: '自测' }
const text = await verify.buildLicenseText(basePayload, priv)

const good = await verify.parseLicenseText(text, devA, pub)
ok('正常授权码验签通过', good.payload && good.payload.id === 'LX-TEST-1')

const goodLoose = await verify.parseLicenseText(` ${text.slice(0, 20)}\n${text.slice(20)} `, codec.formatDeviceCode(devA), pub)
ok('带空白/换行的粘贴可解析', goodLoose.payload?.id === 'LX-TEST-1')

const tamperedPayload = await (async() => {
  const parts = text.split('.')
  const raw = Buffer.from(codec.base64UrlDecode(parts[1]))
  const obj = JSON.parse(raw.toString('utf8'))
  obj.dev = devB // 想把自己改成别人
  const evilPart = codec.base64UrlEncode(codec.utf8ToBytes(JSON.stringify(obj)))
  return `${parts[0]}.${evilPart}.${parts[2]}`
})()
const tampered = await verify.parseLicenseText(tamperedPayload, devB, pub)
ok('改载荷（换设备）验签失败', tampered.payload === null && /验签失败/.test(tampered.error))

const wrongDev = await verify.parseLicenseText(text, devB, pub)
ok('授权码绑设备：别的设备用不了', wrongDev.payload === null && /不是发给这台设备/.test(wrongDev.error))

const expired = await verify.buildLicenseText({ ...basePayload, exp: Math.floor(Date.now() / 1000) - 60 }, priv)
const expiredRes = await verify.parseLicenseText(expired, devA, pub)
ok('过期码被拒', expiredRes.payload === null && /已过期/.test(expiredRes.error))

const badPrefix = `LXLIC9.${text.split('.')[1]}.${text.split('.')[2]}`
const badPrefixRes = await verify.parseLicenseText(badPrefix, devA, pub)
ok('前缀不对被拒', badPrefixRes.payload === null)

const badSig = `${text.slice(0, -4)}AAAA`
const badSigRes = await verify.parseLicenseText(badSig, devA, pub)
ok('签名被改被拒', badSigRes.payload === null)

const otherKey = Buffer.from(ed.utils.randomPrivateKey()).toString('hex')
const otherText = await verify.buildLicenseText(basePayload, otherKey)
const otherRes = await verify.parseLicenseText(otherText, devA, pub)
ok('换私钥签的码验不过（公钥不匹配）', otherRes.payload === null && /验签失败/.test(otherRes.error))

// ---------- 吊销 ----------
const list = { v: 1, seq: 3, updatedAt: new Date().toISOString(), devices: [devA], licenses: ['LX-TEST-9'] }
const listText = await verify.buildRevokeText(list, priv)
const parsedList = await verify.parseRevokeList(listText, pub)
ok('吊销清单验签通过', parsedList.list?.seq === 3)

ok('按设备码命中吊销', verify.isRevokedBy(parsedList.list, { dev: codec.normalizeDeviceCode(devA), id: 'LX-TEST-1' }))
ok('按授权 id 命中吊销', verify.isRevokedBy(parsedList.list, { dev: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', id: 'LX-TEST-9' }))
ok('未命中不误伤', !verify.isRevokedBy(parsedList.list, { dev: devB, id: 'LX-TEST-2' }))
ok('清单为空不误伤', !verify.isRevokedBy(null, { dev: devA, id: 'LX-TEST-1' }))
ok('seq 单调：同号/更高可应用', verify.shouldApplyRevoke(3, 3) && verify.shouldApplyRevoke(3, 4))
ok('seq 回滚被拒', !verify.shouldApplyRevoke(4, 3))

const forgedList = `${listText.split('.')[0]}.${codec.base64UrlEncode(codec.utf8ToBytes(JSON.stringify({ ...list, seq: 99 })))}.${listText.split('.')[2]}`
const forgedRes = await verify.parseRevokeList(forgedList, pub)
ok('伪造吊销清单（改 seq）验签失败', forgedRes.list === null)

// ---------- 升级授权策略（R175：默认全拒绝 + 默认列表 + 单版本覆盖） ----------
const upgradePolicy = {
  v: 1,
  seq: 1,
  updatedAt: new Date().toISOString(),
  defaultAllow: false,
  allowLicenses: ['LX-TEST-1'],
  allowDevices: [codec.normalizeDeviceCode(devB)],
  denyLicenses: [],
  denyDevices: [],
  releases: [
    {
      version: '1.9.5-b6',
      allowLicenses: ['LX-TEST-3'],
      allowDevices: [],
      denyLicenses: ['LX-TEST-1'],
      denyDevices: [],
    },
  ],
}
const upgradeText = await verify.buildUpgradePolicyText(upgradePolicy, priv)
const parsedUpgrade = await verify.parseUpgradePolicy(upgradeText, pub)
ok('升级策略清单签发→验签通过（defaultAllow=false）', parsedUpgrade.list?.seq === 1 && parsedUpgrade.list.defaultAllow === false)

const evalDenyDefault = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b5', { licenseId: 'LX-OTHER', deviceCode: devA })
ok('升级策略：不在任何列表的已激活设备默认拒绝', !evalDenyDefault.allowed && evalDenyDefault.policy === 'default_deny')

const evalAllowId = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b5', { licenseId: 'LX-TEST-1', deviceCode: devA })
ok('升级策略：默认列表授权 ID 允许升级', evalAllowId.allowed && evalAllowId.policy === 'explicit_allow')

const evalAllowDev = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b5', { licenseId: 'LX-OTHER', deviceCode: devB })
ok('升级策略：默认列表设备码允许升级', evalAllowDev.allowed && evalAllowDev.policy === 'explicit_allow')

const evalReleaseAllow = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b6', { licenseId: 'LX-TEST-3', deviceCode: devA })
ok('升级策略：单版本白名单只对该版本放行', evalReleaseAllow.allowed && evalReleaseAllow.policy === 'explicit_allow')
const evalReleaseNoLeak = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b7', { licenseId: 'LX-TEST-3', deviceCode: devA })
ok('升级策略：单版本白名单不泄漏到其它版本', !evalReleaseNoLeak.allowed && evalReleaseNoLeak.policy === 'default_deny')

const evalReleaseDeny = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b6', { licenseId: 'LX-TEST-1', deviceCode: devA })
ok('升级策略：单版本拒绝优先于默认列表允许', !evalReleaseDeny.allowed && evalReleaseDeny.policy === 'explicit_deny')
const evalOtherVersion = verify.evaluateUpgradePolicy(parsedUpgrade.list, '1.9.5-b7', { licenseId: 'LX-TEST-1', deviceCode: devA })
ok('升级策略：单版本拒绝不影响其它版本', evalOtherVersion.allowed)

ok('升级策略：无清单/无策略一律拒绝', !verify.evaluateUpgradePolicy(null, '1.9.5-b6', { licenseId: 'LX-TEST-1', deviceCode: devA }).allowed)

const forgedDefaultAllow = await verify.buildUpgradePolicyText({ ...upgradePolicy, seq: 9, defaultAllow: true }, priv)
const forgedDefaultAllowRes = await verify.parseUpgradePolicy(forgedDefaultAllow, pub)
ok('升级策略：即使私钥签过，defaultAllow=true 也被强制拒绝', forgedDefaultAllowRes.list === null)

const forgedUpgrade = `${upgradeText.split('.')[0]}.${codec.base64UrlEncode(codec.utf8ToBytes(JSON.stringify({ ...upgradePolicy, allowLicenses: ['LX-EVIL'] })))}.${upgradeText.split('.')[2]}`
const forgedUpgradeRes = await verify.parseUpgradePolicy(forgedUpgrade, pub)
ok('升级策略：篡改允许列表验签失败', forgedUpgradeRes.list === null)

// ---------- 签名清单多源拉取 ----------
const makeFetchRes = (text, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async() => text,
})
const realFetch = globalThis.fetch
try {
  const policySeq2 = await verify.buildUpgradePolicyText({ ...upgradePolicy, seq: 2 }, priv)
  const parsePolicy = text => verify.parseUpgradePolicy(text, pub)
  const getPolicySeq = list => list.seq

  globalThis.fetch = async(url) => {
    if (String(url).includes('primary')) throw new Error('reset by peer')
    return makeFetchRes(upgradeText)
  }
  const fallback = await manifestFetch.fetchSignedManifest(
    ['https://primary.test/upgrades.json', 'https://mirror.test/upgrades.json'],
    parsePolicy, getPolicySeq, { timeoutMs: 500, graceMs: 20 },
  )
  ok('多源拉取：主源网络失败时由镜像返回并验签通过', fallback.list?.seq === 1 && fallback.source === 'https://mirror.test/upgrades.json')

  const forgedBody = `${upgradeText.split('.')[0]}.${codec.base64UrlEncode(codec.utf8ToBytes(JSON.stringify({ ...upgradePolicy, allowLicenses: ['LX-EVIL'] })))}.${upgradeText.split('.')[2]}`
  globalThis.fetch = async(url) => makeFetchRes(String(url).includes('evil') ? forgedBody : upgradeText)
  const tamper = await manifestFetch.fetchSignedManifest(
    ['https://evil.test/upgrades.json', 'https://mirror.test/upgrades.json'],
    parsePolicy, getPolicySeq, { timeoutMs: 500, graceMs: 20 },
  )
  ok('多源拉取：镜像篡改/伪造签名被拒收，采用合法镜像', tamper.list?.seq === 1 && tamper.source === 'https://mirror.test/upgrades.json' && tamper.errors.some(e => e.includes('evil')))

  globalThis.fetch = async(url) => makeFetchRes(String(url).includes('old') ? upgradeText : policySeq2)
  const highest = await manifestFetch.fetchSignedManifest(
    ['https://old.test/upgrades.json', 'https://new.test/upgrades.json'],
    parsePolicy, getPolicySeq, { timeoutMs: 500, graceMs: 30 },
  )
  ok('多源拉取：多个合法镜像中取 seq 最高的一份', highest.list?.seq === 2 && highest.source === 'https://new.test/upgrades.json')

  globalThis.fetch = async() => { throw new Error('offline') }
  const allFail = await manifestFetch.fetchSignedManifest(
    ['https://a.test/upgrades.json', 'https://b.test/upgrades.json'],
    parsePolicy, getPolicySeq, { timeoutMs: 200, graceMs: 20 },
  )
  ok('多源拉取：全部失败返回 null 并保留错误明细', allFail.list === null && allFail.source === null && allFail.errors.length === 2)

  let aborted = false
  globalThis.fetch = async(url, init) => {
    if (String(url).includes('slow')) {
      return await new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true
          reject(new Error('aborted'))
        })
      })
    }
    return makeFetchRes(upgradeText)
  }
  const startedAt = Date.now()
  const fast = await manifestFetch.fetchSignedManifest(
    ['https://slow.test/upgrades.json', 'https://fast.test/upgrades.json'],
    parsePolicy, getPolicySeq, { timeoutMs: 1000, graceMs: 30 },
  )
  ok('多源拉取：首个有效结果收尾后中止慢源，不被慢源拖住', fast.list?.seq === 1 && aborted && Date.now() - startedAt < 500)
} finally {
  globalThis.fetch = realFetch
}

// ---------- codec 往返 ----------
const sample = '授权码-中文-ASCII-123'
ok('utf8 往返', codec.bytesToUtf8(codec.utf8ToBytes(sample)) === sample)
const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
ok('base64url 往返', Buffer.compare(Buffer.from(codec.base64UrlDecode(codec.base64UrlEncode(bytes))), Buffer.from(bytes)) === 0)
ok('hex 往返', codec.bytesToHex(codec.hexToBytes('00ff10ab')) === '00ff10ab')
ok('base32 往返', Buffer.compare(Buffer.from(codec.base32Decode(codec.base32Encode(bytes))), Buffer.from(bytes)) === 0)

// ---------- 与仓库内真实产物对账 ----------
const fs = await import('node:fs')
const pubTs = fs.readFileSync(path.join(REPO_ROOT, 'src/core/license/pubkey.ts'), 'utf8')
const realPub = pubTs.match(/LICENSE_PUBLIC_KEY_HEX = '([0-9a-f]+)'/)?.[1]
ok('pubkey.ts 里公钥是合法 32 字节 hex', !!realPub && realPub.length === 64 && /^[0-9a-f]+$/.test(realPub))

const revokedPath = path.join(REPO_ROOT, 'licensing/revoked.json')
if (fs.existsSync(revokedPath)) {
  const raw = fs.readFileSync(revokedPath, 'utf8')
  const real = await verify.parseRevokeList(raw, realPub)
  ok('仓库内 licensing/revoked.json 用内置公钥验签通过', !!real.list)
} else {
  ok('licensing/revoked.json 存在', false)
}

const upgradesPath = path.join(REPO_ROOT, 'licensing/upgrades.json')
if (fs.existsSync(upgradesPath)) {
  const raw = fs.readFileSync(upgradesPath, 'utf8')
  const real = await verify.parseUpgradePolicy(raw, realPub)
  ok('仓库内 licensing/upgrades.json 用内置公钥验签通过且默认拒绝', !!real.list && real.list.defaultAllow === false)
} else {
  ok('licensing/upgrades.json 存在', false)
}

console.log(`\n自测通过：${passed} 项`)
