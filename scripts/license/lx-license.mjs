#!/usr/bin/env node
/**
 * 离线授权签发工具（发布者本机使用，不进 CI、不读网络）
 *
 *   node scripts/license/lx-license.mjs keygen --dir <私钥目录>
 *   node scripts/license/lx-license.mjs issue --device ABCD-EFGH-JKMN-PQRS [--note 张三] [--days 30] [--seq 1] [--qr 输出.png]
 *   node scripts/license/lx-license.mjs revoke --device ABCD-EFGH-JKMN-PQRS [--reason "转卖"] [--seq 2]
 *   node scripts/license/lx-license.mjs revoke --id LX-XXXX [--reason ...] [--seq 2]
 *   node scripts/license/lx-license.mjs verify --device ABCD-... --code "LXLIC1.xxx.yyy"
 *   node scripts/license/lx-license.mjs publish   # 按当前台账重签一份吊销清单（可空）
 *   node scripts/license/lx-license.mjs list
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
  const payload = {
    v: 1,
    dev,
    exp: days > 0 ? now + days * 86400 : 0,
    seq,
    id,
    iat: now,
    ...(args.note && args.note !== true ? { note: String(args.note) } : {}),
  }
  const text = await verify.buildLicenseText(payload, priv)
  // 自校验：签完立刻用 App 侧同一份逻辑验一遍，签错当场发现
  const check = await verify.parseLicenseText(text, dev, readPub(dir))
  if (!check.payload) throw new Error(`自校验失败：${check.error}`)
  ledger.push({ ...payload, issuedAt: new Date(now * 1000).toISOString() })
  writeJson(LEDGER(dir), ledger)
  console.log(text)
  console.log(`\n# 授权 id=${id} 设备=${dev} ${payload.exp ? `到期=${new Date(payload.exp * 1000).toISOString()}` : '永久'}`)
  if (args.qr) {
    const qrPath = args.qr === true ? path.resolve(`${id}.png`) : path.resolve(String(args.qr))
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
  } else {
    throw new Error('需要 --device 或 --id')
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
  for (const item of ledger) {
    console.log(`${item.id}\t${item.dev}\t${item.exp ? new Date(item.exp * 1000).toISOString().slice(0, 10) : '永久'}\t${item.note ?? ''}\t${item.issuedAt}`)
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
    default:
      console.log('用法：keygen | issue --device ... | revoke --device/--id ... | publish | verify --device ... --code ... | list')
      process.exitCode = cmd ? 1 : 0
  }
}

main().catch(err => {
  console.error(`错误：${err?.message ?? err}`)
  process.exitCode = 1
})
