#!/usr/bin/env node
/**
 * 方案 6.3 UI 映射契约（U1~U10）
 *
 * 覆盖：4 主状态文案/颜色、reason 可见、4 主状态摘要、质量矩阵七项、
 * API 绑定、全局探测确认、三语键齐备且无硬编码中文单位。
 *
 * 用法：node scripts/check_health_ui_mapping.js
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
const ui = readHealthUiSource()
const langs = {}
for (const l of ['zh-cn', 'zh-tw', 'en-us']) langs[l] = JSON.parse(fs.readFileSync(path.join(ROOT, `src/lang/${l}.json`), 'utf8'))
const assert = (c, m) => { if (!c) throw new Error(m) }
let passed = 0
const failures = []
const check = (name, fn) => {
  try { fn(); passed++; console.log(`✓ ${name}`) } catch (e) { failures.push(`${name} — ${e.message}`); console.log(`✗ ${name} — ${e.message}`) }
}
const base = { enabled: true, sleeping: false, state: 'closed', successRate: 0.9, healthScore: 5, reqCount: 10, probeCount: 2 }

check('U1 4 主状态都有三语文案', () => {
  for (const k of ['health_main_available', 'health_main_degraded', 'health_main_paused', 'health_main_off']) {
    for (const l of ['zh-cn', 'zh-tw', 'en-us']) assert(langs[l][k], `${l} 缺 ${k}`)
  }
})

check('U2 每个主状态都有 tone，页面四色分支完整', () => {
  const tones = new Set(st.HEALTH_MAIN_STATES.map(s => st.classifyHealthMainState({
    ...base,
    state: s === 'degraded' ? 'open' : 'closed',
    playDead: s === 'paused',
    userEnabled: s !== 'off',
    offReason: s === 'off' ? 'USER_OFF' : null,
  }, true).tone))
  assert(tones.size >= 2, 'tone 未覆盖不同主状态')
  for (const c of ["status.tone === 'ok'", "status.tone === 'warn'", "status.tone === 'bad'"]) assert(ui.includes(c), `缺颜色分支 ${c}`)
})

check('U3 表格胶囊显示主状态 + 本地化 reason 两行', () => {
  assert(ui.includes('classifyHealthMainState(item, sampled)'), '行内未用主状态分类')
  // eslint-disable-next-line no-template-curly-in-string
  assert(ui.includes('const reasonKey = `health_reason_${status.reason}`') && ui.includes('const reasonTranslated = tt(reasonKey)'), 'reason 未走 i18n')
  assert(ui.includes('reasonTranslated && reasonTranslated !== reasonKey ? reasonTranslated : status.reason'), '缺 reason 缺失 key 回退原始技术码')
  assert(ui.includes('{reasonText}'), '未显示本地化 reason')
  // eslint-disable-next-line no-template-curly-in-string
  assert(ui.includes('accessibilityLabel={`${reasonText} (${status.reason})`}'), 'raw reason 未保留在无障碍标签')
  assert(ui.includes('const stateText = tt(status.key)'), '主状态文案未走 i18n')
})

check('U4 摘要只显示 4 主状态，不再有旧 9 桶入口', () => {
  assert(ui.includes('summary.available'), '摘要缺可用计数')
  assert(ui.includes('summary.degraded'), '摘要缺降级计数')
  assert(ui.includes('summary.paused'), '摘要缺暂停计数')
  assert(ui.includes('summary.off'), '摘要缺已关闭计数')
  assert(!ui.includes('summary.buckets'), '仍残留旧桶明细')
  assert(!ui.includes('summaryDetailOpen'), '仍残留旧桶展开状态')
  assert(!ui.includes('health_main_detail'), '仍残留旧状态明细入口')
})

check('U5 质量矩阵七项字段齐全', () => {
  for (const k of ['q.req', 'q.success', 'q.fail', 'q.businessFail', 'q.avgTime', 'q.state', 'q.rateLimited']) assert(ui.includes(k), `矩阵缺 ${k}`)
  assert(st.HEALTH_QUALITIES.length === 4, '音质档数量应为 4')
})

check('U6 质量矩阵不硬编码中文单位', () => {
  for (const bad of ['$' + '{q.req}次', '成$' + '{q.success}', '败$' + '{q.fail}', '业务$' + '{q.businessFail}']) assert(!ui.includes(bad), `硬编码中文单位：${bad}`)
})

check('U7 多源绑定与质量提示可见', () => {
  assert(ui.includes("t('health_quality_matrix_tip')"), '缺质量矩阵说明')
  assert(ui.includes("t('health_source_binding'"), '缺绑定 API 显示')
  assert(ui.includes('boundSourceId(item)'), '绑定 API 未取当前源')
})

check('U8 全局探测明确提示“会实际应用结果”', () => {
  assert(ui.includes("t('health_probe_all_apply_tip')"), '缺全局探测应用确认')
  assert(ui.includes("t('health_probe_apply_tip')"), '缺单源探测应用确认')
})

check('U9 主状态与 reason 一一映射，无未知 reason', () => {
  const known = new Set(['ELIGIBLE', 'PENDING_SAMPLE', 'DEGRADED', 'PLAYBACK_FAILED', 'RESOLVE_FAILED', 'RATE_LIMITED', 'QUALITY_OPEN', 'QUALITY_HALF_OPEN', 'FAULT_DOMAIN_OPEN', 'QUALITY_SHORT_CIRCUIT', 'PREVIEW_COOLDOWN', 'CHAIN_BLOCKED', 'SOURCE_SLEEPING', 'AUTO_OFF_PROBE', 'USER_OFF', 'DEFAULT_OFF'])
  const cases = [{}, { reqCount: 0, probeCount: 0 }, { state: 'open' }, { state: 'half-open' }, { rateLimitActive: true }, { successRate: 0, healthScore: -9 }, { playDead: true }, { resolveDead: true }, { enabled: false, sleeping: true }, { autoOff: true, offReason: 'AUTO_OFF_PROBE' }, { userEnabled: false, offReason: 'USER_OFF' }, { enabled: false, userEnabled: false, offReason: 'DEFAULT_OFF' }, { eligible: false, eligibilityReason: 'fault-domain-open' }, { eligible: false, eligibilityReason: 'quality-short-circuit' }, { eligible: false, eligibilityReason: 'preview_cooldown' }, { eligible: false, eligibilityReason: 'something-new' }, { eligible: false, eligibilityReason: 'rate-limited' }]
  for (const c of cases) {
    const r = st.classifyHealthMainState({ ...base, ...c }, !(c.reqCount === 0 && c.probeCount === 0))
    assert(known.has(r.reason), `未知 reason ${r.reason}`)
    assert(st.HEALTH_MAIN_STATES.includes(r.state), `未知主状态 ${r.state}`)
  }
  for (const reason of known) {
    for (const l of ['zh-cn', 'zh-tw', 'en-us']) {
      assert(typeof langs[l][`health_reason_${reason}`] === 'string' && langs[l][`health_reason_${reason}`], `${l} 缺 health_reason_${reason}`)
    }
  }
})

check('U10 三语键数一致且旧状态/旧桶键已删除', () => {
  const counts = Object.values(langs).map(x => Object.keys(x).length)
  assert(new Set(counts).size === 1, `三语键数不一致：${counts.join('/')}`)
  for (const k of ['health_sum_ok', 'health_sum_bad', 'health_sum_removed', 'health_sum_rate', 'health_sum_open', 'health_sum_half', 'health_sum_idle', 'health_sum_sleep', 'health_sum_off', 'health_state_removed', 'health_state_open']) {
    for (const l of ['zh-cn', 'zh-tw', 'en-us']) assert(!langs[l][k], `${l} 仍残留旧键 ${k}`)
  }
  for (const l of ['zh-cn', 'zh-tw', 'en-us']) {
    const joined = `${langs[l].health_desc}\n${langs[l].health_footnote}`
    for (const term of ['11 态', '9 桶', '11-state', '9-bucket', '11 態', '9 桶']) {
      assert(!joined.includes(term), `${l} 用户文案仍保留旧模型：${term}`)
    }
  }
})

check('U11 诊断取链/播放/探测三块独立可见', () => {
  assert(ui.includes('diagView.blocks.play') && ui.includes('diagView.blocks.probe'), '诊断 UI 未消费播放/探测块')
  for (const k of ['health_diag_chain', 'health_diag_play', 'health_diag_probe', 'health_diag_block']) {
    for (const l of ['zh-cn', 'zh-tw', 'en-us']) assert(langs[l][k], `${l} 缺 ${k}`)
  }
})

// 2026-11-20 口径变更：趋势弹窗从产品层下线（用户判定「看着没用」），
// 但趋势数据链必须完好：自动读取 → 写入 state → 参与诊断构建（进诊断包与 trend_decline 判定）。
check('U12 趋势弹窗下线但趋势数据仍进诊断包与 trend_decline 判定', () => {
  assert(!ui.includes('showTrendModal'), '趋势弹窗应已移除')
  assert(ui.includes("getQuerier('trend')"), 'loadHealth 应继续自动读取趋势')
  assert(ui.includes('setTrendData(history)'), '趋势历史应写入 state')
  assert(ui.includes('refreshDiagnostics(data, history)'), '趋势历史应参与诊断构建')
})


check('U13 权威资格裁决与平台风险进入页面消费', () => {
  assert(ui.includes('getBlockedPlatforms(item)'), '未展示逐平台受限')
  assert(ui.includes('_platformRisk'), '未消费 _platformRisk')
  assert(ui.includes("t('health_platform_risk'"), '缺平台风险提示文案')
  assert(ui.includes("t('health_platform_limited'"), '缺平台受限文案')
  const blocked = st.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'fault-domain-open' }, true)
  assert(blocked.state === 'degraded' && blocked.reason === 'FAULT_DOMAIN_OPEN', 'fault-domain-open 未降级：' + JSON.stringify(blocked))
  const qsc = st.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'quality-short-circuit' }, true)
  assert(qsc.state === 'degraded' && qsc.reason === 'QUALITY_SHORT_CIRCUIT', 'quality-short-circuit 未降级：' + JSON.stringify(qsc))
  const unknown = st.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'brand-new' }, true)
  assert(unknown.state === 'degraded' && unknown.reason === 'CHAIN_BLOCKED', '未知 eligible 原因未兜底：' + JSON.stringify(unknown))
  const list = st.getBlockedPlatforms({ platformEligibility: { kw: { eligible: true }, mg: { eligible: false, reason: 'preview_cooldown', code: 'PREVIEW_COOLDOWN' } } })
  assert(list.length === 1 && list[0].platform === 'mg', 'getBlockedPlatforms 错：' + JSON.stringify(list))
})

check('U14 配置弹窗：凭据不回填明文、可显式清除、只提交变更、无 debug 日志', () => {
  assert(!ui.includes('[debug] getQuerier'), '残留 debug 日志')
  assert(!ui.includes('savedConfig[k]'), '仍把本地明文 token 回填到密码框')
  assert(ui.includes('health_credentials_clear'), '缺凭据清除入口')
  assert(ui.includes('pickChangedUpdates(configData'), '保存未过滤未变更键')
})

check('U15 摘要 token 输入与状态绑定为同一 setter；手动刷新不被 trend 阻塞', () => {
  assert(ui.includes("const [digestToken, setDigestTokenValue] = useState('')"), '缺少 digestToken 状态')
  assert(ui.includes('value={digestToken}') && ui.includes('onChangeText={setDigestTokenValue}'), '摘要输入未绑定同一状态')
  const snapIdx = ui.indexOf('setSnapshot(data)')
  const clearIdx = ui.indexOf('if (shouldClearHealthLoading(silent, seq, loadingOwnerSeqRef.current)) setLoading(false)', snapIdx)
  const trendIdx = ui.indexOf("getQuerier('trend')", snapIdx)
  assert(snapIdx > -1 && clearIdx > snapIdx && trendIdx > clearIdx, 'loading 未在 trend 之前释放')
})

check('U16 暂停源点击恢复启用 + 配置弹窗主题色', () => {
  assert(ui.includes('resolveToggleEnabled(item)'), 'toggleSource 未使用统一目标')
  assert(ui.includes("styles.modalContent, { backgroundColor: theme['c-content-background'] }"), '弹窗未使用主题背景')
  assert(!/modalContent:[\s\S]{0,80}backgroundColor:\s*'#fff'/.test(ui), 'modalContent 仍写死白底')
})

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) process.exit(1)
process.exit(0)
