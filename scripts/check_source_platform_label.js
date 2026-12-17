#!/usr/bin/env node
/**
 * 音源标签实际平台透传契约检查。
 *
 * 用法：
 *   node scripts/check_source_platform_label.js
 *
 * 说明：
 *   - 行为层：直接转译 `src/core/music/sourceLabel.ts`，用例锁住「实际平台 · 子源名」拼装与旧字段回退；
 *   - 链路段：静态断言 preload → userApi → music/utils → online → PlayInfo/通知栏 全链路不丢 sourcePlatform。
 *   - 失败退出码 1；成功打印通过数。
 */
'use strict'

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

const read = (rel) => {
  const file = path.join(ROOT, rel)
  if (!fs.existsSync(file)) throw new Error(`缺少文件：${rel}`)
  return fs.readFileSync(file, 'utf-8')
}

const loadTs = (rel) => {
  const file = path.join(ROOT, rel)
  if (!fs.existsSync(file)) throw new Error(`缺少模块：${rel}`)
  const output = ts.transpileModule(fs.readFileSync(file, 'utf-8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: file,
  }).outputText
  const mod = { exports: {} }
  // 仅在仓库自检脚本里加载转译后的本仓 TS 模块，不执行外部输入
  // eslint-disable-next-line no-new-func
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', output)
  fn(mod.exports, require, mod, file, path.dirname(file))
  return mod.exports
}

let checks = 0
let failures = 0
const run = (name, fn) => {
  checks++
  try {
    fn()
    console.log(`✓ ${name}`)
  } catch (e) {
    failures++
    console.log(`✗ ${name} — ${e.message}`)
  }
}

const assertIncludes = (text, needle, label) => {
  assert(text.includes(needle), `${label} 缺少 ${JSON.stringify(needle)}`)
}

// 1. VM 桥不能丢 sourcePlatform
run('L1 preload 透传 sourcePlatform', () => {
  const preload = read('android/app/src/main/assets/script/user-api-preload.js')
  assertIncludes(preload, "let sourcePlatform = ''", 'preload')
  assertIncludes(preload, 'response.sourcePlatform', 'preload')
  assertIncludes(preload, 'sourcePlatform,', 'preload 返回 data')
})

run('L1 userApi 映射 sourcePlatform', () => {
  const text = read('src/core/init/userApi/index.ts')
  assertIncludes(text, 'sourcePlatform', 'userApi')
})

// 2. 取链结果向上透传
run('L2 music/utils 返回 sourcePlatform', () => {
  const text = read('src/core/music/utils.ts')
  const count = (text.match(/sourcePlatform/g) || []).length
  assert(count >= 4, `music/utils.ts 中 sourcePlatform 出现次数过少：${count}`)
})

run('L2 online.ts 构造 playSource.platform', () => {
  const text = read('src/core/music/online.ts')
  assertIncludes(text, 'platform: sourcePlatform', 'online.ts')
  assertIncludes(text, 'recordPlayResult', 'online.ts')
})

// 3. 播放状态与缓存
run('L3 playSource 类型含 platform', () => {
  assertIncludes(read('src/store/player/state.ts'), 'platform?: string', 'state.ts')
  assertIncludes(read('src/store/player/action.ts'), 'platform?: string', 'action.ts')
  assertIncludes(read('src/utils/data.ts'), 'platform?: string', 'data.ts')
})

// 4. 播放页/通知栏消费
run('L4 横屏 PlayInfo 用实际平台', () => {
  const text = read('src/screens/PlayDetail/Horizontal/Player/PlayInfo.tsx')
  assertIncludes(text, "from '@/core/music/sourceLabel'", '横屏 PlayInfo')
  assertIncludes(text, 'resolvePlayPlatform(playSource', '横屏 PlayInfo')
})

run('L4 竖屏 PlayInfo 用实际平台', () => {
  const text = read('src/screens/PlayDetail/Vertical/Player/components/PlayInfo.tsx')
  assertIncludes(text, "from '@/core/music/sourceLabel'", '竖屏 PlayInfo')
  assertIncludes(text, 'resolvePlayPlatform(playSource', '竖屏 PlayInfo')
})

run('L5 通知栏不显示音乐平台（只拼音源与音质）', () => {
  const text = read('src/plugins/player/playList.ts')
  assertIncludes(text, "from '@/core/music/sourceLabel'", 'playList')
  // 2026-11-20 口径变更：通知栏艺术家行只保留「歌手 · 音源 · 音质」。
  // 平台名会把这一行撑长，歌手名一长音质就被挤出可视区域，故这里反向锁死。
  assertIncludes(text, "buildSourceLabel('',", 'playList')
  assert(!text.includes('resolvePlayPlatform(source'), 'playList 不应再把音乐平台拼进通知栏')
})

// 5. 行为层：拼装与回退
run('L4/L5 标签行为矩阵', () => {
  const { buildSourceLabel, getPlatformNameKey, resolvePlatformName } = loadTs('src/core/music/sourceLabel.ts')
  assert(typeof buildSourceLabel === 'function', 'buildSourceLabel 必须是函数')
  assert(typeof resolvePlatformName === 'function', 'resolvePlatformName 必须是函数')
  const nameOf = (p) => ({ kw: '酷我音乐', tx: 'QQ音乐', wy: '网易云音乐' }[p] || '')
  assert.strictEqual(buildSourceLabel(nameOf('tx'), 'Juhe聚合(tx)'), 'QQ音乐 · Juhe聚合(tx)', '回退到 tx')
  assert.strictEqual(buildSourceLabel(nameOf('kw'), '溯音酷我'), '酷我音乐 · 溯音酷我', '主平台 kw')
  assert.strictEqual(buildSourceLabel(nameOf('kw'), '酷我音乐'), '酷我音乐', '子源名等于平台名时不重复')
  assert.strictEqual(buildSourceLabel('', 'Juhe聚合(tx)'), 'Juhe聚合(tx)', '平台名缺失时只显示子源名')
  assert.strictEqual(buildSourceLabel(nameOf('tx'), ''), 'QQ音乐', '子源名缺失时只显示平台名')
  assert.strictEqual(buildSourceLabel('', ''), '', '全缺失时为空')
  assert.strictEqual(buildSourceLabel('QQ音乐·Juhe聚合(tx)', 'Juhe聚合(tx)'), 'QQ音乐·Juhe聚合(tx) · Juhe聚合(tx)', '子源名已含平台时仍按统一分隔拼装（防重复由调用方传纯子源名）')
  assert.strictEqual(buildSourceLabel(nameOf('kw'), '溯音酷我', true), '酷我音乐 · 溯音酷我 · 试听', '片段追加试听标记')
  assert.strictEqual(buildSourceLabel(nameOf('kw'), '溯音酷我 · 试听版', true), '酷我音乐 · 溯音酷我 · 试听版', '子源名已含试听时不重复追加')
  assert.strictEqual(getPlatformNameKey('tx'), 'source_real_tx', '已知平台映射到 i18n key')
  assert.strictEqual(getPlatformNameKey('xm'), '', '未知平台不映射翻译 key')
  assert.strictEqual(resolvePlatformName('tx', 'QQ音乐'), 'QQ音乐', '已知平台显示翻译名')
  assert.strictEqual(resolvePlatformName('xm', ''), 'xm', '未知平台回退平台 id，不显示翻译 key')
  assert.strictEqual(resolvePlatformName('local', ''), '', '本地平台不显示平台名')

  // resolvePlayPlatform：有实际交付平台时优先，旧音源缺字段时回退歌曲主平台。
  const { resolvePlayPlatform } = loadTs('src/core/music/sourceLabel.ts')
  assert.strictEqual(resolvePlayPlatform({ platform: 'kw' }, 'tx'), 'kw', '实际交付平台优先于主平台')
  assert.strictEqual(resolvePlayPlatform({}, 'tx'), 'tx', 'playSource 无 platform 时回退主平台')
  assert.strictEqual(resolvePlayPlatform(null, 'wy'), 'wy', 'playSource 为空时回退主平台')
  assert.strictEqual(resolvePlayPlatform(undefined, undefined), '', '两者都缺失时返回空串')
  assert.strictEqual(resolvePlayPlatform({ platform: '' }, 'mg'), 'mg', '空平台回退主平台')

  // 40 组合穷举：7 个已知平台 + local + 未知 + 空 × 4 种子源名。
  // 只锁「不产生 undefined / 双分隔符 / 前后悬挂分隔符」，不锁具体文案。
  const platforms = ['all', 'bd', 'kg', 'kw', 'mg', 'tx', 'wy', 'local', 'xm', '']
  const sources = ['', 'Juhe聚合(tx)', '酷我音乐', 'QQ音乐·Juhe聚合(tx)']
  const names = {
    all: '全部音源',
    bd: '百度音乐',
    kg: '酷狗音乐',
    kw: '酷我音乐',
    mg: '咪咕音乐',
    tx: 'QQ音乐',
    wy: '网易云音乐',
  }
  for (const p of platforms) {
    assert.strictEqual(getPlatformNameKey(p), p === 'local' || p === '' || p === 'xm' ? '' : `source_real_${p}`, `平台 ${p} 的 i18n key`)
    for (const s of sources) {
      const label = buildSourceLabel(names[p] || '', s)
      assert(!/undefined|null/.test(label), `标签含 undefined/null：${p}/${s}`)
      assert(!label.includes(' ·  · '), `标签含双分隔符：${p}/${s}`)
      assert(!label.startsWith(' · ') && !label.endsWith(' · '), `标签分隔符悬挂：${p}/${s}`)
    }
  }
})

run('L1 preload/userApi 透传交付事实 fragment/lowBitrate/qualityConfidence', () => {
  const preload = read('android/app/src/main/assets/script/user-api-preload.js')
  assertIncludes(preload, 'let fragment = false', 'preload')
  assertIncludes(preload, 'let lowBitrate = false', 'preload')
  assertIncludes(preload, 'let qualityConfidence = \'\'', 'preload')
  assertIncludes(preload, 'response.fragment', 'preload')
  assertIncludes(preload, 'response.lowBitrate', 'preload')
  assertIncludes(preload, 'response.qualityConfidence', 'preload')
  const userApi = read('src/core/init/userApi/index.ts')
  assertIncludes(userApi, 'lowBitrate:', 'userApi')
  assertIncludes(userApi, 'fragment:', 'userApi')
  assertIncludes(userApi, 'qualityConfidence:', 'userApi')
})

run('L2 online/utils 构造 source 不依赖 subSource 才显示交付事实', () => {
  const online = read('src/core/music/online.ts')
  assertIncludes(online, 'subSource || sourcePlatform || fragment === true', 'online.ts')
  assertIncludes(online, 'onQuality(targetQuality, { lowBitrate', 'online.ts 成功回调')
  assertIncludes(online, 'lowBitrate: cachedLowBitrate', 'online.ts 缓存命中')
  const utils = read('src/core/music/utils.ts')
  assertIncludes(utils, 'lowBitrate?: boolean', 'utils.ts')
  assertIncludes(utils, 'lowBitrate: cachedSource?.lowBitrate', 'utils.ts 候选缓存')
})

run('L3/L4/L5 交付事实进入状态并驱动显示（含显示音源本地化）', () => {
  const state = read('src/store/player/state.ts')
  assertIncludes(state, 'playLowBitrate: boolean', 'state.ts')
  assertIncludes(state, 'qualityConfidence?:', 'state.ts playSource')
  assertIncludes(read('src/store/player/action.ts'), 'setPlayLowBitrate', 'action.ts')
  assertIncludes(read('src/store/player/hook.ts'), 'usePlayLowBitrate', 'hook.ts')
  assertIncludes(read('src/core/player/player.ts'), 'setPlayLowBitrate(meta?.lowBitrate', 'player.ts')
  const onlineList = read('src/components/OnlineList/ListItem.tsx')
  assertIncludes(onlineList, 'getSourceNameKey(item.source, sourceNameType)', 'OnlineList 本地化')
  assertIncludes(onlineList, 'prevProps.showSource === nextProps.showSource', 'OnlineList memo showSource')
  const songList = read('src/screens/Home/Views/SongList/components/Songlist/ListItem.tsx')
  assertIncludes(songList, 'getSourceNameKey(item.source, sourceNameType)', 'Songlist 本地化')
  const vInfo = read('src/screens/PlayDetail/Vertical/Player/components/PlayInfo.tsx')
  assertIncludes(vInfo, 'getSourceNameKey(actualPlatform, sourceNameType)', '竖屏平台名跟随设置')
  assertIncludes(vInfo, 'usePlayLowBitrate', '竖屏低码率')
  const hInfo = read('src/screens/PlayDetail/Horizontal/Player/PlayInfo.tsx')
  assertIncludes(hInfo, 'getSourceNameKey(actualPlatform, sourceNameType)', '横屏平台名跟随设置')
  assertIncludes(hInfo, 'usePlayLowBitrate', '横屏低码率')
  assertIncludes(read('src/plugins/player/playList.ts'), 'playLowBitrate', '通知栏低码率')
})

run('L4 getSourceNameKey real/alias/未知回退行为', () => {
  const { getSourceNameKey } = loadTs('src/core/music/sourceLabel.ts')
  assert.strictEqual(getSourceNameKey('kw'), 'source_real_kw')
  assert.strictEqual(getSourceNameKey('tx', 'alias'), 'source_alias_tx')
  assert.strictEqual(getSourceNameKey('au', 'real'), 'source_real_au')
  assert.strictEqual(getSourceNameKey('local'), '')
  assert.strictEqual(getSourceNameKey('xm'), '')
  assert.strictEqual(getSourceNameKey(''), '')
})

console.log(`\n音源标签实际平台契约：${checks - failures}/${checks} 通过`)
if (failures) {
  console.log(`失败项 ${failures} 条`)
  process.exit(1)
}
