#!/usr/bin/env node
/**
 * R-01 发布状态契约：workflow 必须 fail-closed，tag 必须指向构建提交，
 * publish/build-state.json 与 publish/version.json 必须同一 bN。
 */
'use strict'

const fs = require('fs')
const path = require('path')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..')
let failures = 0
let checks = 0
const run = (name, fn) => {
  try { fn(); checks++; console.log(`  ✓ ${name}`) } catch (e) {
    failures++; console.error(`  ✗ ${name}`)
    console.error(`    ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n    ') : e}`)
  }
}

const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8')
const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'publish/build-state.json'), 'utf8'))
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'publish/version.json'), 'utf8'))
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')

console.log('\n[R-01 release state]')
run('R-01-W1 tag 固定到实际构建提交', () => {
  assert(/target_commitish:\s*\$\{\{ github\.sha \}\}/.test(workflow), '缺少 target_commitish')
})
run('R-01-W2 Release 提交前 fetch/rebase 远端', () => {
  assert(workflow.includes('git fetch origin master'), '缺少 fetch origin master')
  assert(/git rebase(?: --autostash)? origin\/master/.test(workflow), '缺少 rebase origin/master（或 --autostash）')
})
run('R-01-W3 push 失败必须 fail-closed', () => {
  assert(!/git push[\s\S]{0,200}\|\|/.test(workflow), 'git push 仍存在 || 吞错')
})
run('R-01-S1 build-state 与 version.json 同一 bN', () => {
  const m = version.version.match(/^([\d.]+)-b(\d+)$/)
  assert(m, `version.json 版本格式异常：${version.version}`)
  assert.strictEqual(Number(m[2]), state.build, `version=${version.version} state.build=${state.build}`)
  assert.strictEqual(`${m[1]}`, state.baseVersion, `baseVersion=${state.baseVersion}`)
})
run('R-01-S2 versionCode 为正整数且 README 同步', () => {
  assert(Number.isInteger(state.versionCode) && state.versionCode > 0, `versionCode=${state.versionCode}`)
  assert(readme.includes(`至 b${state.build}`), `README 未同步 b${state.build}`)
})

run('R-01-S3 workflow 的 README 同步正则必须能命中 README', () => {
  // 门禁 R-01-S2 依赖「Release job 把 README 的发布序列改成 b$build」，
  // 而改写用的正则在 workflow 里手写。一旦 README 文案调整（例如多出「，已发布」），
  // 正则静默失配 → README 永远停在旧 bN → 下一次构建 S2 必红。此处把正则与文案的耦合前置暴露。
  const m = workflow.match(/s\.replace\((\/.*?\/),/)
  assert(m, 'workflow 中找不到 README 同步用的 s.replace(/.../, ...)')
  const re = new RegExp(m[1].slice(1, -1))
  assert(re.test(readme), `README 同步正则 ${m[1]} 匹配不到当前 README 文案`)
})

console.log(`\n===== R-01 发布状态契约：${checks} 通过 / ${failures} 失败 =====`)
process.exit(failures ? 1 : 0)
