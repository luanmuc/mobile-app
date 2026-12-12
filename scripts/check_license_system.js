#!/usr/bin/env node
/**
 * 离线授权系统门禁（E-license）
 *
 * 这一项不是"读源码找关键字"那么轻：它会把授权链路真的跑一遍——
 *   1) 用临时密钥目录走完 keygen → issue → verify → revoke → publish → 再 verify 的全流程；
 *   2) 跑 scripts/license/selftest.mjs（设备码/验签/篡改/过期/吊销/seq 回滚，共 29 项真断言）；
 *   3) 静态防回归：门禁调用点、弹窗注册、仓库内 revoked.json 前缀，别被人误删。
 *
 * 为什么值得做成门禁：授权链路一旦静默失效（比如有人把 isUnlocked 的早返回删了），
 * 表现是"App 一切正常"，只有把包发给别人时才发现谁都能用。这种缺陷不能靠肉眼 review。
 */
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const assert = require('assert')
const { execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const NODE_FLAGS = ['--experimental-strip-types', '--no-warnings']

let checks = 0
const failures = []
// ID 前缀 L：台账（docs/AUDIT_PLAN.md 6b/6c）靠「✓ L1 …」抓断言身份，别改成无 ID 的输出
const run = (id, name, fn) => {
  try {
    fn()
    checks++
    console.log(`  ✓ ${id} ${name}`)
  } catch (e) {
    failures.push({ id, name, message: e && e.message ? e.message : String(e) })
    console.error(`  ✗ ${id} ${name}`)
    console.error(`    ${e && e.message ? e.message : e}`)
  }
}

const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8')
const node = (args, opts = {}) => execFileSync(process.execPath, [...NODE_FLAGS, ...args], {
  cwd: ROOT,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  ...opts,
})

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-license-'))

console.log('离线授权：门禁')

// ---------- 1. 真跑一遍签发/吊销全流程 ----------
run('L1', 'CLI 全流程：keygen → issue → verify → revoke → publish', () => {
  const keyDir = path.join(tmpDir, 'keys')
  node([path.join('scripts/license/lx-license.mjs'), 'keygen', '--dir', keyDir])

  const device = node(['--input-type=module', '-e', `
    const c = await import('./src/core/license/codec.ts')
    const v = await import('./src/core/license/verify.ts')
    process.stdout.write(v.deriveDeviceCodeFromMaterial('gate-device-1'))
  `]).trim()
  assert.match(device, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/, '设备码格式不对')

  const issued = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--note', '门禁', '--dir', keyDir])
  const code = issued.split('\n')[0].trim()
  assert.ok(code.startsWith('LXLIC1.'), '授权码前缀不对')

  const verified = node([path.join('scripts/license/lx-license.mjs'), 'verify', '--device', device, '--code', code, '--dir', keyDir])
  assert.match(verified, /^OK /, '正常码应验签通过')

  // 复制错一位必须验不过。注意别改最后一个字符：base64url 末尾字符有未用到的尾位，
  // 改它可能解出同样的字节（这里刻意改倒数第 5 位，落在有效位上）
  const at = code.length - 5
  const tampered = code.slice(0, at) + (code[at] === 'A' ? 'B' : 'A') + code.slice(at + 1)
  let tamperRejected = false
  try {
    node([path.join('scripts/license/lx-license.mjs'), 'verify', '--device', device, '--code', tampered, '--dir', keyDir])
  } catch (e) {
    tamperRejected = /FAIL/.test(String(e.stderr) + String(e.stdout))
  }
  assert.ok(tamperRejected, '改一个字符的码必须被拒')

  // --out 指到临时目录：门禁绝不写业务文件
  const revokedOut = path.join(tmpDir, 'revoked.json')
  const revoked = node([path.join('scripts/license/lx-license.mjs'), 'revoke', '--device', device, '--reason', '门禁', '--dir', keyDir, '--out', revokedOut])
  assert.match(revoked, /已吊销/, '吊销应成功')
  const revokedText = fs.readFileSync(revokedOut, 'utf8').trim()
  assert.ok(revokedText.startsWith('LXREV1.'), '吊销清单前缀不对')

  // 清单确实点名了这台设备：用临时目录里的公钥验签并检查命中
  const hit = node(['--input-type=module', '-e', `
    import fs from 'node:fs'
    const v = await import('./src/core/license/verify.ts')
    const pub = fs.readFileSync(${JSON.stringify(path.join(keyDir, 'license.pub'))}, 'utf8').trim()
    const text = fs.readFileSync(${JSON.stringify(revokedOut)}, 'utf8')
    const { list } = await v.parseRevokeList(text, pub)
    if (!list) throw new Error('验签失败')
    const hit = v.isRevokedBy(list, { dev: ${JSON.stringify(device)}, id: 'x' })
    const miss = v.isRevokedBy(list, { dev: '0QGG-HXTZ-ME28-FV9X', id: 'y' })
    process.stdout.write(JSON.stringify({ hit, miss, seq: list.seq }))
  `])
  const parsed = JSON.parse(hit)
  assert.strictEqual(parsed.hit, true, '吊销清单应命中该设备')
  assert.strictEqual(parsed.miss, false, '吊销清单不应误伤其它设备')
  assert.ok(parsed.seq >= 1, '吊销清单 seq 应递增')
})

// ---------- 3. 密码学自测 ----------
run('L2', 'selftest.mjs：设备码/验签/篡改/过期/吊销/回滚 全通过', () => {
  const out = node([path.join('scripts/license/selftest.mjs')])
  assert.match(out, /自测通过：(\d+) 项/, '自测没跑完')
  const passed = Number(out.match(/自测通过：(\d+) 项/)[1])
  assert.ok(passed >= 29, `自测项数缩水（${passed} < 29），有用例被删`)
})

// ---------- 4. 静态防回归 ----------
run('L3', '门禁调用点仍在音源加载前（isUnlocked 早返回）', () => {
  const src = read('src/core/init/userApi/index.ts')
  const gateIdx = src.indexOf('if (!await isUnlocked())')
  const listIdx = src.indexOf('const userApiList = await getUserApiList()')
  assert.ok(gateIdx > 0, '门禁调用点被删了')
  assert.ok(listIdx > 0, '找不到音源列表加载点')
  assert.ok(gateIdx < listIdx, '门禁必须在加载音源列表之前')
  assert.ok(/setUserApiList\(\[\]\)/.test(src.slice(gateIdx, gateIdx + 400)), '未授权时应清空音源列表')
})

run('L8', '播放取链处也有门禁（防内置 SDK / URL 缓存绕过）', () => {
  const src = read('src/core/music/online.ts')
  const gateIdx = src.indexOf('if (!await isUnlocked())')
  assert.ok(gateIdx > 0, 'online.ts 取链门禁被删了：未授权用户可继续用内置 SDK 播放')
  assert.ok(gateIdx < src.indexOf('isPlaybackSourceEnabled('), '门禁必须早于取链与缓存命中')
})

run('L4', '激活弹窗已注册并可被启动链调用', () => {
  assert.ok(/LICENSE_MODAL = 'lxm.LicenseModal'/.test(read('src/navigation/screenNames.ts')), 'screenNames 未注册')
  assert.ok(/registerComponent\(LICENSE_MODAL/.test(read('src/navigation/registerScreens.tsx')), 'registerScreens 未注册')
  assert.ok(/showLicenseModal/.test(read('src/core/init/index.ts')), '启动链未调用激活弹窗')
  assert.ok(/export const showLicenseModal/.test(read('src/navigation/utils.ts')), 'showLicenseModal 未实现')
})

run('L5', '原生桥新增 getAndroidId / getAppSignatureSha256', () => {
  const java = read('android/app/src/main/java/cn/toside/music/mobile/utils/UtilsModule.java')
  assert.ok(/public void getAndroidId/.test(java), 'Java 缺 getAndroidId')
  assert.ok(/public void getAppSignatureSha256/.test(java), 'Java 缺 getAppSignatureSha256')
  const js = read('src/utils/nativeModules/utils.ts')
  assert.ok(/export const getAndroidId/.test(js), 'JS 封装缺 getAndroidId')
  assert.ok(/export const getAppSignatureSha256/.test(js), 'JS 封装缺 getAppSignatureSha256')
})

run('L6', '公钥与吊销清单产物格式正确', () => {
  const pubTs = read('src/core/license/pubkey.ts')
  const m = pubTs.match(/LICENSE_PUBLIC_KEY_HEX = '([0-9a-f]{64})'/)
  assert.ok(m, 'pubkey.ts 公钥缺失或长度不对')
  const revoked = read('licensing/revoked.json').trim()
  assert.ok(revoked.startsWith('LXREV1.'), 'revoked.json 前缀不对')
  assert.strictEqual(revoked.split('.').length, 3, 'revoked.json 应为三段式')
})

run('L7', '私钥没有进仓库', () => {
  const suspicious = ['license.key', 'licensing/license.key', 'license-keys/license.key']
  for (const item of suspicious) {
    assert.ok(!fs.existsSync(path.join(ROOT, item)), `仓库里出现了私钥文件：${item}`)
  }
  const gitignore = fs.existsSync(path.join(ROOT, '.gitignore')) ? read('.gitignore') : ''
  assert.ok(/license\.key/.test(gitignore), '.gitignore 未忽略 license.key')
})

try {
  fs.rmSync(tmpDir, { recursive: true, force: true })
} catch {}

console.log('')
const failed = failures.length
if (failed) {
  console.error(`${checks} 通过 / ${failed} 失败（离线授权门禁）`)
  process.exitCode = 1
} else {
  console.log(`${checks} 通过 / 0 失败（离线授权门禁）`)
}
