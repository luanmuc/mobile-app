#!/usr/bin/env node
/**
 * P0 音源契约统一检查（Source Contract v2）
 *
 * 目标：
 *   P0-A1 App 侧只有一个 action 权威列表
 *   P0-A2 preload 不再维护按 source 的 action 白名单
 *   P0-A3 源侧未知 action 不注册到 App
 *   P0-A4 结果兼容旧 raw 与 v2 envelope
 *   P0-A5 失败码 retryable 语义稳定
 *   P0-A6 现有 15 个 action 全部仍有 handler
 *
 * 用法：node20 scripts/check_source_contract.js
 */
'use strict'

const { hasCode, flexRe } = require('./lib/ast-match')
const fs = require('fs')
const path = require('path')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..')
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
const run = (name, fn) => {
  try {
    fn()
    checks++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    failures++
    console.error(`  ✗ ${name}`)
    console.error(`    ${e && e.message ? e.message : e}`)
  }
}

const SECTION = (name) => console.log(`\n[${name}]`)

SECTION('contract')
const CONTRACT = () => loadTs('src/core/init/userApi/sourceContract.ts')

run('P0-A1 SOURCE_ACTIONS 恰好 15 个且集合稳定', () => {
  const { SOURCE_ACTIONS } = CONTRACT()
  assert.ok(Array.isArray(SOURCE_ACTIONS), 'SOURCE_ACTIONS 必须是数组')
  assert.strictEqual(SOURCE_ACTIONS.length, 15, `期望 15 个，实际 ${SOURCE_ACTIONS.length}`)
  assert.deepStrictEqual(
    [...SOURCE_ACTIONS].sort(),
    ['cancelMusicUrl', 'config', 'exportHealthState', 'forceQualityProbe', 'health', 'healthEvents', 'lyric', 'musicUrl', 'pic', 'probe', 'probeSource', 'reportPlayback', 'restoreHealthState', 'toggle', 'trend'].sort(),
  )
})

run('P0-A3 未知 action 被过滤、合法 action 保留', () => {
  const { normalizeSourceInfo } = CONTRACT()
  const info = normalizeSourceInfo({
    kw: {
      type: 'music',
      actions: ['musicUrl', 'lyric', 'pic', 'health', 'toggle', 'probe', 'config', 'trend', 'healthEvents', 'exportHealthState', 'restoreHealthState', 'foo'],
      qualitys: ['128k', 'bogus'],
    },
    bad: { type: 'video', actions: ['musicUrl'], qualitys: ['128k'] },
  })
  assert.deepStrictEqual(Object.keys(info), ['kw'], '非 music 源必须被丢弃')
  assert.ok(info.kw.actions.includes('lyric'), '合法 lyric 必须保留')
  assert.ok(info.kw.actions.includes('exportHealthState'), '合法 exportHealthState 必须保留')
  assert.ok(info.kw.actions.includes('restoreHealthState'), '合法 restoreHealthState 必须保留')
  assert.ok(!info.kw.actions.includes('foo'), '未知 foo 必须被过滤')
  assert.deepStrictEqual(info.kw.qualitys, ['128k'], '非法音质必须被过滤')
})

run('P0-A4 v2 成功 envelope 取 data', () => {
  const { unwrapSourceResult } = CONTRACT()
  const result = unwrapSourceResult({ ok: true, data: { url: 'https://x.test/a.mp3', type: '128k' } })
  assert.deepStrictEqual(result, { url: 'https://x.test/a.mp3', type: '128k' })
})

run('P0-A4 旧 raw 对象原样返回', () => {
  const { unwrapSourceResult } = CONTRACT()
  const legacy = { url: 'https://x.test/a.mp3', type: '128k', subSource: 's' }
  assert.deepStrictEqual(unwrapSourceResult(legacy), legacy)
})

run('P0-A4 v2 失败 envelope 抛 code: message', () => {
  const { unwrapSourceResult } = CONTRACT()
  assert.throws(
    () => unwrapSourceResult({ ok: false, error: { code: 'TIMEOUT', message: '请求超时' } }),
    /TIMEOUT: 请求超时/,
  )
})

run('P0-A5 19 个错误码且 retryable 默认稳定', () => {
  const { SOURCE_ERROR_CODES, getErrorRetryable } = CONTRACT()
  assert.deepStrictEqual(
    [...SOURCE_ERROR_CODES].sort(),
    ['NETWORK_TIMEOUT', 'BUDGET_EXHAUSTED', 'NETWORK_ERROR', 'PARAM_ERROR', 'RATE_LIMIT', 'SERVER_ERROR', 'NOT_FOUND', 'SONG_MISMATCH', 'CONFIG_ERROR', 'LINK_EXPIRED', 'PREVIEW_FRAGMENT', 'NOT_AUDIO', 'STREAM_PLAYLIST', 'TRUNCATED_MEDIA', 'BAD_ENVELOPE', 'CONTRACT_ERROR', 'PLAYBACK_FAILED', 'UNSUPPORTED_ACTION', 'CANCELED'].sort(),
  )
  for (const code of ['NETWORK_ERROR', 'NETWORK_TIMEOUT', 'RATE_LIMIT', 'SERVER_ERROR', 'LINK_EXPIRED', 'TRUNCATED_MEDIA', 'BAD_ENVELOPE']) {
    assert.strictEqual(getErrorRetryable(code), true, `${code} 应默认可重试`)
  }
  for (const code of ['NOT_FOUND', 'SONG_MISMATCH', 'NOT_AUDIO', 'PARAM_ERROR', 'CONFIG_ERROR', 'BUDGET_EXHAUSTED', 'PLAYBACK_FAILED', 'UNSUPPORTED_ACTION', 'CANCELED']) {
    assert.strictEqual(getErrorRetryable(code), false, `${code} 应默认不可重试`)
  }
})

SECTION('availability')
run('P1-A5 au 默认 search/playback 双关，播放链路有显式拒绝', () => {
  const { AUDIUS_SEARCH_ENABLED, AUDIUS_PLAYBACK_ENABLED, isPlaybackSourceEnabled, isSearchSourceEnabled } = loadTs('src/config/sourceAvailability.ts')
  assert.strictEqual(AUDIUS_SEARCH_ENABLED, false, 'R89 默认必须关闭 au 搜索；单独打开会产生不可播死链')
  assert.strictEqual(AUDIUS_PLAYBACK_ENABLED, false, 'R89 默认必须关闭 au 播放')
  assert.strictEqual(isSearchSourceEnabled('au'), false, 'au 不得进入搜索源')
  assert.strictEqual(isPlaybackSourceEnabled('au'), false, 'au 不得进入播放源')
  assert.strictEqual(isSearchSourceEnabled('kw'), true, '非 au 源不应被误伤')
  const sdk = read('src/utils/musicSdk/index.js')
  assert.ok(sdk.includes('playbackSources'), 'musicSdk 缺少 playbackSources 注册')
  assert.ok(sdk.includes('searchSources'), 'musicSdk 缺少 searchSources 注册')
  const online = read('src/core/music/online.ts')
  assert.ok(online.includes('createSourceDisabledError'), 'online.ts 缺少 au 主动下线门禁')
})

SECTION('fallback-owner')
run('P1-A1 normalizeSourceInfo 透出 owner，缺省/非法回退 host', () => {
  const { normalizeSourceInfo } = CONTRACT()
  const info = normalizeSourceInfo({
    kw: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'], fallbackOwner: 'source' },
    tx: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'], fallbackOwner: 'bogus' },
    wy: { type: 'music', actions: ['musicUrl'], qualitys: ['128k'] },
  })
  assert.strictEqual(info.kw.fallbackOwner, 'source')
  assert.strictEqual(info.tx.fallbackOwner, 'host')
  assert.strictEqual(info.wy.fallbackOwner, 'host')
})

run('P1-A4 shouldHostFallback 仅 source 关闭 host 换源', () => {
  const { shouldHostFallback } = CONTRACT()
  assert.strictEqual(shouldHostFallback('source'), false)
  assert.strictEqual(shouldHostFallback('host'), true)
  assert.strictEqual(shouldHostFallback(undefined), true)
})

SECTION('preload')
run('P0-A2 preload 不再维护 supportActions 白名单', () => {
  const source = read('android/app/src/main/assets/script/user-api-preload.js')
  assert.ok(!hasCode(source, flexRe('supportActions')), 'preload 仍存在 supportActions')
  assert.ok(hasCode(source, flexRe('actions: userSource.actions')), 'actions 必须直接来自 userSource.actions')
})

run('P0-A4 preload 在分发前解 v2 envelope', () => {
  const source = read('android/app/src/main/assets/script/user-api-preload.js')
  assert.ok(hasCode(source, flexRe('const unwrapResponse')), 'preload 缺少 unwrapResponse')
  assert.ok(hasCode(source, flexRe('response = unwrapResponse(response)')), 'preload 未在 switch 前解 envelope')
})

run('P1-A2 preload 透传 fallbackOwner', () => {
  const source = read('android/app/src/main/assets/script/user-api-preload.js')
  assert.ok(hasCode(source, flexRe('fallbackOwner: userSource.fallbackOwner')), 'preload 未透传 fallbackOwner')
})

SECTION('init')
run('P1-A3 App 保存 fallbackOwners 映射并在换源前判断', () => {
  const source = read('src/core/init/userApi/index.ts')
  assert.ok(hasCode(source, flexRe('global.lx.fallbackOwners')), 'index.ts 未写入 fallbackOwners')
  assert.ok(hasCode(read('src/core/music/utils.ts'), flexRe('shouldHostFallback')), 'utils.ts 换源前缺少 host gate')
})

run('P0-A7 preload 透传 export/restore 两个宿主持久化 action', () => {
  const preload = read('android/app/src/main/assets/script/user-api-preload.js')
  for (const action of ['exportHealthState', 'restoreHealthState']) {
    assert.ok(hasCode(preload, new RegExp(`case '${action}'`)), `preload handleRequest 缺少 case '${action}'`)
  }
})

run('P0-A6 App switch 覆盖全部 SOURCE_ACTIONS', () => {
  const { SOURCE_ACTIONS } = CONTRACT()
  const source = read('src/core/init/userApi/index.ts')
  const cases = new Set([...source.matchAll(/case '([^']+)':/g)].map(m => m[1]))
  for (const action of SOURCE_ACTIONS) assert.ok(cases.has(action), `index.ts 缺少 case '${action}'`)
})

SECTION('sf-closure')
run('SF-02 源仓缓存契约字段在 preload 与 App userApi 全链路透传', () => {
  const preload = read('android/app/src/main/assets/script/user-api-preload.js')
  for (const k of ['expiresAt', 'verified', 'cacheable']) assert.ok(preload.includes(k), `preload 缺少 ${k} 透传`)
  const userApi = read('src/core/init/userApi/index.ts')
  assert.ok(userApi.includes('expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : 0'), 'userApi 缺少 expiresAt 归一')
  assert.ok(userApi.includes('verified: data?.verified !== false'), 'userApi 缺少 verified 归一')
  assert.ok(userApi.includes('cacheable: data?.cacheable !== false'), 'userApi 缺少 cacheable 归一')
  const data = read('src/utils/data.ts')
  assert.ok(data.includes('Math.min(') && data.includes('expiresAt'), 'data.ts 缺少 expiresAt TTL 收敛')
  assert.ok(data.includes('removeData(key)'), 'data.ts 缺少不可缓存结果拒绝落盘')
  assert.ok(data.includes('MUSIC_URL_UNVERIFIED_TTL_MS') && data.includes('entry.verified === false'), 'data.ts 缺少未验真短 TTL 收敛（R169）')
  assert.ok(data.includes('meta.cacheable === false') && data.includes('entry.verified = false'), 'data.ts 未区分不可缓存与未验真短缓存（R169）')
})
run('SF-09 App 取消链路：canceleFn 通知源侧且候选/主请求/预算超时接入取消', () => {
  const userApi = read('src/core/init/userApi/index.ts')
  assert.ok(userApi.includes('action: \'cancelMusicUrl\''), 'userApi 未发送 cancelMusicUrl')
  assert.ok(userApi.includes('abortUserApiRequest(requestKey)'), 'canceleFn 未中止待决 userApi 请求')
  const utils = read('src/core/music/utils.ts')
  assert.ok(utils.includes('canceleFn?.()'), 'utils 未调用音源返回的 canceleFn')
  assert.ok(utils.includes('raceWithBudget(reqPromise, playbackBudget, playbackAttempts, () => { try { cancelRequest?.() } catch {} })'), '候选请求未把 cancel 回调传给 raceWithBudget')
  assert.ok(utils.includes('(reqPromise, playbackBudget, playbackAttempts, () => { try { cancelPrimaryRequest?.() } catch {} })'), '主请求未把 cancel 回调传给 raceWithBudget')
  assert.ok(utils.includes('cancel: () =>'), '候选任务缺少 cancel 回调')
  const preload = read('android/app/src/main/assets/script/user-api-preload.js')
  assert.ok(preload.includes('case \'cancelMusicUrl\''), 'preload 缺少 cancelMusicUrl 响应分支')
})

const total = checks + failures
console.log(`\n===== 音源契约检查汇总：${checks} 通过 / ${failures} 失败 / 共 ${total} =====`)
if (failures) process.exit(1)
