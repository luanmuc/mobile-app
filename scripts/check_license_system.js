#!/usr/bin/env node
/**
 * 离线授权系统门禁（E-license）
 *
 * 这一项不是"读源码找关键字"那么轻：它会把授权链路真的跑一遍——
 *   1) 用临时密钥目录走完 keygen → issue → verify → revoke → publish → 再 verify 的全流程；
 *   2) 跑 scripts/license/selftest.mjs（设备码/验签/篡改/过期/吊销/seq 回滚，共 50 项真断言）；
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

  const issued = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--name', '门禁手机', '--note', '门禁', '--dir', keyDir])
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

  // R174：签发 --name 写入签名载荷与台账；revoke --name 按设备名定位唯一授权 id 并吊销
  const ledger = JSON.parse(fs.readFileSync(path.join(keyDir, 'issued.json'), 'utf8'))
  assert.strictEqual(ledger[0].deviceName, '门禁手机', 'issue --name 未写入台账 deviceName')
  const issued2 = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--name', '按名吊销', '--dir', keyDir])
  assert.ok(issued2.split('\n')[0].trim().startsWith('LXLIC1.'), '第二条带设备名授权签发失败')
  const ledger2 = JSON.parse(fs.readFileSync(path.join(keyDir, 'issued.json'), 'utf8'))
  const secondId = ledger2[1].id
  assert.strictEqual(ledger2[1].deviceName, '按名吊销', '第二条设备名台账缺失')
  const byNameOut = path.join(tmpDir, 'revoked-by-name.json')
  const byName = node([path.join('scripts/license/lx-license.mjs'), 'revoke', '--name', '按名吊销', '--reason', '门禁按名吊销', '--out', byNameOut, '--dir', keyDir])
  assert.match(byName, /已吊销/, 'revoke --name 应成功')
  const byNameList = node(['--input-type=module', '-e', `
    import fs from 'node:fs'
    const v = await import('./src/core/license/verify.ts')
    const pub = fs.readFileSync(${JSON.stringify(path.join(keyDir, 'license.pub'))}, 'utf8').trim()
    const { list } = await v.parseRevokeList(fs.readFileSync(${JSON.stringify(byNameOut)}, 'utf8'), pub)
    process.stdout.write(JSON.stringify({ licenses: list.licenses, seq: list.seq }))
  `])
  const byNameParsed = JSON.parse(byNameList)
  assert.ok(byNameParsed.licenses.includes(secondId), '按名吊销未写入对应授权 id')
  assert.ok(byNameParsed.seq > parsed.seq, '按名吊销 seq 应递增')
})

// ---------- 3. 密码学自测 ----------
run('L2', 'selftest.mjs：设备码/验签/篡改/过期/吊销/回滚 全通过', () => {
  const out = node([path.join('scripts/license/selftest.mjs')])
  assert.match(out, /自测通过：(\d+) 项/, '自测没跑完')
  const passed = Number(out.match(/自测通过：(\d+) 项/)[1])
  assert.ok(passed >= 50, `自测项数缩水（${passed} < 50），有用例被删`)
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

run('L5', '原生桥新增 getAndroidId / getAppSignatureSha256，设备码稳定派生且不含旧码兼容', () => {
  const java = read('android/app/src/main/java/cn/toside/music/mobile/utils/UtilsModule.java')
  assert.ok(/public void getAndroidId/.test(java), 'Java 缺 getAndroidId')
  assert.ok(/public void getAppSignatureSha256/.test(java), 'Java 缺 getAppSignatureSha256')
  const js = read('src/utils/nativeModules/utils.ts')
  assert.ok(/export const getAndroidId/.test(js), 'JS 封装缺 getAndroidId')
  assert.ok(/export const getAppSignatureSha256/.test(js), 'JS 封装缺 getAppSignatureSha256')
  const license = read('src/core/license/index.ts')
  const getDeviceCodeFn = license.match(/export const getDeviceCode = [\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(/buildStableDeviceMaterial\(androidId, sigSha\)/.test(getDeviceCodeFn), 'getDeviceCode 未用稳定设备码原料')
  assert.ok(/buildFallbackDeviceMaterial/.test(getDeviceCodeFn), '原生标识缺失兜底缺失')
  assert.ok(!/getLegacyDeviceCode/.test(license), '旧版设备码兼容验签应已移除')
  assert.ok(/getDeviceName\(\)/.test(license), '授权状态未读取本机设备名')
})

run('L6', '公钥与吊销清单产物格式正确', () => {
  const pubTs = read('src/core/license/pubkey.ts')
  const m = pubTs.match(/LICENSE_PUBLIC_KEY_HEX = '([0-9a-f]{64})'/)
  assert.ok(m, 'pubkey.ts 公钥缺失或长度不对')
  const revoked = read('licensing/revoked.json').trim()
  assert.ok(revoked.startsWith('LXREV1.'), 'revoked.json 前缀不对')
  assert.strictEqual(revoked.split('.').length, 3, 'revoked.json 应为三段式')
})

run('L9', '签发默认生成二维码（--qr 指定路径/--no-qr 关闭），内容预检/归一化正常', () => {
  const keyDir = path.join(tmpDir, 'keys-qr')
  node([path.join('scripts/license/lx-license.mjs'), 'keygen', '--dir', keyDir])
  const device = node(['--input-type=module', '-e', `
    const v = await import('./src/core/license/verify.ts')
    process.stdout.write(v.deriveDeviceCodeFromMaterial('gate-device-qr'))
  `]).trim()
  const qrOut = path.join(tmpDir, 'activation.png')
  const issued = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--note', '门禁二维码', '--qr', qrOut, '--dir', keyDir])
  const code = issued.split('\n')[0].trim()
  assert.ok(code.startsWith('LXLIC1.'), '带 --qr 时首行仍应是激活码文本')
  assert.ok(fs.existsSync(qrOut), '--qr 未生成二维码文件')
  const png = fs.readFileSync(qrOut)
  assert.ok(png.length > 500, '二维码 PNG 太小')
  assert.deepStrictEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], '二维码文件不是 PNG（魔数不对）')
  const res = JSON.parse(node(['--input-type=module', '-e', `
    const c = await import('./src/core/license/codec.ts')
    const code = ${JSON.stringify(code)}
    process.stdout.write(JSON.stringify({
      valid: c.isLicenseCodeText(code),
      spaced: c.isLicenseCodeText('  ' + code.slice(0, 24) + '\\n' + code.slice(24) + '  '),
      rejectedUrl: c.isLicenseCodeText('https://example.com'),
      rejectedTwoParts: c.isLicenseCodeText('LXLIC1.abc'),
      normalized: c.normalizeLicenseScanText(' ' + code.slice(0, 10) + '\\n\\t' + code.slice(10) + ' ') === code,
    }))
  `]))
  assert.strictEqual(res.valid, true, '签发内容应通过激活码形态预检')
  assert.strictEqual(res.spaced, true, '二维码/相机带入的空白应被容忍')
  assert.strictEqual(res.rejectedUrl, false, '非激活码 URL 必须被拒')
  assert.strictEqual(res.rejectedTwoParts, false, '两段式垃圾必须被拒')
  assert.strictEqual(res.normalized, true, '归一化应去掉全部空白')
  // 默认签发不传 --qr 也应同时生成二维码到 <私钥目录>/qr/<授权ID>.png
  const issuedDefault = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--name', '默认二维码', '--dir', keyDir])
  const defaultQr = path.join(keyDir, 'qr', 'LX-' + device.replace(/-/g, '').slice(0, 8) + '-2.png')
  assert.ok(issuedDefault.includes('默认二维码') && fs.existsSync(defaultQr), '默认签发未同时生成二维码')
  const issuedNoQr = node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', device, '--no-qr', '--dir', keyDir])
  const noQr = path.join(keyDir, 'qr', 'LX-' + device.replace(/-/g, '').slice(0, 8) + '-3.png')
  assert.ok(!issuedNoQr.includes('二维码：') && !fs.existsSync(noQr), '--no-qr 关闭二维码无效')
})

run('L10', '扫码激活链路：原生桥/相机权限/ZXing 依赖/激活页按钮齐全', () => {
  const java = read('android/app/src/main/java/cn/toside/music/mobile/utils/UtilsModule.java')
  assert.ok(/public void scanQrCode\(Promise promise\)/.test(java), 'UtilsModule 缺 scanQrCode 原生桥')
  assert.ok(/IntentIntegrator\.QR_CODE/.test(java), '扫码桥未限定二维码格式')
  assert.ok(/MISSING_CAMERA_PERMISSION/.test(java), '扫码桥未处理拒绝相机权限的结果')
  assert.ok(/public static void handleQrScanActivityResult/.test(java), '扫码桥缺 Activity 结果转发')
  assert.ok(/handleQrScanActivityResult/.test(read('android/app/src/main/java/cn/toside/music/mobile/MainActivity.java')), 'MainActivity 未转发扫码结果')
  assert.ok(/android\.permission\.CAMERA/.test(read('android/app/src/main/AndroidManifest.xml')), 'AndroidManifest 缺 CAMERA 权限')
  assert.ok(/com\.journeyapps:zxing-android-embedded:4\.3\.0/.test(read('android/app/build.gradle')), 'build.gradle 缺 ZXing 离线扫码依赖')
  assert.ok(/export const scanQrCode/.test(read('src/utils/nativeModules/utils.ts')), 'JS 封装缺 scanQrCode')
  const modal = read('src/navigation/components/LicenseModal.tsx')
  assert.ok(/handleScan/.test(modal) && /await scanQrCode\(\)/.test(modal), '激活页缺扫码按钮逻辑')
  assert.ok(/submitCode\(text\)/.test(modal), '扫码后未复用同一激活校验入口')
  assert.ok(/<TextInput/.test(modal) && /handleActivate/.test(modal), '原有粘贴激活入口被误删')
  assert.ok(/export \{ isLicenseCodeText, normalizeLicenseScanText \}/.test(read('src/core/license/index.ts')), 'license 入口未导出扫码内容预检 helper')
  assert.ok(/清除软件数据后设备码不变/.test(modal), '激活页未说明清数据设备码不变')
  assert.ok(/本机设备名：/.test(modal), '激活页未显示本机设备名')
  assert.ok(/设备名：\$\{status\.deviceName/.test(modal), '复制设备信息未包含设备名')
})

run('L11', '升级与激活码绑定：默认全拒绝 / 默认列表 / 单版本白名单与拒绝 / 吊销不可加白', () => {
  const keyDir = path.join(tmpDir, 'keys-upgrade')
  node([path.join('scripts/license/lx-license.mjs'), 'keygen', '--dir', keyDir])
  const derive = label => node(['--input-type=module', '-e', `
    const v = await import('./src/core/license/verify.ts')
    process.stdout.write(v.deriveDeviceCodeFromMaterial(${JSON.stringify(label)}))
  `]).trim()
  const devA = derive('upgrade-device-A')
  const devB = derive('upgrade-device-B')
  const devC = derive('upgrade-device-C')
  node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', devA, '--name', '升级测试手机A', '--dir', keyDir])
  node([path.join('scripts/license/lx-license.mjs'), 'issue', '--device', devB, '--name', '升级测试手机B', '--dir', keyDir])
  const ledger = JSON.parse(fs.readFileSync(path.join(keyDir, 'issued.json'), 'utf8'))
  const idA = ledger[0].id
  const idB = ledger[1].id
  const pub = fs.readFileSync(path.join(keyDir, 'license.pub'), 'utf8').trim()
  const upOut = path.join(tmpDir, 'upgrades.json')
  const inspect = () => JSON.parse(node(['--input-type=module', '-e', `
    import fs from 'node:fs'
    const v = await import('./src/core/license/verify.ts')
    const pub = ${JSON.stringify(pub)}
    if (!fs.existsSync(${JSON.stringify(upOut)})) process.stdout.write(JSON.stringify({ empty: true }))
    else {
      const res = await v.parseUpgradePolicy(fs.readFileSync(${JSON.stringify(upOut)}, 'utf8'), pub)
      if (!res.list) throw new Error(res.error)
      const p = res.list
      const ev = (version, licenseId, deviceCode) => v.evaluateUpgradePolicy(p, version, { licenseId, deviceCode })
      process.stdout.write(JSON.stringify({
        seq: p.seq,
        defaultAllow: p.defaultAllow,
        allowLicenses: p.allowLicenses,
        allowDevices: p.allowDevices,
        denyDevices: p.denyDevices,
        releases: p.releases,
        initialDeny: ev('1.9.5-b6', ${JSON.stringify(idA)}, ${JSON.stringify(devA)}),
        allowA: ev('1.9.5-b6', ${JSON.stringify(idA)}, ${JSON.stringify(devA)}),
        denyAOnB6: ev('1.9.5-b6', ${JSON.stringify(idA)}, ${JSON.stringify(devA)}),
        allowAOnB7: ev('1.9.5-b7', ${JSON.stringify(idA)}, ${JSON.stringify(devA)}),
        allowCOnB7: ev('1.9.5-b7', 'LX-UNKNOWN', ${JSON.stringify(devC)}),
        denyConB7: ev('1.9.5-b7', 'LX-UNKNOWN', ${JSON.stringify(devC)}),
        denyB: ev('1.9.5-b6', ${JSON.stringify(idB)}, ${JSON.stringify(devB)}),
      }))
    }
  `]))

  const emptyList = node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'list', '--dir', keyDir])
  assert.match(emptyList, /默认策略：拒绝/, 'upgrade list 未声明默认拒绝')
  assert.match(emptyList, /默认列表·允许授权ID：（空）/, '初始默认列表应为空')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'publish', '--dir', keyDir, '--out', upOut])
  const initial = inspect()
  assert.strictEqual(initial.defaultAllow, false, '策略清单 defaultAllow 必须为 false')
  assert.strictEqual(initial.allowLicenses.length, 0, '初始默认列表不应有授权')
  assert.strictEqual(initial.initialDeny.allowed, false, '默认列表为空时任何已激活设备都应被拒')
  assert.strictEqual(initial.initialDeny.policy, 'default_deny', '默认拒绝策略标识不对')

  const allowA = node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'allow', '--id', idA, '--dir', keyDir, '--out', upOut])
  assert.match(allowA, /已加入升级允许列表/, 'upgrade allow --id 未成功')
  const afterAllowA = inspect()
  assert.ok(afterAllowA.allowLicenses.includes(idA), '默认列表未写入授权 ID')
  assert.strictEqual(afterAllowA.allowA.allowed, true, '默认列表授权应允许升级')
  assert.strictEqual(afterAllowA.allowA.policy, 'explicit_allow', '默认列表命中的策略标识不对')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'allow', '--name', '升级测试手机B', '--dir', keyDir, '--out', upOut])
  assert.ok(inspect().allowLicenses.includes(idB), 'upgrade allow --name 未解析到授权 ID')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'deny', '--version', '1.9.5-b6', '--id', idA, '--dir', keyDir, '--out', upOut])
  const afterDenyVersion = inspect()
  const b6 = afterDenyVersion.releases.find(r => r.version === '1.9.5-b6')
  assert.ok(b6 && b6.denyLicenses.includes(idA), '单版本拒绝未写入 release.denyLicenses')
  assert.strictEqual(afterDenyVersion.denyAOnB6.allowed, false, '单版本拒绝应屏蔽默认列表授权')
  assert.strictEqual(afterDenyVersion.denyAOnB6.policy, 'explicit_deny', '单版本拒绝策略标识不对')
  assert.strictEqual(afterDenyVersion.allowAOnB7.allowed, true, '单版本拒绝不应影响其它版本')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'allow', '--version', '1.9.5-b7', '--device', devC, '--dir', keyDir, '--out', upOut])
  const afterReleaseAllow = inspect()
  assert.strictEqual(afterReleaseAllow.allowCOnB7.allowed, true, '单版本设备白名单未放行')
  assert.strictEqual(afterReleaseAllow.allowCOnB7.policy, 'explicit_allow', '单版本设备白名单策略标识不对')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'deny', '--device', devC, '--dir', keyDir, '--out', upOut])
  const afterGlobalDeny = inspect()
  assert.ok(afterGlobalDeny.denyDevices.includes(devC), '全局设备拒绝未写入')
  assert.strictEqual(afterGlobalDeny.denyConB7.allowed, false, '全局拒绝必须优先于单版本白名单')
  assert.strictEqual(afterGlobalDeny.denyConB7.policy, 'explicit_deny', '全局拒绝策略标识不对')

  node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'remove', '--id', idB, '--dir', keyDir, '--out', upOut])
  const afterRemove = inspect()
  assert.ok(!afterRemove.allowLicenses.includes(idB), 'upgrade remove 未移出默认列表')
  assert.strictEqual(afterRemove.denyB.allowed, false, '移出默认列表后应恢复默认拒绝')

  const withNames = node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'list', '--dir', keyDir])
  assert.match(withNames, /升级测试手机A/, 'upgrade list 未显示默认列表设备名')
  assert.match(withNames, /单版本覆盖/, 'upgrade list 未显示单版本覆盖')

  // 已吊销授权不能加入升级默认列表
  node([path.join('scripts/license/lx-license.mjs'), 'revoke', '--id', idA, '--reason', '门禁-升级', '--dir', keyDir, '--out', path.join(tmpDir, 'revoked-upgrade.json')])
  let rejected = false
  try {
    node([path.join('scripts/license/lx-license.mjs'), 'upgrade', 'allow', '--id', idA, '--dir', keyDir, '--out', upOut])
  } catch (e) {
    rejected = /已吊销/.test(String(e.stderr) + String(e.stdout))
  }
  assert.ok(rejected, '已吊销授权应被拒绝加入升级默认列表')
})

run('L12', 'App 更新链路接入升级门禁（检查/下载双判定 + 启动顺序 + 默认拒绝清单）', () => {
  const upgrade = read('src/core/license/upgrade.ts')
  assert.ok(/UPGRADE_LIST_URLS/.test(upgrade) && /fetchSignedManifest/.test(upgrade) && /parseUpgradePolicy/.test(upgrade), 'upgrade.ts 未多源拉取/验签升级策略')
  assert.ok(/@license_upgrade_policy_v1/.test(upgrade), 'upgrade.ts 缺本地已验签缓存')
  assert.ok(/shouldApplyRevoke/.test(upgrade), 'upgrade.ts 缺 seq 回滚保护')
  assert.ok(/getLicenseStatus\(\)/.test(upgrade) && /status\.activated/.test(upgrade), 'upgrade.ts 未校验激活/吊销状态')
  assert.ok(/evaluateUpgradePolicy/.test(upgrade), 'upgrade.ts 未调用策略判定')

  const versionCore = read('src/core/version.ts')
  assert.ok(/refreshUpgradePolicy/.test(versionCore), 'checkUpdate 未刷新升级策略')
  assert.ok(/isUpgradeAllowed\(versionInfo\.newVersion\.version\)/.test(versionCore), 'checkUpdate 未按版本判定升级授权')
  assert.ok(/versionInfo\.isLatest = false/.test(versionCore), 'checkUpdate 未重置 isLatest 状态')
  const downloadFn = versionCore.match(/export const downloadUpdate = [\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(/isUpgradeAllowed\(version\)/.test(downloadFn), 'downloadUpdate 缺下载前二次授权判定')
  assert.ok(/downloadNewVersion\(version,/.test(downloadFn), 'downloadUpdate 未使用已判定的版本值')

  const versionUtils = read('src/utils/version.js')
  const downloadUtil = versionUtils.match(/export const downloadNewVersion = async[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(/isUpgradeAllowed\(version\)/.test(downloadUtil), 'downloadNewVersion 缺兜底授权门禁')
  assert.ok(/upgrade_not_authorized/.test(downloadUtil), '未授权下载未抛明确错误码')

  const init = read('src/core/init/index.ts')
  assert.ok(/const revokeReady = refreshRevocation\(\)/.test(init), '启动链未单飞吊销刷新')
  assert.ok(/revokeReady\.then\(async\(\) => \{ await checkUpdate\(\) \}\)/.test(init), '自动检查更新未等待吊销清单刷新，可能给已吊销设备弹升级')

  const manifest = read('licensing/upgrades.json').trim()
  assert.ok(manifest.startsWith('LXUPG1.'), 'licensing/upgrades.json 前缀不对')
  assert.strictEqual(manifest.split('.').length, 3, 'licensing/upgrades.json 应为三段式签名')
  const pubkey = read('src/core/license/pubkey.ts')
  assert.ok(/UPGRADE_LIST_URL = 'https:\/\/raw\.githubusercontent\.com\/luanmuc\/mobile-app\/master\/licensing\/upgrades\.json'/.test(pubkey), '升级策略远端地址不对')
  assert.ok(/UPGRADE_LIST_URLS = \[[\s\S]*cdn\.jsdelivr\.net\/gh\/luanmuc\/mobile-app@master\/licensing\/upgrades\.json[\s\S]*gh-proxy\.com\/https:\/\/raw\.githubusercontent\.com\/luanmuc\/mobile-app\/master\/licensing\/upgrades\.json/.test(pubkey), '升级策略缺少国内镜像')
  const licenseIndex = read('src/core/license/index.ts')
  assert.ok(/REVOKE_LIST_URLS/.test(pubkey) && /fetchSignedManifest\([\s\S]*REVOKE_LIST_URLS/.test(licenseIndex), '吊销清单未接入多源拉取')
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
