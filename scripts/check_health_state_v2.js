#!/usr/bin/env node
/**
 * 方案 6.3 状态 v2 契约（S1~S8，S6 为历史移除用例、编号保留不复用）
 *
 * 覆盖：4 主状态 + reason 单一模型、摘要汇总、UI 消费、三语键齐备、reason 可显示。
 * 旧 11 态 / 9 桶已删除，不再有第二套状态。
 *
 * 用法：node scripts/check_health_state_v2.js
 */
'use strict'
const { readHealthUiSource } = require('./lib/health-ui-source')
const fs = require('fs')
const path = require('path')
const Module = require('module')
const ROOT = path.resolve(__dirname, '..')
// A12-005：原来只按仓库内绝对路径取 typescript —— 依赖未装/被提升走全局时脚本启动即崩，
// 崩溃退 1 与"断言失败退 1"同码，CI 里分不清是环境问题还是真回归。补全局回退。
const ts = (() => {
  try {
    return require(path.join(ROOT, 'node_modules', 'typescript'))
  } catch {
    return require('typescript')
  }
})()
const loadTs = rel => {
  const file = path.join(ROOT, rel)
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: file,
  }).outputText
  const mod = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', out)(mod.exports, Module.createRequire(file), mod, file, path.dirname(file))
  return mod.exports
}
const st = loadTs('src/core/healthStatus.ts')
const assert = (c, m) => { if (!c) throw new Error(m) }
let passed = 0
const failures = []
const check = (name, fn) => {
  try { fn(); passed++; console.log(`✓ ${name}`) } catch (e) { failures.push(`${name} — ${e.message}`); console.log(`✗ ${name} — ${e.message}`) }
}
const base = {
  enabled: true,
  sleeping: false,
  state: 'closed',
  successRate: 0.9,
  healthScore: 5,
  reqCount: 10,
  probeCount: 2,
}
const call = over => st.classifyHealthMainState({ ...base, ...over }, over.sampled ?? true)

check('S1 主状态固定 4 个', () => {
  assert(Array.isArray(st.HEALTH_MAIN_STATES) && st.HEALTH_MAIN_STATES.length === 4, 'HEALTH_MAIN_STATES 应为 4')
  assert(['available', 'degraded', 'paused', 'off'].every(s => st.HEALTH_MAIN_STATES.includes(s)), '主状态枚举不符')
})

check('S2 正常/待采样 = 可用', () => {
  const ok = call({})
  assert(ok.state === 'available' && ok.reason === 'ELIGIBLE', `正常映射错误：${JSON.stringify(ok)}`)
  const idle = call({ reqCount: 0, probeCount: 0, sampled: false })
  assert(idle.state === 'available' && idle.reason === 'PENDING_SAMPLE', `待采样映射错误：${JSON.stringify(idle)}`)
})

check('S3 熔断/半开/限流/异常 = 降级且 reason 不同', () => {
  assert(call({ state: 'open' }).reason === 'QUALITY_OPEN', 'open 应 QUALITY_OPEN')
  assert(call({ state: 'half-open' }).reason === 'QUALITY_HALF_OPEN', 'half-open 应 QUALITY_HALF_OPEN')
  assert(call({ rateLimitActive: true }).reason === 'RATE_LIMITED', '限流应 RATE_LIMITED')
  const bad = call({ successRate: 0, healthScore: -10 })
  assert(bad.state === 'degraded' && bad.reason === 'DEGRADED', '异常应 degraded/DEGRADED')
})

check('S4 摘除/休眠/自动关闭 = 暂停', () => {
  assert(call({ playDead: true }).state === 'paused' && call({ playDead: true }).reason === 'PLAYBACK_FAILED', 'playDead 映射错误')
  assert(call({ resolveDead: true }).reason === 'RESOLVE_FAILED', 'resolveDead 映射错误')
  assert(call({ offReason: 'SLEEPING', sampled: false }).reason === 'SOURCE_SLEEPING', '休眠映射错误')
  assert(call({ autoOff: true, offReason: 'AUTO_OFF_PROBE' }).reason === 'AUTO_OFF_PROBE', '自动关闭映射错误')
})

check('S5 用户关闭 / 默认关闭 = 手动关闭', () => {
  const u = call({ userEnabled: false, offReason: 'USER_OFF', sampled: false })
  assert(u.state === 'off' && u.reason === 'USER_OFF', `USER_OFF 映射错误：${JSON.stringify(u)}`)
  const d = call({ enabled: false, userEnabled: false, offReason: 'DEFAULT_OFF', sampled: false })
  assert(d.state === 'off' && d.reason === 'DEFAULT_OFF', `DEFAULT_OFF 映射错误：${JSON.stringify(d)}`)
})

// A12-012：S6 为历史移除用例（原「旧 11 态映射」随状态机重构删除），编号保留不复用，避免断言标签错位。
check('S7 汇总只给 4 主状态计数，合计等于源数', () => {
  const items = [
    { ...base },
    { ...base, state: 'open' },
    { ...base, playDead: true },
    { ...base, userEnabled: false, offReason: 'USER_OFF', enabled: false, reqCount: 0, probeCount: 0 },
  ]
  const s = st.buildHealthSummary(items)
  const total = Object.values(s).reduce((a, b) => a + b, 0)
  assert(total === items.length, `主状态合计 ${total} != ${items.length}`)
  assert(s.available === 1 && s.degraded === 1 && s.paused === 1 && s.off === 1, `主状态计数错误：${JSON.stringify(s)}`)
})

check('S8 UI 消费主状态汇总且显示 reason；三语键齐备', () => {
  const ui = readHealthUiSource()
  assert(ui.includes('buildHealthSummary'), 'Health.tsx 未消费主状态汇总')
  assert(ui.includes('classifyHealthMainState'), 'Health.tsx 未消费主状态分类')
  assert(ui.includes('status.reason'), 'Health.tsx 未保留 raw reason（诊断追溯）')
  // eslint-disable-next-line no-template-curly-in-string
  assert(ui.includes('const reasonKey = `health_reason_${status.reason}`') && ui.includes('const reasonTranslated = tt(reasonKey)'), 'Health.tsx 未本地化 reason')
  assert(ui.includes('{reasonText}'), 'Health.tsx 未显示本地化 reason')
  assert(!ui.includes('summary.buckets'), 'Health.tsx 仍渲染旧 9 桶')
  for (const lang of ['zh-cn', 'zh-tw', 'en-us']) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, `src/lang/${lang}.json`), 'utf8'))
    for (const k of ['health_main_available', 'health_main_degraded', 'health_main_paused', 'health_main_off']) {
      assert(typeof json[k] === 'string' && json[k], `${lang} 缺 ${k}`)
    }
  }
})

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) process.exit(1)
process.exit(0)
