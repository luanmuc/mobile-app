#!/usr/bin/env node
/**
 * 播放全流程修复回归：定时器可取消 / 取链可取消 / 重试分类 / 预加载锁 /
 * URL 缓存 TTL 与子源停用 / 严格同档缓存命中（R165 起取消双向跨档）。
 * 直接转译生产模块，只 mock 原生与存储边界。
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

const loadTs = (rel, stubs = {}) => {
  const file = path.join(ROOT, rel)
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: file,
  }).outputText
  const mod = { exports: {} }
  const localRequire = (id) => {
    if (id in stubs) return stubs[id]
    if (id.startsWith('@/')) {
      const target = path.join(ROOT, 'src', id.slice(2))
      if (fs.existsSync(target + '.ts')) return loadTs(path.relative(ROOT, target + '.ts'), stubs)
      if (fs.existsSync(target + '.js')) return require(target + '.js')
      const idx = path.join(target, 'index.ts')
      if (fs.existsSync(idx)) return loadTs(path.relative(ROOT, idx), stubs)
    }
    if (id.startsWith('./') || id.startsWith('../')) {
      const target = path.resolve(path.dirname(file), id)
      if (fs.existsSync(target + '.ts')) return loadTs(path.relative(ROOT, target + '.ts'), stubs)
      if (fs.existsSync(target + '.js')) return require(target + '.js')
    }
    return require(id)
  }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', output)(mod.exports, localRequire, mod, file, path.dirname(file))
  return mod.exports
}

const checks = []
const run = (name, fn) => checks.push({
  name,
  fn,
  globals: { lx: global.lx, app_event: global.app_event, state_event: global.state_event, list_event: global.list_event, i18n: global.i18n },
})
const flush = async(n = 4) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)) }

// ---------- 1. 重试分类纯函数 ----------
{
  const guard = loadTs('src/core/music/playbackGuard.ts')
  run('PF1 错误码/限流/瞬时错误分类', () => {
    assert.strictEqual(guard.getPlaybackErrorCode({ message: 'LICENSE: no' }), 'LICENSE')
    assert.strictEqual(guard.getPlaybackErrorCode({ code: 'rate_limit', message: 'x' }), 'RATE_LIMIT')
    assert.strictEqual(guard.isRateLimitPlaybackError({ message: 'RATE_LIMIT: busy' }), true)
    assert.strictEqual(guard.isRateLimitPlaybackError({ message: '服务器繁忙' }), true)
    assert.strictEqual(guard.isRateLimitPlaybackError({ code: 'NOT_FOUND', message: 'NOT_FOUND: x' }), false)
    assert.strictEqual(guard.shouldRetryPlaybackError({ code: 'NETWORK_ERROR', message: 'NETWORK_ERROR: x' }), true)
    assert.strictEqual(guard.shouldRetryPlaybackError({ code: 'SERVER_ERROR', message: 'SERVER_ERROR: 502' }), true)
    assert.strictEqual(guard.shouldRetryPlaybackError({ code: 'NETWORK_TIMEOUT', message: 'NETWORK_TIMEOUT: timeout' }), false)
    assert.strictEqual(guard.shouldRetryPlaybackError({ code: 'LICENSE', message: 'LICENSE: no' }), false)
  })
}

// ---------- 1b. R180 取消信号与下一首预热优先级协调 ----------
{
  const guard = loadTs('src/core/music/playbackGuard.ts')
  const priority = loadTs('src/core/player/preloadPriority.ts')
  run('PF11 R180 取消信号可即时中止并可重复 cancel；预热在飞时升级等待 idle', async() => {
    const { signal, cancel } = guard.createPlaybackCancelSource()
    let hits = 0
    signal.addEventListener('abort', () => { hits++ })
    assert.strictEqual(signal.aborted, false)
    cancel(); cancel()
    assert.strictEqual(signal.aborted, true)
    assert.strictEqual(hits, 1, '重复 cancel 只触发一次中止回调')
    assert.throws(() => guard.throwIfPlaybackCanceled(signal), (e) => e && e.code === 'CANCELED')
    assert.strictEqual(guard.isPlaybackCanceledError({ code: 'CANCELED', message: 'CANCELED: x' }), true)

    assert.strictEqual(priority.isNextTrackPreloadBusy(), false)
    priority.beginNextTrackPreload()
    assert.strictEqual(priority.isNextTrackPreloadBusy(), true)
    let idle = false
    const waiting = priority.waitForNextTrackPreloadIdle().then(() => { idle = true })
    await flush(2)
    assert.strictEqual(idle, false, '预热在飞时后台升级必须继续等待')
    priority.finishNextTrackPreload()
    await waiting
    assert.strictEqual(idle, true, '预热结束后应唤醒后台升级')
    assert.strictEqual(priority.isNextTrackPreloadBusy(), false)
    const c1 = priority.getNextTrackPreloadCycle()
    priority.beginNextTrackPreload(); priority.beginNextTrackPreload()
    priority.finishNextTrackPreload()
    assert.strictEqual(priority.isNextTrackPreloadBusy(), true, '并发预热未全部结束仍视为忙')
    priority.finishNextTrackPreload()
    assert.ok(priority.getNextTrackPreloadCycle() > c1)
  })
}

// ---------- 2. URL 缓存 TTL / 停用清理 ----------
{
  const store = new Map()
  const clone = v => v == null ? v : JSON.parse(JSON.stringify(v))
  const storage = {
    getData: async(k) => store.has(k) ? clone(store.get(k)) : null,
    saveData: async(k, v) => { store.set(k, clone(v)) },
    removeData: async(k) => { store.delete(k) },
    getAllKeys: async() => [...store.keys()],
    getDataMultiple: async(keys) => keys.map(k => [k, store.has(k) ? clone(store.get(k)) : null]),
    saveDataMultiple: async(pairs) => { for (const [k, v] of pairs) store.set(k, clone(v)) },
    removeDataMultiple: async(keys) => { for (const k of keys) store.delete(k) },
  }
  let controls = {}
  const storageDataPrefix = new Proxy({}, { get: (_t, k) => `@${String(k)}_` })
  const data = loadTs('src/utils/data.ts', {
    '@/plugins/storage': storage,
    '@/config/constant': { storageDataPrefix, DEFAULT_SETTING: {}, LIST_IDS: {} },
    './common': { throttle: fn => fn },
    '@/core/init/userApi/builtinSource': { buildOverwrittenApiInfo: () => ({}) },
    '@/core/sourceHealthPersistence': { readSourceHealthControls: async() => ({ v: 2, savedAt: Date.now(), controls }) },
  })
  const music = { id: 'cache1', name: '歌', singer: 'x', source: 'kw' }
  run('PF2 URL 缓存带时间戳，过期与旧字符串条目都失效', async() => {
    store.clear()
    await data.saveMusicUrl(music, '128k', 'https://a.test/1.mp3')
    assert.strictEqual(await data.getMusicUrl(music, '128k'), 'https://a.test/1.mp3')
    const key = '@musicUrl_cache1_128k'
    store.set(key, { url: 'https://a.test/old.mp3', ts: Date.now() - 7 * 60 * 60 * 1000 })
    assert.strictEqual(await data.getMusicUrl(music, '128k'), '')
    assert.strictEqual(store.has(key), false, '过期条目应被清理')
    store.set(key, { url: 'https://a.test/hi.mp3', ts: Date.now() })
    assert.strictEqual(await data.getMusicUrl(music, 'flac'), '', '不存在的档位不命中')
    await data.saveMusicUrl(music, 'flac', 'https://a.test/f.mp3')
    store.set('@musicUrl_cache1_flac', { url: 'https://a.test/f.mp3', ts: Date.now() - 31 * 60 * 1000 })
    assert.strictEqual(await data.getMusicUrl(music, 'flac'), '', '高音质 30 分钟过期')
    store.set(key, 'https://a.test/legacy.mp3')
    assert.strictEqual(await data.getMusicUrl(music, '128k'), '', '旧版裸字符串视为过期')
    // R169：未验真交付短 TTL 仅 2 分钟（预取接力），不长期缓存；cacheable=false 仍拒绝落盘并清旧条目
    store.clear()
    await data.saveMusicUrl(music, '128k', 'https://a.test/unverified.mp3', { verified: false, cacheable: true })
    assert.strictEqual(await data.getMusicUrl(music, '128k'), 'https://a.test/unverified.mp3', '未验真短缓存应立即命中')
    assert.deepStrictEqual(store.get('@musicUrl_cache1_128k'), { url: 'https://a.test/unverified.mp3', ts: store.get('@musicUrl_cache1_128k').ts, verified: false })
    store.set('@musicUrl_cache1_128k', { url: 'https://a.test/unverified.mp3', ts: Date.now() - 3 * 60 * 1000, verified: false })
    assert.strictEqual(await data.getMusicUrl(music, '128k'), '', '未验真缓存超过 2 分钟应失效')
    await data.saveMusicUrl(music, 'flac', 'https://a.test/old-flac.mp3')
    await data.saveMusicUrl(music, 'flac', 'https://a.test/no-cache.mp3', { cacheable: false })
    assert.strictEqual(await data.getMusicUrl(music, 'flac'), '', 'cacheable=false 应拒绝落盘并清旧条目')
    await data.saveMusicUrl(music, '320k', 'https://a.test/expire-soon.mp3', { expiresAt: Date.now() + 1000 })
    store.set('@musicUrl_cache1_320k', { url: 'https://a.test/expire-soon.mp3', ts: Date.now() - 2000, expiresAt: Date.now() - 1 })
    assert.strictEqual(await data.getMusicUrl(music, '320k'), '', 'expiresAt 已过期应失效')
    // R178：请求档槽位可记录实际交付档，读取时必须回传真实交付档（不冒充请求档）
    store.clear()
    await data.saveMusicUrl(music, 'flac24bit', 'https://a.test/down.mp3', { quality: '320k', verified: true })
    const downEntry = await data.getMusicUrlEntry(music, 'flac24bit')
    assert.strictEqual(downEntry.url, 'https://a.test/down.mp3')
    assert.strictEqual(downEntry.quality, '320k')
    await data.saveMusicUrl(music, 'flac', 'https://a.test/legacy-flac.mp3')
    assert.strictEqual((await data.getMusicUrlEntry(music, 'flac')).quality, 'flac', '无 quality 字段的旧条目按请求档回落')
  })
  run('PF3 子源停用判断与按子源清缓存', async() => {
    store.clear()
    controls = { bad: { enabled: false }, good: { enabled: true } }
    assert.strictEqual(await data.isMusicSourceDisabled('bad'), true)
    assert.strictEqual(await data.isMusicSourceDisabled('good'), false)
    assert.strictEqual(await data.isMusicSourceDisabled(''), false)
    const a = { id: 'sa', name: 'A', singer: 'x', source: 'kw' }
    const b = { id: 'sb', name: 'B', singer: 'x', source: 'kw' }
    await data.saveMusicUrl(a, '128k', 'https://a.test/a.mp3')
    await data.saveMusicSource(a, '128k', { id: 'bad', name: '坏源' })
    await data.saveMusicUrl(b, '128k', 'https://a.test/b.mp3')
    await data.saveMusicSource(b, '128k', { id: 'good', name: '好源' })
    await data.clearMusicUrlBySource('bad')
    assert.strictEqual(await data.getMusicUrl(a, '128k'), '')
    assert.strictEqual(await data.getStoreMusicSource(a, '128k'), null)
    assert.strictEqual(await data.getMusicUrl(b, '128k'), 'https://a.test/b.mp3')
    assert.strictEqual((await data.getStoreMusicSource(b, '128k')).id, 'good')
  })
}

// ---------- 3. online.ts 严格同档缓存与停用子源跳过 ----------
{
  const cache = new Map()
  const deleted = []
  const disabled = new Set()
  let networkCalls = 0
  let deliveryOverride = {}
  const qualities = []
  const online = loadTs('src/core/music/online.ts', {
    '@/utils/data': {
      saveLyric: async() => {},
      saveMusicUrl: async() => {},
      saveMusicSource: async() => {},
      getMusicUrl: async(music, q) => cache.get(`${music.id}_${q}`) || '',
      getMusicUrlEntry: async(music, q) => {
        const url = cache.get(`${music.id}_${q}`)
        if (!url) return null
        return { url, quality: cache.get(`q_${music.id}_${q}`) || q }
      },
      getStoreMusicSource: async(music, q) => cache.get(`src_${music.id}_${q}`) || null,
      deleteMusicUrl: async(music, q) => { deleted.push(`${music.id}_${q}`); cache.delete(`${music.id}_${q}`) },
      isMusicSourceDisabled: async(id) => disabled.has(id),
    },
    '@/core/list': { updateListMusics: async() => {} },
    '@/store/setting/state': { __esModule: true, default: { setting: { 'player.playQuality': 'flac' } } },
    './utils': {
      buildLyricInfo: x => x,
      getPlayQuality: () => 'flac',
      handleGetOnlineLyricInfo: async() => ({}),
      handleGetOnlinePicUrl: async() => ({}),
      getCachedLyricInfo: async() => null,
      handleGetOnlineMusicUrl: async({ onToggleSource }) => {
        networkCalls++
        return {
          url: 'https://net.test/song.mp3',
          quality: 'flac',
          musicInfo: { id: 's1', name: '歌', singer: 'x', source: 'kw' },
          isFromCache: false,
          subSource: 'suyin',
          subSourceName: '溯音',
          sourcePlatform: 'kw',
          fragment: false,
          qualityConfidence: 'exact',
          requestedQuality: 'flac',
          expiresAt: 0,
          verified: true,
          cacheable: true,
          attempts: [],
          ...deliveryOverride,
        }
      },
    },
    '@/utils/log': { log: { diagnose: () => {}, info: () => {}, warn: () => {}, error: () => {} } },
    '@/core/healthLog': {
      createHealthTraceId: () => 'trace',
      recordCacheHit: async() => {},
      recordPlayResult: async() => {},
      setPendingPlayback: () => {},
    },
    './playbackGuard': loadTs('src/core/music/playbackGuard.ts'),
    '@/config/sourceAvailability': loadTs('src/config/sourceAvailability.ts'),
    '@/core/license': { isUnlocked: async() => true },
  })
  const musicInfo = { id: 's1', name: '歌', singer: 'x', source: 'kw' }
  run('PF4 URL 缓存严格同档：请求 flac 不得命中 320k 槽，重新取链', async() => {
    cache.clear(); disabled.clear(); networkCalls = 0; qualities.length = 0
    cache.set('s1_320k', 'https://cache.test/320.mp3')
    cache.set('src_s1_320k', { id: 'suyin', name: '溯音', platform: 'kw' })
    let seenSource = null
    const url = await online.getMusicUrl({
      musicInfo,
      quality: 'flac',
      isRefresh: false,
      onQuality: q => qualities.push(q),
      onSource: s => { seenSource = s },
    })
    assert.strictEqual(url, 'https://net.test/song.mp3')
    assert.strictEqual(networkCalls, 1)
    assert.deepStrictEqual(qualities, ['flac'])
    assert.strictEqual(seenSource.id, 'suyin')
    // R171：预取结果内存交接——片段/不可落盘结果也能秒接下一曲，实际档位与片段标记原样回传；单次消费
    networkCalls = 0; qualities.length = 0
    deliveryOverride = { url: 'https://net.test/frag.m4a', quality: '320k', fragment: true, cacheable: false, verified: false, expiresAt: 0 }
    let seenPrefetchMeta = null
    const prefetchUrl = await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false, recordPlay: false, onDeliveryMeta: m => { seenPrefetchMeta = m } })
    assert.strictEqual(prefetchUrl, 'https://net.test/frag.m4a')
    assert.strictEqual(networkCalls, 1)
    assert.strictEqual(seenPrefetchMeta.requestedQuality, 'flac')
    assert.strictEqual(seenPrefetchMeta.quality, '320k')
    let handoffSource = null
    let handoffFragment = false
    let handoffMeta = null
    const handoffUrl = await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false, onQuality: q => qualities.push(q), onSource: s => { handoffSource = s }, onFragment: f => { handoffFragment = f }, onDeliveryMeta: m => { handoffMeta = m } })
    assert.strictEqual(handoffUrl, 'https://net.test/frag.m4a')
    assert.strictEqual(networkCalls, 2, 'R178：预取到 fragment=true 的片段交接必须丢弃，真实点播重新走完整取链')
    assert.deepStrictEqual(qualities, ['320k'], '必须回传实际交付档位')
    assert.strictEqual(handoffFragment, true)
    assert.strictEqual(handoffSource.id, 'suyin')
    assert.strictEqual(handoffMeta.verified, false, '必须保留原验真标记，供预取器按未验真节奏刷新')
    assert.strictEqual(handoffMeta.cacheable, false, '必须保留原可缓存标记，不得伪装长期缓存')
    const againUrl = await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false })
    assert.strictEqual(againUrl, 'https://net.test/frag.m4a')
    assert.strictEqual(networkCalls, 3, '片段 cacheable=false 不得落盘复用，再次播放仍需重新取链')
    deliveryOverride = { url: 'https://net.test/expire.m4a', expiresAt: Date.now() + 1000 }
    networkCalls = 0
    await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false, recordPlay: false })
    const expiredHandoff = await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false })
    assert.strictEqual(expiredHandoff, 'https://net.test/expire.m4a')
    assert.strictEqual(networkCalls, 2, '剩余寿命不足安全边际的预取结果不进入内存交接')
    deliveryOverride = {}
  })
  run('PF4b 同档命中缓存且旧缓存无置信度旁路时回传 unknown', async() => {
    cache.clear(); disabled.clear(); networkCalls = 0; qualities.length = 0
    cache.set('s1_320k', 'https://cache.test/320.mp3')
    cache.set('src_s1_320k', { id: 'suyin', name: '溯音', platform: 'kw' })
    let seenSource = null
    let seenConfidence = null
    const url = await online.getMusicUrl({
      musicInfo,
      quality: '320k',
      isRefresh: false,
      onQuality: (q, meta) => { qualities.push(q); seenConfidence = meta?.qualityConfidence },
      onSource: s => { seenSource = s },
    })
    assert.strictEqual(url, 'https://cache.test/320.mp3')
    assert.strictEqual(networkCalls, 0)
    assert.deepStrictEqual(qualities, ['320k'])
    assert.strictEqual(seenConfidence, 'unknown')
    assert.strictEqual(seenSource.qualityConfidence, 'unknown')
  })
  run('PF4c R178 请求档槽位缓存降档结果时按实际交付档回传', async() => {
    cache.clear(); disabled.clear(); networkCalls = 0; qualities.length = 0
    cache.set('s1_flac24bit', 'https://cache.test/down-320.mp3')
    cache.set('q_s1_flac24bit', '320k')
    cache.set('src_s1_320k', { id: 'suyin', name: '溯音', platform: 'kw' })
    let seenSource = null
    const url = await online.getMusicUrl({
      musicInfo,
      quality: 'flac24bit',
      isRefresh: false,
      onQuality: q => qualities.push(q),
      onSource: s => { seenSource = s },
    })
    assert.strictEqual(url, 'https://cache.test/down-320.mp3')
    assert.strictEqual(networkCalls, 0, '请求 flac24bit 命中已缓存的降档交付结果，不应重跑整条降档链')
    assert.deepStrictEqual(qualities, ['320k'], '必须按条目记录的实际交付档回传，不得冒充 flac24bit')
    assert.strictEqual(seenSource.id, 'suyin', '子源按实际交付档槽位读取')
  })
  run('PF5 已停用健康子源的缓存跳过并清理后重新取链', async() => {
    cache.clear(); disabled.clear(); networkCalls = 0; deleted.length = 0
    cache.set('s1_flac', 'https://cache.test/bad.mp3')
    cache.set('src_s1_flac', { id: 'bad', name: '坏源', platform: '' })
    disabled.add('bad')
    const url = await online.getMusicUrl({ musicInfo, quality: 'flac', isRefresh: false })
    assert.strictEqual(url, 'https://net.test/song.mp3')
    assert.strictEqual(networkCalls, 1)
    assert(deleted.includes('s1_flac'), '停用子源缓存应被删除')
  })
}

// ---------- 4. player.ts 取消在途取链 + 定时器清理 + 重试分类 ----------
{
  const timers = new Map()
  let timerSeq = 0
  const BackgroundTimer = {
    setTimeout: (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, ms }); return id },
    clearTimeout: (id) => { timers.delete(id) },
    setInterval: (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, ms }); return id },
    clearInterval: (id) => { timers.delete(id) },
  }
  const calls = { setResource: 0, setPause: 0, setPlay: 0, setStop: 0, status: [], playNext: 0, musicResolve: 0 }
  let urlHandler = async() => 'https://audio.test/ok.mp3'
  const lx = { isPlayedStop: false, gettingUrlId: '', playerTrackId: '', playInfo: {}, apis: {} }
  const playerState = {
    playMusicInfo: {
      musicInfo: { id: 'p1', name: '歌', singer: 'x', source: 'kw' },
      listId: 'list1',
      isTempPlay: false,
    },
    playInfo: {
      playerListId: 'list1',
      playerPlayIndex: 0,
    },
    isPlay: false,
    tempPlayList: [],
    playedList: [],
    playQuality: '128k',
    playSource: null,
    musicInfo: { id: 'p1', name: '歌', singer: 'x' },
    progress: { nowPlayTime: 0 },
  }
  const settingState = { setting: { 'player.togglePlayMethod': 'listLoop', 'player.isAutoCleanPlayedList': false, 'list.addMusicLocationType': 'top' } }
  global.lx = lx
  global.i18n = { t: k => k }
  global.app_event = { error: () => {}, stop: () => {} }
  const player = loadTs('src/core/player/player.ts', {
    '@/plugins/player': {
      isInitialized: () => true,
      isEmpty: () => false,
      setPlay: () => { calls.setPlay++ },
      setPause: async() => { calls.setPause++ },
      setStop: async() => { calls.setStop++ },
      setResource: () => { calls.setResource++ },
      initTrackInfo: async() => {},
    },
    '@/store/player/state': { __esModule: true, default: playerState },
    '@/store/setting/state': { __esModule: true, default: settingState },
    '@/store/player/action': { __esModule: true, default: { setPlayQuality: () => {}, setPlayQualityConfidence: () => {}, setPlayLowBitrate: () => {}, setPlaySource: () => {}, setStatusText: () => {} } },
    '@/core/player/playInfo': { getList: () => [], setPlayMusicInfo: () => {}, setMusicInfo: () => {}, setPlayListId: () => {} },
    '@/core/player/playedList': { clearPlayedList: () => {}, addPlayedList: () => {}, removePlayedList: () => {} },
    '@/core/player/tempPlayList': { clearTempPlayeList: () => {}, removeTempPlayList: () => {} },
    '@/core/music': {
      getMusicUrl: async(opts) => urlHandler(opts),
      getPicPath: async() => '',
      getLyricInfo: async() => ({}),
    },
    '@/core/music/utils': { formatPlayError: e => String(e.message || e) },
    '@/core/music/playbackGuard': loadTs('src/core/music/playbackGuard.ts'),
    '@/utils/message': { requestMsg: { tooManyRequests: '服务器繁忙', cancelRequest: '取消http请求' } },
    '@/utils/common': { getRandom: () => 0 },
    '@/utils/logger': { logger: { error: () => {}, musicResolve: () => { calls.musicResolve++ }, player: () => {}, warn: () => {} } },
    '@/utils/tools': { checkIgnoringBatteryOptimization: async() => {}, checkNotificationPermission: async() => {}, debounceBackgroundTimer: fn => fn, toast: () => {} },
    '@/config/constant': { LIST_IDS: { LOVE: 'love' } },
    '@/core/list': { addListMusics: () => {}, removeListMusics: () => {} },
    '@/core/dislikeList': { addDislikeInfo: async() => {} },
    '@/core/player/repeatMode': { syncNotificationRepeatMode: () => {} },
    '@/core/desktopLyric': { syncLyricButtonByState: () => {} },
    '@/core/player/playStatus': { setStatusText: text => calls.status.push(text) },
    './utils': { filterList: async() => ({ filteredList: [], playerIndex: -1 }) },
    '@/core/player/volumeFade': { withTrackChangeFade: async(_ms, _v, fn) => fn(), withResumeFade: async(_ms, _v, fn) => fn() },
    '@/core/player/volumeFadeCurve': { normalizeFadeMs: x => x },
    '@/core/player/equalizer': { applyEqualizer: () => {} },
    'react-native-background-timer': { __esModule: true, default: BackgroundTimer },
    '@/config/sourceAvailability': loadTs('src/config/sourceAvailability.ts'),
  })
  run('PF6 取链中暂停/切换会取消在途请求，晚到 URL 不自动起播', async() => {
    timers.clear(); calls.setResource = 0; calls.setPause = 0
    lx.gettingUrlId = ''
    let resolveUrl
    urlHandler = () => new Promise(resolve => { resolveUrl = resolve })
    const m = { id: 'pf6', name: '歌', singer: 'x', source: 'kw' }
    player.setMusicUrl(m, false)
    assert.strictEqual(lx.gettingUrlId, 'pf6')
    player.togglePlay()
    assert.strictEqual(lx.gettingUrlId, '')
    resolveUrl('https://audio.test/late.mp3')
    await flush()
    assert.strictEqual(calls.setResource, 0, '取消后的晚到 URL 不应 setResource')
    assert.strictEqual(calls.setPause, 1)
  })
  run('PF7 确定性错误不重试，瞬时 NETWORK_ERROR 只重试一次；失败定时器可由 pause 清理', async() => {
    lx.gettingUrlId = ''
    let count = 0
    const resetCount = () => { count = 0 }
    urlHandler = async() => { count++; throw Object.assign(new Error('LICENSE: 未授权'), { code: 'LICENSE' }) }
    player.setMusicUrl({ id: 'pf7a', name: 'a', singer: 'x', source: 'kw' }, true)
    await flush(8)
    assert.strictEqual(count, 1, 'LICENSE 不应重试')
    assert([...timers.values()].some(t => t.ms === 5000), '失败后应注册可取消 5s 定时器')
    await player.pause()
    assert.strictEqual([...timers.values()].some(t => t.ms === 5000), false, 'pause 应清掉 5s 定时器')

    lx.gettingUrlId = ''
    resetCount()
    urlHandler = async() => { count++; throw Object.assign(new Error('NETWORK_ERROR: 断网'), { code: 'NETWORK_ERROR' }) }
    player.setMusicUrl({ id: 'pf7b', name: 'b', singer: 'x', source: 'kw' }, true)
    await flush(8)
    assert.strictEqual(count, 2, 'NETWORK_ERROR 应只重试一次')
    player.clearPlaybackTimers()

    lx.gettingUrlId = ''
    resetCount()
    urlHandler = async() => { count++; throw Object.assign(new Error('NETWORK_TIMEOUT: 超时'), { code: 'NETWORK_TIMEOUT' }) }
    player.setMusicUrl({ id: 'pf7c', name: 'c', singer: 'x', source: 'kw' }, true)
    await flush(8)
    assert.strictEqual(count, 1, 'NETWORK_TIMEOUT 不应重试')
    player.clearPlaybackTimers()
  })
}

// ---------- 5. playerEvent.ts 首曲看门狗与最终错误定时器 ----------
{
  const timers = new Map()
  let seq = 0
  const BackgroundTimer = {
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, ms }); return id },
    clearTimeout: id => { timers.delete(id) },
  }
  const listeners = {}
  const calls = { playNext: 0, setMusicUrl: [], stop: 0, status: [] }
  const state = { musicInfo: { id: 'pv1', name: '歌' }, playMusicInfo: { musicInfo: { id: 'pv1', name: '歌' } }, isPlay: false }
  global.app_event = { on: (name, fn) => { listeners[name] = fn }, playerLoadstart: null }
  global.lx = { isPlayedStop: false }
  global.i18n = { t: k => k }
  const initPlayerEvent = loadTs('src/core/init/player/playerEvent.ts', {
    '@/core/player/player': {
      clearPlaybackTimers: () => { for (const [id, t] of timers) if (t.ms === 5000 || t.ms === 100000) timers.delete(id) },
      playNext: () => { calls.playNext++ },
      setMusicUrl: (...args) => { calls.setMusicUrl.push(args) },
    },
    '@/core/player/playStatus': { setStatusText: text => calls.status.push(text) },
    '@/plugins/player': { getPosition: async() => 0, isEmpty: () => false, setStop: async() => { calls.stop++ } },
    '@/utils/tools': { isActive: () => true },
    '@/store/player/state': { __esModule: true, default: state },
    '@/core/player/progress': { setNowPlayTime: () => {} },
    '@/core/healthLog': { consumePendingPlayback: () => null, recordPlaybackStart: () => {} },
    '@/utils/logger': { logger: { info: () => {}, warn: () => {} } },
    'react-native-background-timer': { __esModule: true, default: BackgroundTimer },
  })
  initPlayerEvent.default ? initPlayerEvent.default() : initPlayerEvent()
  run('PF8 首曲 isPlay=false 也启动 25s 看门狗；切歌清掉看门狗', () => {
    timers.clear()
    listeners.playerLoadstart()
    const loadEntry = [...timers.entries()].find(([, t]) => t.ms === 25000)
    assert(loadEntry, 'loadstart 应注册 25s 看门狗')
    timers.delete(loadEntry[0])
    loadEntry[1].fn()
    assert.strictEqual(calls.setMusicUrl.length, 1)
    assert.strictEqual(calls.setMusicUrl[0][1], true)
    listeners.playerLoadstart()
    assert([...timers.values()].some(t => t.ms === 25000), '二次 loadstart 应重新注册看门狗')
    listeners.musicToggled()
    assert(![...timers.values()].some(t => t.ms === 25000), 'musicToggled 应清 25s 看门狗')
  })
  run('PF9 最终错误注册可取消的 5s 定时器，切歌立即清掉', async() => {
    timers.clear(); calls.setMusicUrl.length = 0
    listeners.playerError()
    await flush()
    assert.strictEqual(calls.setMusicUrl.length, 1, '第一次错误应刷新 URL')
    listeners.playerError(); await flush()
    assert.strictEqual(calls.setMusicUrl.length, 2, '第二次错误应刷新 URL')
    listeners.playerError(); await flush()
    const delay = [...timers.values()].find(t => t.ms === 5000)
    assert(delay, '最终错误应注册 5s 定时器')
    listeners.musicToggled()
    assert(![...timers.values()].some(t => t.ms === 5000), '切歌应清掉最终错误 5s 定时器')
  })
}

// ---------- 6. preloadNextMusic.ts 两段预取/失败退避/切歌代际 ----------
{
  let urlCalls = 0
  let checkUrlCalls = 0
  const calls = []
  let urlImpl = async() => { throw new Error('boom') }
  const nextMusic = { musicInfo: { id: 'n1', name: '下一首', singer: 'x', source: 'kw' }, listId: 'list1', isTempPlay: false }
  const appListeners = {}
  const stateListeners = {}
  const listListeners = {}
  const playerState = { playInfo: { playerListId: 'list1' } }
  global.app_event = { on: (n, f) => { appListeners[n] = f } }
  global.state_event = { on: (n, f) => { stateListeners[n] = f }, off: () => {} }
  global.list_event = { on: (n, f) => { listListeners[n] = f } }
  global.lx = {}
  const initPreload = loadTs('src/core/init/player/preloadNextMusic.ts', {
    '@/core/music': { getMusicUrl: async(args) => { urlCalls++; calls.push(args); return urlImpl(args) } },
    '@/core/player/player': { getNextPlayMusicInfo: async() => nextMusic, resetRandomNextMusicInfo: () => {} },
    '@/utils/request': { checkUrl: async() => { checkUrlCalls++ } },
    '@/plugins/player/utils': { isCached: async() => false },
    '@/utils/logger': { logger: { info: () => {}, warn: () => {} } },
    '@/store/player/state': { __esModule: true, default: playerState },
  })
  initPreload.default ? initPreload.default() : initPreload()
  run('PF10 两段预取：起播预热、末尾按需刷新、失败退避、切歌代际与 R177 队列/设置变更重置', async() => {
    // A. 末尾触发抛错后释放锁；切歌重置后下一轮仍可预加载
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 195 })
    await flush(8)
    assert.strictEqual(urlCalls, 1)
    appListeners.musicToggled()
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 195 })
    await flush(8)
    assert.strictEqual(urlCalls, 2, '第一次预加载抛错后锁必须释放，否则下一轮永远跳过')

    // B. 起播 1 秒即早预取（旧实现只在剩余 10 秒触发，这里能区分）；早预取未超龄时末尾不重复请求
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    urlImpl = async() => 'https://cdn.test/next.mp3'
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '起播 1 秒应启动早预取')
    assert.strictEqual(calls[0].recordPlay, false)
    assert.strictEqual(calls[0].isRefresh, false, '早预取不应强制刷新')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 4 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '已预取后早段不得重复请求')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 195 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '早预取未超龄时末尾不应重复请求')

    // B2. R171：playerPlaying 真正起播就触发预热（不等 1 秒进度）；已加载后进度 tick 不重复请求
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    urlImpl = async() => 'https://cdn.test/play.mp3'
    appListeners.playerPlaying()
    await flush(8)
    assert.strictEqual(urlCalls, 1, 'playerPlaying 应立即启动预取')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, 'playerPlaying 已预取后首秒进度不得重复')

    // B3. R171：交付元信息 expiresAt 临近（30 秒余量）时后台提前刷新；未验真 90 秒滚动刷新
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    urlImpl = async(args) => {
      args.onDeliveryMeta?.({ expiresAt: Date.now() + 20 * 1000, verified: true, cacheable: true })
      return 'https://cdn.test/soon.mp3'
    }
    appListeners.playerPlaying()
    await flush(8)
    assert.strictEqual(urlCalls, 1)
    const realNow3 = Date.now
    try {
      Date.now = () => realNow3() + 16 * 1000
      stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 5 })
      await flush(8)
    } finally {
      Date.now = realNow3
    }
    assert.strictEqual(urlCalls, 2, 'URL 距过期不足安全余量应主动刷新')
    assert.strictEqual(calls[1].isRefresh, true)
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    urlImpl = async(args) => {
      args.onDeliveryMeta?.({ expiresAt: 0, verified: false, cacheable: true })
      return 'https://cdn.test/unverified.mp3'
    }
    appListeners.playerPlaying()
    await flush(8)
    assert.strictEqual(urlCalls, 1)
    const realNow2 = Date.now
    try {
      Date.now = () => realNow2() + 91 * 1000
      stateListeners.playProgressChanged({ maxPlayTime: 300, nowPlayTime: 100 })
      await flush(8)
    } finally {
      Date.now = realNow2
    }
    assert.strictEqual(urlCalls, 2, '未验真预取超过 90 秒应滚动刷新，避免切歌时已过期')
    assert.strictEqual(calls[1].isRefresh, true)

    // C. 末尾 10 秒：早预取超过 100 秒则强制刷新一次（覆盖未验真 2 分钟短 TTL）
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(8)
    assert.strictEqual(urlCalls, 1)
    const realNow = Date.now
    try {
      Date.now = () => realNow() + 120 * 1000
      stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 195 })
      await flush(8)
    } finally {
      Date.now = realNow
    }
    assert.strictEqual(urlCalls, 2, '末尾超龄应刷新一次')
    assert.strictEqual(calls[1].isRefresh, true, '末尾保底刷新必须绕过旧缓存')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 196 })
    await flush(8)
    assert.strictEqual(urlCalls, 2, '末尾刷新每首最多一次，不得每个进度 tick 重复')

    // D. 早预取失败退避：3 秒间隔重试，最多 2 次重试（共 3 次），末尾仍允许补取一次
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0
    urlImpl = async() => { throw new Error('boom') }
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(8)
    assert.strictEqual(urlCalls, 1)
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 2 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '3 秒内不重复重试')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 4 })
    await flush(8)
    assert.strictEqual(urlCalls, 2)
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 7 })
    await flush(8)
    assert.strictEqual(urlCalls, 3)
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 10 })
    await flush(8)
    assert.strictEqual(urlCalls, 3, '早段重试上限后停止请求')
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 195 })
    await flush(8)
    assert.strictEqual(urlCalls, 4, '早段失败耗尽后末尾保底仍应补取一次')

    // E. 切歌后旧请求迟到：旧结果不得继续做 URL 检查/写状态
    appListeners.musicToggled()
    urlCalls = 0; calls.length = 0; checkUrlCalls = 0
    let resolveOld
    urlImpl = () => new Promise(resolve => { resolveOld = resolve })
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(4)
    assert.strictEqual(urlCalls, 1)
    appListeners.musicToggled()
    urlImpl = async() => 'https://cdn.test/new.mp3'
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(8)
    assert.strictEqual(urlCalls, 2)
    assert.strictEqual(checkUrlCalls, 1)
    resolveOld('https://cdn.test/old.mp3')
    await flush(8)
    assert.strictEqual(checkUrlCalls, 1, '切歌后旧预取结果必须被代际丢弃')

    // F. R177：只重置当前播放列表的变更；其他列表修改不打断当前下一首预取
    appListeners.musicToggled()
    playerState.playInfo.playerListId = 'list1'
    // eslint-disable-next-line require-atomic-updates
    urlCalls = 0; calls.length = 0; checkUrlCalls = 0
    let resolveOtherQueue
    urlImpl = () => new Promise(resolve => { resolveOtherQueue = resolve })
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(4)
    assert.strictEqual(urlCalls, 1)
    await listListeners.list_music_overwrite('other_list', [])
    await flush(4)
    resolveOtherQueue('https://cdn.test/other.mp3')
    await flush(8)
    assert.strictEqual(checkUrlCalls, 1, '修改其他列表不应重置当前播放列表的下一首预取')

    // G. 当前列表被完整结果覆盖（TEMP setTempList）：重置并丢弃迟到旧结果，下一 tick 按新队列重建
    appListeners.musicToggled()
    // eslint-disable-next-line require-atomic-updates
    urlCalls = 0; calls.length = 0; checkUrlCalls = 0
    let resolveOldQueue
    urlImpl = () => new Promise(resolve => { resolveOldQueue = resolve })
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 1 })
    await flush(4)
    assert.strictEqual(urlCalls, 1)
    nextMusic.musicInfo = { ...nextMusic.musicInfo, id: 'n2' }
    await listListeners.list_music_overwrite('list1', [])
    urlImpl = async() => 'https://cdn.test/newqueue.mp3'
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 2 })
    await flush(8)
    assert.strictEqual(urlCalls, 2, '当前列表覆盖后应以新队列重新预取下一首')
    resolveOldQueue('https://cdn.test/oldqueue.mp3')
    await flush(8)
    assert.strictEqual(checkUrlCalls, 1, '队列变更前发出的旧预取结果必须被代际丢弃')

    // H. 当前列表改序 / 音质设置变化同样重置；切回目标后仍可重新预热
    // eslint-disable-next-line require-atomic-updates
    urlCalls = 0; calls.length = 0; urlImpl = async() => 'https://cdn.test/reorder.mp3'
    await listListeners.list_music_update_position('list1', 0, ['n2'])
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 2.5 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '当前列表改序后应重置并重新预热下一首')
    urlCalls = 0; calls.length = 0; urlImpl = async() => 'https://cdn.test/quality.mp3'
    stateListeners.configUpdated(['player.playQuality'], {})
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 3 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '切换音质设置后应重置下一首预取（按新档位重取）')

    // I. 稍后播放队首变化会改变实际下一首来源，需要重置；队首没变的事件不打断已完成的预取
    urlCalls = 0; calls.length = 0; urlImpl = async() => 'https://cdn.test/temp-first.mp3'
    stateListeners.playTempPlayListChanged([{ musicInfo: { id: 'temp1' }, listId: null, isTempPlay: true }])
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 4 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '稍后播放队首变化后应重置并预取新的下一首')
    stateListeners.playTempPlayListChanged([{ musicInfo: { id: 'temp1' }, listId: null, isTempPlay: true }])
    stateListeners.playProgressChanged({ maxPlayTime: 200, nowPlayTime: 5 })
    await flush(8)
    assert.strictEqual(urlCalls, 1, '稍后播放队首未变时不应打断已完成的预取')
  })
}

;(async() => {
  let failed = 0
  console.log('===== 播放全流程修复回归 =====')
  for (const c of checks) {
    const prev = { lx: global.lx, app_event: global.app_event, state_event: global.state_event, list_event: global.list_event, i18n: global.i18n }
    Object.assign(global, c.globals)
    try {
      await c.fn()
      console.log(`  ✓ ${c.name}`)
    } catch (e) {
      failed++
      console.log(`  ✗ ${c.name}`)
      console.log('    ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n    ') : e))
    } finally {
      Object.assign(global, prev)
    }
  }
  console.log(`===== ${checks.length - failed} 通过 / ${failed} 失败 =====`)
  if (failed) process.exit(1)
})()
