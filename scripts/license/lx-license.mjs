#!/usr/bin/env node
/**
 * 离线授权签发工具（发布者本机使用，不进 CI、不读网络）
 *
 *   node scripts/license/lx-license.mjs keygen --dir <私钥目录>
 *   node scripts/license/lx-license.mjs issue --device ABCD-EFGH-JKMN-PQRS [--name "老张的手机"] [--note 张三] [--days 30] [--seq 1] [--qr 输出.png | --no-qr]
 *     （默认同时生成二维码到 <私钥目录>/qr/<授权ID>.png；--qr 可指定路径，--no-qr 可关闭）
 *   node scripts/license/lx-license.mjs revoke --device ABCD-EFGH-JKMN-PQRS [--reason "转卖"] [--seq 2]
 *   node scripts/license/lx-license.mjs revoke --id LX-XXXX [--reason ...] [--seq 2]
 *   node scripts/license/lx-license.mjs revoke --name "老张的手机" [--reason ...] [--seq 2]
 *   node scripts/license/lx-license.mjs verify --device ABCD-... --code "LXLIC1.xxx.yyy"
 *   node scripts/license/lx-license.mjs publish   # 按当前台账重签一份吊销清单（可空）
 *   node scripts/license/lx-license.mjs list
 *
 * 升级授权（默认所有设备都不能自动收到升级，必须显式加入默认列表）：
 *   node scripts/license/lx-license.mjs upgrade list
 *   node scripts/license/lx-license.mjs upgrade allow --id LX-XXXX | --name "设备名" | --device ABCD-... [--version 1.9.5-b6]
 *   node scripts/license/lx-license.mjs upgrade deny  ... [--version 1.9.5-b6]   # 临时屏蔽某个版本
 *   node scripts/license/lx-license.mjs upgrade remove ... [--version 1.9.5-b6]
 *   node scripts/license/lx-license.mjs upgrade publish   # 按本地 upgrade-state.json 重签 licensing/upgrades.json
 *
 *   - 不带 --version（或 --version *）操作「默认列表」，对所有版本生效；
 *   - 带 --version 只对该精确版本叠加白名单或黑名单（deny 优先，可用于临时屏蔽默认列表里的设备）；
 *   - 全局拒绝 > 单版本拒绝 > 默认列表/单版本允许 > 默认拒绝；未激活/已吊销/已过期设备一律拒绝。
 *
 * 约定：
 * - 私钥只落在 --dir（默认 ~/.lx-license），永不进仓库；仓库里只有公钥与签名后的吊销清单。
 * - 授权台账（谁、哪台设备、什么时候签的）也存在 --dir 下，避免把设备码/人名提交到公开仓库。
 * - 本脚本与 App 共用 src/core/license/{codec,verify}.ts，靠 node --experimental-strip-types 直接加载，
 *   防止"工具签得出来、App 验不过"的两套口径。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..')
const DEFAULT_KEY_DIR = process.env.LX_LICENSE_DIR || path.join(os.homedir(), '.lx-license')
const REVOKED_OUT = path.join(REPO_ROOT, 'licensing', 'revoked.json')
const UPGRADES_OUT = path.join(REPO_ROOT, 'licensing', 'upgrades.json')
const PUBKEY_TS = path.join(REPO_ROOT, 'src', 'core', 'license', 'pubkey.ts')

const loadLib = async() => {
  const codec = await import(path.join(REPO_ROOT, 'src/core/license/codec.ts'))
  const verify = await import(path.join(REPO_ROOT, 'src/core/license/verify.ts'))
  return { codec, verify }
}

const parseArgs = (argv) => {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i]
    if (item.startsWith('--')) {
      const key = item.slice(2)
      const next = argv[i + 1]
      if (next == null || next.startsWith('--')) out[key] = true
      else {
        out[key] = next
        i++
      }
    } else out._.push(item)
  }
  return out
}

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true, mode: 0o700 })

const readKey = (dir) => {
  const file = path.join(dir, 'license.key')
  if (!fs.existsSync(file)) throw new Error(`找不到私钥：${file}（先跑 keygen，或把已有的 license.key 放回去）`)
  return fs.readFileSync(file, 'utf8').trim()
}

const readPub = (dir) => {
  const file = path.join(dir, 'license.pub')
  if (!fs.existsSync(file)) throw new Error(`找不到公钥：${file}`)
  return fs.readFileSync(file, 'utf8').trim()
}

const readJson = (file, fallback) => {
  if (!fs.existsSync(file)) return fallback
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

const writeJson = (file, data) => {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}

const LEDGER = (dir) => path.join(dir, 'issued.json')
const REVOKE_STATE = (dir) => path.join(dir, 'revoked-state.json')
const UPGRADE_STATE = (dir) => path.join(dir, 'upgrade-state.json')

const blankUpgradeState = () => ({
  v: 1,
  seq: 0,
  updatedAt: '',
  defaultAllow: false,
  allowLicenses: [],
  allowDevices: [],
  denyLicenses: [],
  denyDevices: [],
  releases: [],
  history: [],
})

const normalizeStringList = (value) => Array.isArray(value) ? value.filter(item => typeof item === 'string') : []

const normalizeUpgradeState = (raw) => {
  const state = { ...blankUpgradeState(), ...(raw && typeof raw === 'object' ? raw : {}) }
  state.v = 1
  state.defaultAllow = false
  state.seq = Number.isFinite(Number(state.seq)) ? Number(state.seq) : 0
  for (const key of ['allowLicenses', 'allowDevices', 'denyLicenses', 'denyDevices']) {
    state[key] = [...new Set(normalizeStringList(state[key]))]
  }
  state.releases = Array.isArray(state.releases) ? state.releases
    .filter(item => item && typeof item.version === 'string' && item.version.trim())
    .map(item => ({
      version: item.version.trim(),
      allowLicenses: [...new Set(normalizeStringList(item.allowLicenses))],
      allowDevices: [...new Set(normalizeStringList(item.allowDevices))],
      denyLicenses: [...new Set(normalizeStringList(item.denyLicenses))],
      denyDevices: [...new Set(normalizeStringList(item.denyDevices))],
    })) : []
  state.history = Array.isArray(state.history) ? state.history : []
  return state
}

const buildUpgradePolicy = (state) => ({
  v: 1,
  seq: state.seq,
  updatedAt: state.updatedAt || new Date().toISOString(),
  defaultAllow: false,
  allowLicenses: state.allowLicenses,
  allowDevices: state.allowDevices,
  denyLicenses: state.denyLicenses,
  denyDevices: state.denyDevices,
  releases: state.releases.map(item => ({
    version: item.version,
    allowLicenses: item.allowLicenses,
    allowDevices: item.allowDevices,
    denyLicenses: item.denyLicenses,
    denyDevices: item.denyDevices,
  })),
})

const isLicenseRevoked = (revokeState, item) =>
  revokeState.licenses.includes(item.id) || revokeState.devices.includes(item.dev)

const isLicenseExpired = (item) => !!item.exp && item.exp * 1000 < Date.now()

const ensureLicenseUsableForUpgrade = (item, revokeState) => {
  if (isLicenseRevoked(revokeState, item)) throw new Error(`授权 ${item.id} 已吊销，不能加入/保留在升级授权中（吊销设备一律收不到升级）`)
  if (isLicenseExpired(item)) throw new Error(`授权 ${item.id} 已过期，不能加入/保留在升级授权中`)
}

const resolveUpgradeTarget = (args, codec, ledger, revokeState, { checkUsable = true } = {}) => {
  const hasId = args.id && args.id !== true
  const hasDev = args.device && args.device !== true
  const rawName = args.name && args.name !== true ? args.name : (args['device-name'] && args['device-name'] !== true ? args['device-name'] : '')
  const count = [hasId, hasDev, !!rawName].filter(Boolean).length
  if (count !== 1) throw new Error('需要且只能指定 --id、--device 或 --name（设备名）之一')
  if (hasId) {
    const id = String(args.id).trim()
    const item = ledger.find(entry => entry.id === id)
    if (checkUsable) {
      if (!item) throw new Error(`授权台账找不到授权 ID：${id}（先用 list 查看已签发授权）`)
      ensureLicenseUsableForUpgrade(item, revokeState)
    }
    return { kind: 'license', value: id, deviceName: item?.deviceName }
  }
  if (hasDev) {
    const dev = normalizeDevice(codec, args.device)
    if (checkUsable && revokeState.devices.includes(dev)) throw new Error(`设备码 ${dev} 已被吊销，不能加入升级授权`)
    const item = ledger.find(entry => entry.dev === dev)
    return { kind: 'device', value: dev, deviceName: item?.deviceName }
  }
  const name = String(rawName).trim()
  const matches = ledger.filter(item => item.deviceName === name)
  if (!matches.length) throw new Error(`找不到设备名：${name}（先用 list 查看已登记的设备名，或改用 --id / --device）`)
  if (matches.length > 1) {
    throw new Error(`设备名「${name}」对应 ${matches.length} 条授权，请改用 --id 指定：${matches.map(item => item.id).join(', ')}`)
  }
  if (checkUsable) ensureLicenseUsableForUpgrade(matches[0], revokeState)
  return { kind: 'license', value: matches[0].id, deviceName: matches[0].deviceName }
}

const getUpgradeScope = (state, version) => {
  if (!version) return { scope: state, label: '默认列表（所有版本）' }
  let item = state.releases.find(r => r.version === version)
  if (!item) {
    item = { version, allowLicenses: [], allowDevices: [], denyLicenses: [], denyDevices: [] }
    state.releases.push(item)
  }
  return { scope: item, label: `版本 ${version}` }
}

const emptyUpgradeRelease = (item) =>
  !item.allowLicenses.length && !item.allowDevices.length && !item.denyLicenses.length && !item.denyDevices.length

const cmdUpgrade = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const op = args._[1] || 'list'
  const { codec, verify } = await loadLib()
  const ledger = readJson(LEDGER(dir), [])
  const revokeState = readJson(REVOKE_STATE(dir), { seq: 0, devices: [], licenses: [], history: [] })
  const state = normalizeUpgradeState(readJson(UPGRADE_STATE(dir), blankUpgradeState()))

  if (op === 'list' || op === 'show') {
    const licenseTag = (id) => {
      const item = ledger.find(entry => entry.id === id)
      const tags = []
      if (item?.deviceName) tags.push(item.deviceName)
      if (revokeState.licenses.includes(id) || (item && revokeState.devices.includes(item.dev))) tags.push('已吊销')
      else if (item && isLicenseExpired(item)) tags.push('已过期')
      return tags.length ? `${id}（${tags.join('，')}）` : id
    }
    const deviceTag = (dev) => {
      const item = ledger.find(entry => entry.dev === dev)
      const tags = []
      if (item?.deviceName) tags.push(item.deviceName)
      if (revokeState.devices.includes(dev)) tags.push('已吊销')
      return tags.length ? `${dev}（${tags.join('，')}）` : dev
    }
    const fmt = (items, isDevice) => items.length
      ? items.map(item => isDevice ? deviceTag(item) : licenseTag(item)).join(', ')
      : '（空）'
    console.log('默认策略：拒绝（defaultAllow=false，所有设备默认不自动收到升级）')
    console.log(`默认列表·允许授权ID：${fmt(state.allowLicenses, false)}`)
    console.log(`默认列表·允许设备码：${fmt(state.allowDevices, true)}`)
    console.log(`默认拒绝·授权ID：${fmt(state.denyLicenses, false)}`)
    console.log(`默认拒绝·设备码：${fmt(state.denyDevices, true)}`)
    if (!state.releases.length) console.log('单版本覆盖：（无）')
    else {
      console.log('单版本覆盖：')
      for (const item of state.releases) {
        console.log(`  v${item.version} 允许授权=${fmt(item.allowLicenses, false)} 允许设备=${fmt(item.allowDevices, true)} 拒绝授权=${fmt(item.denyLicenses, false)} 拒绝设备=${fmt(item.denyDevices, true)}`)
      }
    }
    console.log(`当前已签名策略 seq=${state.seq}（远端生效文件：licensing/upgrades.json）`)
    return
  }

  if (op === 'publish') {
    const priv = readKey(dir)
    const policy = buildUpgradePolicy(state)
    const text = await verify.buildUpgradePolicyText(policy, priv)
    const check = await verify.parseUpgradePolicy(text, readPub(dir))
    if (!check.list) throw new Error(`升级策略自校验失败：${check.error}`)
    const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : UPGRADES_OUT
    fs.mkdirSync(path.dirname(outFile), { recursive: true })
    fs.writeFileSync(outFile, `${text}\n`)
    if (!args.updatedAt && !state.updatedAt) {
      state.updatedAt = policy.updatedAt
      writeJson(UPGRADE_STATE(dir), state)
    }
    console.log(`已写入 ${path.relative(process.cwd(), outFile)}（seq ${policy.seq}，默认列表授权 ${policy.allowLicenses.length} / 设备 ${policy.allowDevices.length}，单版本覆盖 ${policy.releases.length}）`)
    console.log('提交并推送 licensing/upgrades.json 后，App 下次检查更新拉取生效。')
    return
  }

  if (!['allow', 'deny', 'remove'].includes(op)) {
    throw new Error('upgrade 子命令：list | publish | allow | deny | remove [--version 版本] [--id 授权ID | --device 设备码 | --name 设备名]')
  }

  const priv = readKey(dir)
  const target = resolveUpgradeTarget(args, codec, ledger, revokeState, { checkUsable: op !== 'remove' })
  const version = args.version && args.version !== true && String(args.version).trim() !== '*' ? String(args.version).trim() : ''
  if (version && !/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(version)) {
    throw new Error(`--version 格式不合法：${version}（示例：1.9.5-b6；不填或 * 表示默认列表）`)
  }
  const { scope, label } = getUpgradeScope(state, version)
  const allowKey = target.kind === 'license' ? 'allowLicenses' : 'allowDevices'
  const denyKey = target.kind === 'license' ? 'denyLicenses' : 'denyDevices'
  const removeItem = (key) => { scope[key] = scope[key].filter(item => item !== target.value) }
  const addItem = (key) => { if (!scope[key].includes(target.value)) scope[key].push(target.value) }
  const before = JSON.stringify(scope)

  if (op === 'allow') {
    removeItem(denyKey)
    addItem(allowKey)
  } else if (op === 'deny') {
    removeItem(allowKey)
    addItem(denyKey)
  } else {
    removeItem(allowKey)
    removeItem(denyKey)
  }
  // remove 后若该版本的覆盖项已空，直接删掉条目，保持策略干净
  if (version && emptyUpgradeRelease(state.releases.find(r => r.version === version))) {
    state.releases = state.releases.filter(r => r.version !== version)
  }
  if (!version && JSON.stringify(scope) === before) {
    console.log(`无需变更：${target.kind === 'license' ? '授权' : '设备'} ${target.value} 在${label}中已是目标状态（seq ${state.seq}）`)
    return
  }

  state.seq += 1
  state.updatedAt = new Date().toISOString()
  state.history.push({
    seq: state.seq,
    action: op,
    scope: version || '*',
    target: `${target.kind}:${target.value}`,
    at: state.updatedAt,
  })
  const policy = buildUpgradePolicy(state)
  const text = await verify.buildUpgradePolicyText(policy, priv)
  const check = await verify.parseUpgradePolicy(text, readPub(dir))
  if (!check.list) throw new Error(`升级策略自校验失败：${check.error}`)
  const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : UPGRADES_OUT
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, `${text}\n`)
  writeJson(UPGRADE_STATE(dir), state)
  const actionText = op === 'allow' ? '已加入升级允许列表' : op === 'deny' ? '已加入升级拒绝列表' : '已移出升级允许/拒绝列表'
  const nameText = target.deviceName ? `（${target.deviceName}）` : ''
  console.log(`${actionText}：${target.kind === 'license' ? '授权' : '设备'} ${target.value}${nameText} · ${label}（seq ${state.seq}）`)
  console.log(`→ ${path.relative(process.cwd(), outFile)}`)
  console.log('提交并推送 licensing/upgrades.json 后生效；默认策略始终为拒绝，仅列表中的授权可收到升级。')
}

const cmdKeygen = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  ensureDir(dir)
  const keyFile = path.join(dir, 'license.key')
  if (fs.existsSync(keyFile) && !args.force) {
    throw new Error(`已存在私钥 ${keyFile}；真要换钥请加 --force（旧激活码会全部失效）`)
  }
  const ed = await import('@noble/ed25519')
  const { sha512 } = await import('@noble/hashes/sha512')
  ed.etc.sha512Async = async(m) => sha512(m)
  const priv = ed.utils.randomPrivateKey ? ed.utils.randomPrivateKey() : ed.randomSecretKey()
  const pub = await ed.getPublicKeyAsync(priv)
  const privHex = Buffer.from(priv).toString('hex')
  const pubHex = Buffer.from(pub).toString('hex')
  fs.writeFileSync(keyFile, `${privHex}\n`, { mode: 0o600 })
  fs.writeFileSync(path.join(dir, 'license.pub'), `${pubHex}\n`, { mode: 0o644 })
  console.log(`私钥: ${keyFile}（600，勿外传/勿入仓）`)
  console.log(`公钥: ${pubHex}`)
  console.log(`\n把公钥写进 ${path.relative(process.cwd(), PUBKEY_TS)} 的 LICENSE_PUBLIC_KEY_HEX 后重新出包。`)
}

const normalizeDevice = (codec, raw) => {
  if (!raw || raw === true) throw new Error('缺少 --device')
  if (!codec.isValidDeviceCode(raw)) throw new Error(`设备码格式不对（应为 16 位、分组 4-4-4-4）：${raw}`)
  return codec.formatDeviceCode(raw)
}

const cmdIssue = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const { codec, verify } = await loadLib()
  const priv = readKey(dir)
  const dev = normalizeDevice(codec, args.device)
  const ledger = readJson(LEDGER(dir), [])
  const seq = args.seq && args.seq !== true ? Number(args.seq) : ledger.length + 1
  const id = args.id && args.id !== true ? String(args.id) : `LX-${dev.replace(/-/g, '').slice(0, 8)}-${seq}`
  const days = args.days && args.days !== true ? Number(args.days) : 0
  const now = Math.floor(Date.now() / 1000)
  const rawDeviceName = args.name && args.name !== true ? args.name : args['device-name']
  const deviceName = rawDeviceName && rawDeviceName !== true ? String(rawDeviceName).trim() : ''
  if (deviceName.length > 60) throw new Error('设备名过长（最多 60 个字符）')
  const payload = {
    v: 1,
    dev,
    exp: days > 0 ? now + days * 86400 : 0,
    seq,
    id,
    iat: now,
    ...(deviceName ? { deviceName } : {}),
    ...(args.note && args.note !== true ? { note: String(args.note) } : {}),
  }
  const text = await verify.buildLicenseText(payload, priv)
  // 自校验：签完立刻用 App 侧同一份逻辑验一遍，签错当场发现
  const check = await verify.parseLicenseText(text, dev, readPub(dir))
  if (!check.payload) throw new Error(`自校验失败：${check.error}`)
  ledger.push({ ...payload, issuedAt: new Date(now * 1000).toISOString() })
  writeJson(LEDGER(dir), ledger)
  console.log(text)
  console.log(`\n# 授权 id=${id} 设备=${dev}${deviceName ? ` 设备名=${deviceName}` : ''} ${payload.exp ? `到期=${new Date(payload.exp * 1000).toISOString()}` : '永久'}`)
  console.log(`# 允许该授权收到升级（加入默认列表）：node scripts/license/lx-license.mjs upgrade allow --id ${id}`)
  // 默认签发即同时生成二维码（--no-qr 可关闭；--qr 可指定输出路径）
  if (!args['no-qr']) {
    let qrPath
    if (!args.qr) qrPath = path.join(dir, 'qr', `${id}.png`)
    else if (args.qr === true) qrPath = path.resolve(`${id}.png`)
    else qrPath = path.resolve(String(args.qr))
    fs.mkdirSync(path.dirname(qrPath), { recursive: true })
    const qrMod = await import('qrcode')
    const toBuffer = qrMod.toBuffer ?? qrMod.default?.toBuffer
    if (typeof toBuffer !== 'function') throw new Error('qrcode 依赖不可用，无法生成二维码图片')
    const png = await toBuffer(text, { type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 720 })
    fs.writeFileSync(qrPath, png)
    console.log(`# 二维码：${qrPath}`)
  }
}

const cmdRevoke = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const { codec, verify } = await loadLib()
  const priv = readKey(dir)
  const state = readJson(REVOKE_STATE(dir), { seq: 0, devices: [], licenses: [], history: [] })
  const seq = args.seq && args.seq !== true ? Number(args.seq) : state.seq + 1
  let target = ''
  if (args.device && args.device !== true) {
    target = normalizeDevice(codec, args.device)
    if (!state.devices.includes(target)) state.devices.push(target)
  } else if (args.id && args.id !== true) {
    target = String(args.id)
    if (!state.licenses.includes(target)) state.licenses.push(target)
  } else if ((args.name && args.name !== true) || (args['device-name'] && args['device-name'] !== true)) {
    const name = String(args.name && args.name !== true ? args.name : args['device-name']).trim()
    const ledger = readJson(LEDGER(dir), [])
    const matches = ledger.filter(item => item.deviceName === name)
    if (!matches.length) throw new Error(`找不到设备名：${name}（先用 list 查看已登记的设备名）`)
    if (matches.length > 1) {
      throw new Error(`设备名「${name}」对应 ${matches.length} 条授权，请改用 --id 指定：${matches.map(item => item.id).join(', ')}`)
    }
    target = matches[0].id
    if (!state.licenses.includes(target)) state.licenses.push(target)
  } else {
    throw new Error('需要 --device、--id 或 --name（设备名）')
  }
  state.seq = seq
  state.history.push({ seq, target, reason: args.reason && args.reason !== true ? String(args.reason) : '', at: new Date().toISOString() })

  const list = {
    v: 1,
    seq,
    updatedAt: new Date().toISOString(),
    devices: state.devices,
    licenses: state.licenses,
  }
  const text = await verify.buildRevokeText(list, priv)
  const check = await verify.parseRevokeList(text, readPub(dir))
  if (!check.list) throw new Error(`吊销清单自校验失败：${check.error}`)

  const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : REVOKED_OUT
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, `${text}\n`)
  writeJson(REVOKE_STATE(dir), state)
  console.log(`已吊销 ${target}（seq ${seq}）→ ${path.relative(process.cwd(), outFile)}`)
  console.log('提交并推送 license/revoked.json 后，App 下次启动拉取生效。')
}

const cmdPublish = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const { verify } = await loadLib()
  const priv = readKey(dir)
  const state = readJson(REVOKE_STATE(dir), { seq: 0, devices: [], licenses: [], history: [] })
  const list = {
    v: 1,
    seq: args.seq && args.seq !== true ? Number(args.seq) : state.seq,
    updatedAt: new Date().toISOString(),
    devices: state.devices,
    licenses: state.licenses,
  }
  const text = await verify.buildRevokeText(list, priv)
  const check = await verify.parseRevokeList(text, readPub(dir))
  if (!check.list) throw new Error(`吊销清单自校验失败：${check.error}`)
  const outFile = args.out && args.out !== true ? path.resolve(String(args.out)) : REVOKED_OUT
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, `${text}\n`)
  console.log(`已写入 ${path.relative(process.cwd(), outFile)}（seq ${list.seq}，设备 ${list.devices.length}，授权 ${list.licenses.length}）`)
}

const cmdVerify = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const { codec, verify } = await loadLib()
  const dev = normalizeDevice(codec, args.device)
  const pub = fs.existsSync(path.join(dir, 'license.pub')) ? readPub(dir) : readPubFromTs()
  const res = await verify.parseLicenseText(String(args.code), dev, pub)
  if (res.payload) console.log(`OK ${JSON.stringify(res.payload)}`)
  else {
    console.error(`FAIL ${res.error}`)
    process.exitCode = 1
  }
}

const readPubFromTs = () => {
  const src = fs.readFileSync(PUBKEY_TS, 'utf8')
  const m = src.match(/LICENSE_PUBLIC_KEY_HEX = '([0-9a-f]+)'/)
  if (!m) throw new Error('pubkey.ts 里没找到 LICENSE_PUBLIC_KEY_HEX')
  return m[1]
}

const cmdList = async(args) => {
  const dir = path.resolve(args.dir && args.dir !== true ? args.dir : DEFAULT_KEY_DIR)
  const ledger = readJson(LEDGER(dir), [])
  if (!ledger.length) {
    console.log('（还没有签发记录）')
    return
  }
  const state = readJson(REVOKE_STATE(dir), { seq: 0, devices: [], licenses: [], history: [] })
  console.log('授权ID\t设备名\t设备码\t有效期\t状态\t备注\t签发时间')
  for (const item of ledger) {
    const revoked = state.licenses.includes(item.id) || state.devices.includes(item.dev)
    console.log(`${item.id}\t${item.deviceName ?? ''}\t${item.dev}\t${item.exp ? new Date(item.exp * 1000).toISOString().slice(0, 10) : '永久'}\t${revoked ? '已吊销' : '有效'}\t${item.note ?? ''}\t${item.issuedAt}`)
  }
}

const main = async() => {
  const argv = parseArgs(process.argv.slice(2))
  const cmd = argv._[0]
  switch (cmd) {
    case 'keygen': return cmdKeygen(argv)
    case 'issue': return cmdIssue(argv)
    case 'revoke': return cmdRevoke(argv)
    case 'verify': return cmdVerify(argv)
    case 'publish': return cmdPublish(argv)
    case 'list': return cmdList(argv)
    case 'upgrade': return cmdUpgrade(argv)
    default:
      console.log('用法：keygen | issue --device ... [--name 设备名] | revoke --device/--id/--name ... | publish | verify --device ... --code ... | list | upgrade list|allow|deny|remove|publish [--version 版本] [--id/--device/--name]')
      process.exitCode = cmd ? 1 : 0
  }
}

main().catch(err => {
  console.error(`错误：${err?.message ?? err}`)
  process.exitCode = 1
})
