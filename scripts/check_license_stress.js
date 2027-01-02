#!/usr/bin/env node
/**
 * 离线授权压力/边界门禁（S29 / R92）
 *
 * 与 check_license_system（功能正确性）分工：那边证明「正常链路通」，这里证明
 * 「大输入、并发、恶意输入、时间/序号边界下不崩、不误放行、不变慢」。
 *
 * 执行体在 scripts/license/stress-worker.mjs（ESM，直载 TS），本脚本只负责：
 *   1) 拉起子进程跑 LS1~LS16；
 *   2) 断言 ID 齐全、全部 ok；
 *   3) 静态守住两条性能红线（避免有人把 O(n) 改成 O(n²) 还没人发现）。
 *
 * 输出格式与其它 check_* 一致：`N 通过 / M 失败`，便于断言台账解析。
 */
'use strict'

const { spawnSync } = require('child_process')
const path = require('path')
const fs = require('fs')

const ROOT = path.resolve(__dirname, '..')
const EXPECTED = [
  'LS1', 'LS2', 'LS3', 'LS4', 'LS5', 'LS6', 'LS7', 'LS8',
  'LS9', 'LS10', 'LS11', 'LS12', 'LS13', 'LS14', 'LS15', 'LS16',
  'LS19',
]

let checks = 0
const failures = []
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

console.log('离线授权：压力与边界')

// 一次性把全部用例跑完（每项内部自己计时并设阈值）
const child = spawnSync(process.execPath, [
  '--experimental-strip-types',
  '--no-warnings',
  path.join('scripts/license/stress-worker.mjs'),
], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 4 * 1024 * 1024 })

const lines = String(child.stdout || '').split('\n').filter(Boolean)
const results = new Map()
for (const line of lines) {
  try {
    const item = JSON.parse(line)
    if (item && item.id) results.set(item.id, item)
  } catch {}
}

if (child.status !== 0 && !results.size) {
  console.error(String(child.stderr || '').trim().split('\n').slice(-5).join('\n'))
}

for (const id of EXPECTED) {
  const item = results.get(id)
  run(id, item?.detail ?? '（未执行）', () => {
    if (!item) throw new Error('用例未执行（子进程缺失/崩溃）')
    if (!item.ok) throw new Error(item.detail || '失败')
    if (!item.detail) throw new Error('缺少结果说明')
  })
}

// ---------- 静态性能红线 ----------
run('LS17', '吊销匹配保持单遍扫描（O(n)，不是 O(n²)）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/core/license/verify.ts'), 'utf8')
  const fn = src.match(/export const isRevokedBy = [\s\S]*?\n\}/)
  if (!fn) throw new Error('找不到 isRevokedBy 实现')
  if (/for\s*\([\s\S]*?for\s*\(/.test(fn[0])) throw new Error('isRevokedBy 里出现嵌套循环')
  if (!/\.some\(/.test(fn[0])) throw new Error('设备匹配不再走 some，语义变了')
})

run('LS18', '设备码派生不吃 CPU：不引入 O(n²) 字符串拼接', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/core/license/codec.ts'), 'utf8')
  const fn = src.match(/export const base32Encode = [\s\S]*?\n\}/)
  if (!fn) throw new Error('找不到 base32Encode')
  if (/out\s*=\s*\w+\s*\+\s*out/.test(fn[0])) throw new Error('出现了「新串 + 旧串」式 O(n²) 拼接')
})

console.log('')
if (failures.length) {
  console.error(`${checks} 通过 / ${failures.length} 失败（离线授权压测）`)
  process.exitCode = 1
} else {
  console.log(`${checks} 通过 / 0 失败（离线授权压测）`)
}
