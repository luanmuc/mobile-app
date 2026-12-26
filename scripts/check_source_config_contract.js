#!/usr/bin/env node
/**
 * 音源配置 / 健康状态契约检查。
 *
 * 用法：
 *   node scripts/check_source_config_contract.js                 # 全部
 *   node scripts/check_source_config_contract.js --only=contract # 只跑契约层
 *   node scripts/check_source_config_contract.js --only=defaults
 *   node scripts/check_source_config_contract.js --only=status
 *   node scripts/check_source_config_contract.js --only=validation
 *   node scripts/check_source_config_contract.js --only=init
 *   node scripts/check_source_config_contract.js --only=i18n
 *
 * 说明：
 *   - 直接转译生产 TS 模块后执行，不复制实现、不 mock；
 *   - 每个 section 独立汇总，失败时退出码 1；
 *   - 这是 App 仓目前唯一的逻辑级单测入口，CI 仍以 check_ts_syntax 为底线。
 */
'use strict'

const { readHealthUiSource } = require('./lib/health-ui-source')
const { hasCode, flexRe } = require('./lib/ast-match')
const fs = require('fs')
const path = require('path')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..')
const ONLY = (() => {
  const arg = process.argv.find(v => v.startsWith('--only='))
  return arg ? arg.slice('--only='.length) : ''
})()

let ts
try {
  ts = require(path.resolve(ROOT, 'node_modules', 'typescript'))
} catch (e) {
  ts = require('typescript')
}

const loadTs = (rel) => {
  const file = path.join(ROOT, rel)
  if (!fs.existsSync(file)) throw new Error(`缺少模块：${rel}`)
  const source = fs.readFileSync(file, 'utf-8')
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: file,
  }).outputText
  const mod = { exports: {} }
  // 仅在仓库自检脚本里加载转译后的本仓 TS 模块，不执行外部输入
  // eslint-disable-next-line no-new-func
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', output)
  fn(mod.exports, require, mod, file, path.dirname(file))
  return mod.exports
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8')

let failures = 0
let checks = 0
let seq = 0
const run = (name, fn) => {
  const id = 'SC' + String(++seq).padStart(2, '0')
  try {
    fn()
    checks++
    console.log(`  ✓ ${id} ${name}`)
  } catch (e) {
    failures++
    console.error(`  ✗ ${name}`)
    console.error(`    ${e && e.message ? e.message : e}`)
  }
}
const section = (name, fn) => {
  if (ONLY && ONLY !== name) return
  console.log(`\n[${name}]`)
  fn()
}

const CFG = () => loadTs('src/core/sourceConfig.ts')

section('contract', () => {
  const c = CFG()
  run('i18n 前缀与显示单位换算', () => {
    assert.strictEqual(c.configLabelKey('cacheTtlMs'), 'health_cfg_label_cacheTtlMs')
    assert.strictEqual(c.configDescKey('cacheTtlMs'), 'health_cfg_desc_cacheTtlMs')
    assert.strictEqual(c.msToDisplay('cacheTtlMs', 6 * 3600000), 6)
    assert.strictEqual(c.msToDisplay('cacheTtlHighQualityMs', 30 * 60000), 30)
    assert.strictEqual(c.msToDisplay('breakerCooldownMs', 0.5 * 60000), 0.5)
    assert.strictEqual(c.msToDisplay('breakerThreshold', 3), 3, '无 msPerUnit 的纯数字键原值返回')
    assert.strictEqual(c.msToDisplay('not-a-key', 1234), 1234, '未知键原值返回')
    assert.strictEqual(c.msToDisplay('raceMatchWaitMs', 600), 0.6, '600ms → 0.6 秒')
  })
  run('32 个数字键 + 9 个布尔键', () => {
    assert.strictEqual(c.NUMERIC_CONFIG_KEYS.length, 32)
    assert.strictEqual(c.BOOL_CONFIG_KEYS.length, 9)
    assert.strictEqual(c.SOURCE_CONFIG_KEYS.length, 41)
  })
  run('与源仓 ALLOWED_KEYS 对表（40 数字键，8 个 source-only 显式登记）', () => {
    const sourcePath = path.join(ROOT, '..', 'lx-music-source', 'src', 'legacy.js')
    if (!fs.existsSync(sourcePath)) {
      console.log('    （跳过：未检出源仓，CI 单仓环境不强制）')
      return
    }
    const source = require('./lib/source-static').readSourceAll(path.join(ROOT, '..', 'lx-music-source')) || fs.readFileSync(sourcePath, 'utf-8')
    const match = source.match(/const ALLOWED_KEYS\s*=\s*\[([\s\S]*?)\]/)
    assert(match, '源仓 ALLOWED_KEYS 未找到')
    const sourceKeys = [...match[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map(m => m[1])
    const appKeys = c.NUMERIC_CONFIG_KEYS.slice()
    const sourceOnly = [
      'probeConcurrency',
      'probeTierCoreInterval',
      'probeTierSecondaryInterval',
      'qualityShortCircuitUniqueProbeMs',
      'crossPlatformGraceMs',
      // v9.9.1 念心 12 秒专项：源侧闸门/兜底阈值，App 面板不暴露（由源默认值控制）
      'verifyMinPlausibleSec',
      'verifyRetryTimeoutMs',
      'fragmentFallbackMinSec',
    ]
    assert.strictEqual(sourceKeys.length, 40, `源仓数字键应为 40，实际 ${sourceKeys.length}`)
    assert.strictEqual(appKeys.length, 32, `App 数字键应为 32，实际 ${appKeys.length}`)
    for (const key of appKeys) assert(sourceKeys.includes(key), `App 键不在源仓白名单：${key}`)
    const diff = sourceKeys.filter(key => !appKeys.includes(key)).sort()
    assert.deepStrictEqual(diff, sourceOnly.slice().sort(), `App/源仓键表差异不符：${diff.join(',')}`)
    for (const key of sourceOnly) assert(!c.CONFIG_UNIT_CONFIG[key], `source-only 键不应出现在 App 面板：${key}`)
  })
  run('所有数字键都有单位配置和下上限', () => {
    for (const key of c.NUMERIC_CONFIG_KEYS) {
      assert(c.CONFIG_UNIT_CONFIG[key], `缺少 CONFIG_UNIT_CONFIG: ${key}`)
      assert(c.PARAM_LIMITS[key], `缺少 PARAM_LIMITS: ${key}`)
    }
  })
  run('启动注入接受完整 41 键', () => {
    const input = {}
    for (const key of c.NUMERIC_CONFIG_KEYS) {
      const spec = c.CONFIG_UNIT_CONFIG[key]
      input[key] = spec.default * (spec.msPerUnit || 1)
    }
    for (const key of c.BOOL_CONFIG_KEYS) input[key] = c.BOOL_CONFIG_DEFAULT[key]
    const out = c.filterConfigForInjection(input)
    assert.deepStrictEqual(Object.keys(out).sort(), c.SOURCE_CONFIG_KEYS.slice().sort())
  })
  run('启动注入保留验真 0 值', () => {
    const out = c.filterConfigForInjection({ verifyDurRatio: 0, verifyDurGapSec: 0 })
    assert.strictEqual(out.verifyDurRatio, 0)
    assert.strictEqual(out.verifyDurGapSec, 0)
  })
  run('启动注入拒绝死键/错误类型/负数/超限', () => {
    const out = c.filterConfigForInjection({
      raceOverallTimeoutMs: 12000,
      verifyDelivery: 'false',
      cacheTtlMs: -1,
      allFailShortTtlMs: 10 * 60 * 1000 + 1,
      raceBatchStaggerMs: 0,
      memoryMapMax: 2000,
    })
    assert.strictEqual(out.raceOverallTimeoutMs, undefined)
    assert.strictEqual(out.verifyDelivery, undefined)
    assert.strictEqual(out.cacheTtlMs, undefined)
    assert.strictEqual(out.allFailShortTtlMs, undefined)
    assert.strictEqual(out.raceBatchStaggerMs, undefined)
    assert.strictEqual(out.memoryMapMax, 2000)
  })
  run('v10.5.0 凭据 token 注入：trim 后接受、空串/带空白/超长/非字符串丢弃', () => {
    const out = c.filterConfigForInjection({
      cxzjaWyToken: '  token-abc-123  ',
      yunmgeKwToken: 'kw-token',
    })
    assert.strictEqual(out.cxzjaWyToken, 'token-abc-123')
    assert.strictEqual(out.yunmgeKwToken, 'kw-token')
    const bad = c.filterConfigForInjection({
      cxzjaWyToken: 'bad token',
      yunmgeKwToken: 'x'.repeat(c.SECRET_VALUE_MAX_LEN + 1),
    })
    assert.strictEqual(bad.cxzjaWyToken, undefined)
    assert.strictEqual(bad.yunmgeKwToken, undefined)
    assert.deepStrictEqual(c.filterConfigForInjection({ cxzjaWyToken: '', yunmgeKwToken: 123 }), {})
  })
})

section('defaults', () => {
  const c = CFG()
  run('playDeadReviveMs 默认 5 分钟', () => {
    assert.strictEqual(c.CONFIG_UNIT_CONFIG.playDeadReviveMs.default, 5)
    assert.strictEqual(c.CONFIG_UNIT_CONFIG.playDeadReviveMs.msPerUnit, 60000)
  })
  run('allFailShortTtlMs 默认 30 秒', () => {
    assert.strictEqual(c.CONFIG_UNIT_CONFIG.allFailShortTtlMs.default, 0.5)
    assert.strictEqual(c.CONFIG_UNIT_CONFIG.allFailShortTtlMs.msPerUnit, 60000)
    assert.strictEqual(c.CONFIG_UNIT_CONFIG.allFailShortTtlMs.default * 60000, 30000)
  })
  run('所有预设都在上下限内且 0 只允许验真键', () => {
    for (const key of c.NUMERIC_CONFIG_KEYS) {
      const spec = c.CONFIG_UNIT_CONFIG[key]
      const lim = c.PARAM_LIMITS[key] || {}
      for (const p of spec.presets) {
        const v = p * (spec.msPerUnit || 1)
        if (v === 0) assert(c.ZERO_ALLOWED_KEYS.includes(key), `${key} 的 0 预设不可保存`)
        if (v < 0) assert.fail(`${key} 预设为负：${p}`)
        if (lim.min !== undefined) assert(v >= lim.min, `${key} 预设 ${p} 低于 min ${lim.min}`)
        if (lim.max !== undefined) assert(v <= lim.max, `${key} 预设 ${p} 高于 max ${lim.max}`)
      }
    }
  })
  run('已移除 raceBatchStaggerMs=0 与 allFailShortTtlMs=15 预设', () => {
    assert(!c.CONFIG_UNIT_CONFIG.raceBatchStaggerMs.presets.includes(0))
    assert(!c.CONFIG_UNIT_CONFIG.allFailShortTtlMs.presets.includes(15))
  })
})

section('status', () => {
  const h = loadTs('src/core/healthStatus.ts')
  const base = {
    enabled: true,
    sleeping: false,
    state: 'closed',
    successRate: 0.8,
    healthScore: 5,
    reqCount: 1,
    probeCount: 0,
  }
  run('已摘除状态', () => {
    const r = h.classifyHealthMainState({ ...base, playDead: true }, true)
    assert.strictEqual(r.state, 'paused')
    assert.strictEqual(r.reason, 'PLAYBACK_FAILED')
  })
  run('限流状态', () => {
    const a = h.classifyHealthMainState({ ...base, rateLimitActive: true }, true)
    assert.strictEqual(a.state, 'degraded')
    assert.strictEqual(a.reason, 'RATE_LIMITED')
    const b = h.classifyHealthMainState({ ...base, rateLimited: true }, true)
    assert.strictEqual(b.state, 'degraded')
    assert.strictEqual(b.reason, 'RATE_LIMITED')
  })
  run('已关闭 / 休眠由 offReason 单一来源判定', () => {
    const off = h.classifyHealthMainState({ ...base, offReason: 'DEFAULT_OFF' }, true)
    assert.strictEqual(off.state, 'off')
    assert.strictEqual(off.reason, 'DEFAULT_OFF')
    const sleep = h.classifyHealthMainState({ ...base, offReason: 'SLEEPING' }, true)
    assert.strictEqual(sleep.state, 'paused')
    assert.strictEqual(sleep.reason, 'SOURCE_SLEEPING')
  })
  run('v10.6.1 eligible 资格裁决：故障域/短路/预览冷却/未知兜底/旧源 fallback', () => {
    const fd = h.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'fault-domain-open' }, true)
    assert.strictEqual(fd.state, 'degraded'); assert.strictEqual(fd.reason, 'FAULT_DOMAIN_OPEN')
    const qs = h.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'quality-short-circuit' }, true)
    assert.strictEqual(qs.reason, 'QUALITY_SHORT_CIRCUIT')
    const pv = h.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'preview_cooldown' }, true)
    assert.strictEqual(pv.reason, 'PREVIEW_COOLDOWN')
    const unk = h.classifyHealthMainState({ ...base, eligible: false, eligibilityReason: 'x' }, true)
    assert.strictEqual(unk.reason, 'CHAIN_BLOCKED')
  })
  run('v10.6.1 点击目标：关闭/暂停→启用恢复，可用/降级→停用', () => {
    assert.strictEqual(h.resolveToggleEnabled({ ...base, offReason: 'USER_OFF' }), true)
    assert.strictEqual(h.resolveToggleEnabled({ ...base, offReason: 'SLEEPING' }), true)
    assert.strictEqual(h.resolveToggleEnabled({ ...base, playDead: true }), true)
    assert.strictEqual(h.resolveToggleEnabled({ ...base, offReason: null }), false)
  })
  run('摘要按 4 主状态统计，已摘除不落入可用', () => {
    const s = h.buildHealthSummary([
      { ...base, playDead: true },
      { ...base, rateLimitActive: true },
      base,
      { ...base, offReason: 'DEFAULT_OFF' },
    ])
    assert.strictEqual(s.paused, 1)
    assert.strictEqual(s.degraded, 1)
    assert.strictEqual(s.available, 1)
    assert.strictEqual(s.off, 1)
    assert.strictEqual(s.paused + s.degraded + s.available + s.off, 4)
  })
})

section('validation', () => {
  const c = CFG()
  const makeData = () => {
    const data = {}
    for (const key of c.NUMERIC_CONFIG_KEYS) {
      const spec = c.CONFIG_UNIT_CONFIG[key]
      data[key] = spec.default * (spec.msPerUnit || 1)
    }
    for (const key of c.BOOL_CONFIG_KEYS) data[key] = c.BOOL_CONFIG_DEFAULT[key]
    for (const key of c.SECRET_CONFIG_KEYS) data[key] = ''
    return data
  }
  const makeInputs = () => {
    const inputs = {}
    for (const key of c.NUMERIC_CONFIG_KEYS) inputs[key] = String(c.CONFIG_UNIT_CONFIG[key].default)
    return inputs
  }
  run('全部合法时 41 项更新 0 错误', () => {
    const r = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(Object.keys(r.updates).length, 41)
    assert.strictEqual(Object.keys(r.errors).length, 0)
  })
  run('v10.6.1 pickChangedUpdates 只提交真正变化的键', () => {
    const c = CFG()
    const data = makeData()
    const all = c.buildConfigUpdates(data, makeInputs(), { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(Object.keys(c.pickChangedUpdates(data, all.updates)).length, 0, '无改动仍产出更新')
    const r1 = c.buildConfigUpdates(data, { ...makeInputs(), cacheTtlMs: '12' }, { ...c.BOOL_CONFIG_DEFAULT })
    const ch1 = c.pickChangedUpdates(data, r1.updates)
    assert.deepStrictEqual(Object.keys(ch1), ['cacheTtlMs']); assert.strictEqual(ch1.cacheTtlMs, 12 * 3600000)
    const r2 = c.buildConfigUpdates(data, makeInputs(), { ...c.BOOL_CONFIG_DEFAULT, verifyDelivery: false })
    const ch2 = c.pickChangedUpdates(data, r2.updates)
    assert.deepStrictEqual(Object.keys(ch2), ['verifyDelivery']); assert.strictEqual(ch2.verifyDelivery, false)
    assert.deepStrictEqual(c.pickChangedUpdates(data, { cxzjaWyToken: 'new-token' }), { cxzjaWyToken: 'new-token' })
    assert.deepStrictEqual(c.pickChangedUpdates({ ...data, cxzjaWyToken: c.SECRET_MASK }, { cxzjaWyToken: '' }), { cxzjaWyToken: '' })
    assert.deepStrictEqual(c.pickChangedUpdates({ ...data, cxzjaWyToken: '' }, { cxzjaWyToken: '' }), {})
  })
  run('v10.6.1 旧源缺少布尔键时直接跳过不阻断保存', () => {
    const c = CFG()
    const data = makeData(); delete data.crossPlatformEnabled
    const r = c.buildConfigUpdates(data, makeInputs(), { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.crossPlatformEnabled, undefined)
    assert.strictEqual('crossPlatformEnabled' in r.updates, false)
  })
  run('超上限报 above-max 且整次不提交', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), allFailShortTtlMs: '15' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.allFailShortTtlMs, 'above-max')
    assert.strictEqual(Object.keys(r.updates).length, 0)
  })
  run('非法 0 报 zero-not-allowed', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), raceBatchStaggerMs: '0' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.raceBatchStaggerMs, 'zero-not-allowed')
    assert.strictEqual(Object.keys(r.updates).length, 0)
  })
  run('空值报 empty', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), cacheTtlMs: '' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.cacheTtlMs, 'empty')
  })
  run('验真比例 0 合法', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), verifyDurRatio: '0' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.verifyDurRatio, undefined)
    assert.strictEqual(r.updates.verifyDurRatio, 0)
  })
  run('冷启动超时超过竞速总预算报 above-total-budget', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), coldStartTimeoutMs: '15' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.coldStartTimeoutMs, 'above-total-budget')
    assert.strictEqual(Object.keys(r.updates).length, 0)
  })
  run('总预算低于冷启动默认值也拦截', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), raceBudgetMs: '2' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.coldStartTimeoutMs, 'above-total-budget')
    assert.strictEqual(Object.keys(r.updates).length, 0)
  })
  run('冷启动 5s / 总预算 12s 合法', () => {
    const r = c.buildConfigUpdates(makeData(), { ...makeInputs(), coldStartTimeoutMs: '5', raceBudgetMs: '12' }, { ...c.BOOL_CONFIG_DEFAULT })
    assert.strictEqual(r.errors.coldStartTimeoutMs, undefined)
    assert.strictEqual(r.updates.coldStartTimeoutMs, 5000)
  })
  run('布尔非布尔值被拒', () => {
    const r = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT, verifyDelivery: 'false' })
    assert.strictEqual(r.errors.verifyDelivery, 'not-boolean')
  })
  run('v10.5.0 凭据 token 合法更新/空串清空', () => {
    const r = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT }, { cxzjaWyToken: '  token-abc  ', yunmgeKwToken: '' })
    assert.strictEqual(r.errors.cxzjaWyToken, undefined)
    assert.strictEqual(r.updates.cxzjaWyToken, 'token-abc')
    assert.strictEqual(r.updates.yunmgeKwToken, '')
  })
  run('v10.5.0 凭据 token 非法值整次不提交', () => {
    const r1 = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT }, { cxzjaWyToken: 'bad token' })
    assert.strictEqual(r1.errors.cxzjaWyToken, 'token-invalid')
    assert.strictEqual(Object.keys(r1.updates).length, 0)
    const r2 = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT }, { cxzjaWyToken: 'x'.repeat(c.SECRET_VALUE_MAX_LEN + 1) })
    assert.strictEqual(r2.errors.cxzjaWyToken, 'token-too-long')
    const r3 = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT }, { cxzjaWyToken: 123 })
    assert.strictEqual(r3.errors.cxzjaWyToken, 'not-string')
    const r4 = c.buildConfigUpdates(makeData(), makeInputs(), { ...c.BOOL_CONFIG_DEFAULT }, { unknownToken: 'x' })
    assert.strictEqual(r4.errors.unknownToken, 'not-in-source')
  })
})

section('init', () => {
  const src = read('src/core/init/index.ts')
  run('启动注入不再维护旧白名单', () => {
    assert(!hasCode(src, flexRe('raceOverallTimeoutMs')), '仍含死键 raceOverallTimeoutMs')
    assert(!hasCode(src, flexRe('const ALLOWED_KEYS = [')), '仍维护旧 ALLOWED_KEYS')
    assert(hasCode(src, flexRe('filterConfigForInjection')), '未改用 filterConfigForInjection')
  })
})

section('i18n', () => {
  const health = readHealthUiSource()
  run('Health.tsx 不再硬编码三种状态', () => {
    assert(!hasCode(health, flexRe("'已摘除'")), '仍硬编码已摘除')
    assert(!hasCode(health, flexRe("'限流中'")), '仍硬编码限流中')
    assert(!hasCode(health, flexRe("'被限流'")), '仍硬编码被限流')
  })
  run('Health.tsx 不再硬编码弹窗标题/按钮', () => {
    assert(!hasCode(health, flexRe('音源配置（运行参数）')), '仍硬编码配置弹窗标题')
    assert(!hasCode(health, flexRe('健康趋势（最近')), '仍硬编码趋势弹窗标题')
    assert(!hasCode(health, flexRe('>恢复默认<')), '仍硬编码恢复默认')
    assert(!hasCode(health, flexRe('>暂无历史数据')), '仍硬编码趋势空态')
  })
  run('三语言 health_* 键集合一致且含新键', () => {
    const langs = ['zh-cn', 'zh-tw', 'en-us']
    const sets = langs.map(l => {
      const d = JSON.parse(read(`src/lang/${l}.json`))
      return new Set(Object.keys(d).filter(k => k.startsWith('health_')))
    })
    for (let i = 1; i < sets.length; i++) {
      for (const k of sets[0]) assert(sets[i].has(k), `${langs[i]} 缺 ${k}`)
      for (const k of sets[i]) assert(sets[0].has(k), `zh-cn 缺 ${k}`)
    }
    for (const k of ['health_main_available', 'health_main_degraded', 'health_main_paused', 'health_main_off']) assert(sets[0].has(k), `缺 ${k}`)
  })
  run('41 个配置名/说明/9 个单位三语言齐全', () => {
    const c = CFG()
    const langs = ['zh-cn', 'zh-tw', 'en-us']
    const ds = langs.map(l => JSON.parse(read(`src/lang/${l}.json`)))
    const keySet = new Set(c.SOURCE_CONFIG_KEYS)
    const unitKeys = new Set(Object.values(c.CONFIG_UNIT_CONFIG).map(v => v.unit))
    for (const d of ds) {
      for (const k of keySet) {
        assert(d[`health_cfg_label_${k}`], `缺配置名 key: health_cfg_label_${k}`)
        assert(d[`health_cfg_desc_${k}`], `缺说明 key: health_cfg_desc_${k}`)
      }
      for (const u of unitKeys) assert(d[u], `缺单位 key: ${u}`)
      for (const k of c.SECRET_CONFIG_KEYS) {
        assert(d[`health_cfg_label_${k}`], `缺凭据名 key: health_cfg_label_${k}`)
        assert(d[`health_cfg_desc_${k}`], `缺凭据说明 key: health_cfg_desc_${k}`)
      }
      for (const k of ['health_credentials_title', 'health_credentials_desc', 'health_credentials_set_placeholder', 'health_credentials_empty_placeholder', 'health_credentials_clear', 'health_credentials_clear_placeholder', 'health_platform_risk', 'health_platform_limited', 'health_config_err_not_string', 'health_config_err_token_too_long', 'health_config_err_token_invalid']) assert(d[k], `缺 key: ${k}`)
    }
  })
})

console.log(`\n结果：${checks} 通过 / ${failures} 失败${ONLY ? `（section=${ONLY}）` : ''}`)
process.exit(failures ? 1 : 0)
