#!/usr/bin/env node
/**
 * K1 断点续传运行时契约（真实加载 downloadManager.ts，mock RNFS 文件系统/下载器）
 * 覆盖：首次下载、暂停保留 .part + Range 续传拼接、服务端忽略 Range 回 200 时整文件替换、重启恢复保留 .part、删除清理。
 */
'use strict'
const fs = require('fs')
const path = require('path')
const assert = require('assert')
const ROOT = path.resolve(__dirname, '..')
const ts = require(path.resolve(ROOT, 'node_modules', 'typescript'))

const loadTs = (rel, stubs) => {
  const file = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  const source = fs.readFileSync(file, 'utf-8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    fileName: file,
  }).outputText
  const mod = { exports: {} }
  const localRequire = (id) => {
    if (id in stubs) return stubs[id]
    if (id.startsWith('.')) {
      let target = path.resolve(path.dirname(file), id)
      if (!target.endsWith('.ts')) target += '.ts'
      return loadTs(target, stubs)
    }
    return require(id)
  }
  // eslint-disable-next-line no-new-func
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', output)
  fn(mod.exports, localRequire, mod, file, path.dirname(file))
  return mod.exports
}

let checks = 0
let failures = 0
const run = async(name, fn) => {
  try { await fn(); checks++; console.log(`  ✓ ${name}`) } catch (e) {
    failures++; console.error(`  ✗ ${name}`)
    console.error(`    ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n    ') : e}`)
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async(fn, timeout = 1000) => {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (fn()) return
    await sleep(5)
  }
  throw new Error('waitFor timeout')
}
const FULL = Buffer.from('A'.repeat(60) + 'B'.repeat(40))
const TOTAL = FULL.length
const FINAL = '/dl/song [flac].flac'
const PART = FINAL + '.part'

const setup = () => {
  const files = new Map()
  const state = { list: [] }
  const store = { data: null, saved: 0 }
  const downloads = []
  const settings = {
    'download.dir': '/dl',
    'download.maxTask': 1,
    'download.autoStartOnLaunch': true,
    'download.autoRetry': false,
    'download.onlyWifi': false,
    'download.notifyComplete': false,
    'download.fileName': '{title}',
    'player.playQuality': 'flac',
  }
  const behavior = { pauseAt: 0, ignoreRange: false, statusOverride: 0 }
  let jobSeq = 0
  const stopResolvers = new Map()
  const readFile = (p) => {
    if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e }
    return files.get(p)
  }
  const RNFS = {
    DownloadDirectoryPath: '/storage/Download',
    TemporaryDirectoryPath: '/tmp',
    mkdir: async() => {},
    writeFile: async(p, data, enc) => {
      if (p.endsWith('.lxwrite')) { files.set(p, Buffer.from('w')); return }
      files.set(p, Buffer.from(data ?? '', enc === 'base64' ? 'base64' : 'utf8'))
    },
    readFile: async(p, enc) => {
      const b = readFile(p)
      return enc === 'base64' ? b.toString('base64') : b.toString('utf8')
    },
    appendFile: async(p, data, enc) => {
      const add = Buffer.from(data, enc === 'base64' ? 'base64' : 'utf8')
      files.set(p, files.has(p) ? Buffer.concat([files.get(p), add]) : add)
    },
    read: async(p, length, position, enc) => {
      const b = readFile(p).slice(position, position + length)
      return enc === 'base64' ? b.toString('base64') : b.toString('utf8')
    },
    stat: async(p) => ({ size: readFile(p).length }),
    exists: async(p) => files.has(p),
    unlink: async(p) => { files.delete(p) },
    readDir: async() => [],
    getFSInfo: async() => ({ freeSpace: 1024 * 1024 * 1024 }),
    stopDownload: (jobId) => {
      const r = stopResolvers.get(jobId)
      if (r) { stopResolvers.delete(jobId); r({ statusCode: 0, bytesWritten: 0 }) }
    },
    downloadFile: (opts) => {
      const jobId = ++jobSeq
      const entry = { jobId, toFile: opts.toFile, headers: opts.headers, fromUrl: opts.fromUrl }
      downloads.push(entry)
      let resolveJob
      const promise = new Promise((resolve) => { resolveJob = resolve })
      const rangeMatch = String(opts.headers?.Range || '').match(/^bytes=(\d+)-$/)
      const offset = rangeMatch ? Number(rangeMatch[1]) : 0
      if (behavior.statusOverride) {
        opts.begin?.({ statusCode: behavior.statusOverride, contentLength: 0, headers: {} })
        setTimeout(() => resolveJob({ statusCode: behavior.statusOverride, bytesWritten: 0 }), 0)
        return { jobId, promise }
      }
      if (behavior.pauseAt > 0) {
        const partial = FULL.slice(0, behavior.pauseAt)
        files.set(opts.toFile, partial)
        opts.begin?.({ statusCode: 200, contentLength: TOTAL, headers: {} })
        opts.progress?.({ bytesWritten: partial.length, contentLength: TOTAL })
        stopResolvers.set(jobId, resolveJob)
        return { jobId, promise }
      }
      const use206 = offset > 0 && !behavior.ignoreRange
      const statusCode = use206 ? 206 : 200
      const body = use206 ? FULL.slice(offset) : FULL
      const headers = use206 ? { 'content-range': `bytes ${offset}-${TOTAL - 1}/${TOTAL}` } : {}
      files.set(opts.toFile, Buffer.from(body))
      opts.begin?.({ statusCode, contentLength: body.length, headers })
      opts.progress?.({ bytesWritten: body.length, contentLength: body.length })
      setTimeout(() => {
        if (behavior.pauseAt > 0) return
        resolveJob({ statusCode, bytesWritten: body.length })
      }, 0)
      return { jobId, promise }
    },
  }
  const downloadActions = {
    setList: (list) => { state.list = list },
    updateItem: (item) => {
      const i = state.list.findIndex(t => t.id === item.id)
      if (i >= 0) state.list[i] = item
      else state.list.push(item)
    },
    addItem: (item) => { state.list.push(item) },
    removeItem: (id) => { state.list = state.list.filter(t => t.id !== id) },
  }
  global.i18n = { t: (key) => key }
  global.state_event = { on: () => {} }
  const manager = loadTs('src/core/downloadManager.ts', {
    'react-native': {
      Platform: { OS: 'android', Version: 33 },
      Linking: { openURL: async() => {}, openSettings: () => {} },
      Share: { share: async() => ({}) },
      Alert: { alert: (_t, _m, buttons) => { const b = buttons && buttons[1]; if (b && b.onPress) b.onPress() } },
      Vibration: { vibrate: () => {} },
    },
    'react-native-fs': { __esModule: true, default: RNFS },
    '@/config/constant': { LIST_IDS: { DOWNLOAD: 'download' }, storageDataPrefix: { downloadList: 'downloadList' } },
    '@/plugins/storage': {
      getData: async() => store.data,
      saveData: async(_k, v) => { store.data = v; store.saved++ },
    },
    '@/store/download/action': { __esModule: true, default: downloadActions },
    '@/store/download/state': { __esModule: true, default: state },
    '@/store/setting/state': { __esModule: true, default: { setting: settings } },
    '@/core/license': { isUnlocked: async() => true },
    '@/core/music/online': { getMusicUrl: async() => 'https://cdn.example/song' },
    '@/core/music/utils': {
      getDownloadQuality: () => 'flac',
      getAvailableQualitys: () => ['flac'],
      FULL_QUALITYS_LIST: ['flac'],
    },
    '@/utils/tools': {
      toast: () => {},
      requestStoragePermission: async() => true,
      checkStoragePermissions: async() => true,
    },
    '@/utils/fs': {
      existsFile: async(p) => files.has(p),
      moveFile: async(from, to) => { files.set(to, readFile(from)); files.delete(from) },
      unlink: async(p) => { files.delete(p) },
    },
    '@/utils/fileNameTemplate': { formatFileNameTemplate: () => 'song' },
    '@/core/player/player': { playList: async() => {} },
    '@/utils/nativeModules/utils': {
      shareFile: async() => {},
      getWIFIIPV4Address: async() => '192.168.0.2',
      openFileInFileManager: async() => {},
      writeAudioTag: async() => {},
      isExternalStorageManager: async() => true,
      getFreeSpace: async() => 1024 * 1024 * 1024,
    },
  })
  return { manager, files, state, store, downloads, behavior, settings }
}

const music = { id: 'm1', name: 'Song', singer: 'A', source: 'kw', meta: {} }

;(async() => {
  console.log('\n[K1 download resume runtime]')
  await run('R1 首次下载写入 .part 后原子移动正式文件', async() => {
    const h = setup()
    await h.manager.startDownload(music, 'flac')
    await waitFor(() => h.state.list[0]?.isComplate)
    assert.strictEqual(h.state.list[0].status, 'completed')
    assert.strictEqual(h.downloads[0].headers, undefined)
    assert.strictEqual(h.files.has(PART), false)
    assert.deepStrictEqual(h.files.get(FINAL), FULL)
    assert.strictEqual(h.state.list[0].downloaded, TOTAL)
  })

  await run('R2 暂停保留 .part，继续时发 Range 并拼接为完整文件', async() => {
    const h = setup()
    h.behavior.pauseAt = 40
    await h.manager.startDownload(music, 'flac')
    await waitFor(() => h.state.list[0]?.downloaded === 40)
    await h.manager.pauseDownload('m1')
    await waitFor(() => h.state.list[0]?.status === 'pause')
    assert.strictEqual(h.files.get(PART).length, 40, '暂停后应保留 40 字节 .part')
    assert.strictEqual(h.state.list[0].metadata.partPath, PART)
    h.behavior.pauseAt = 0
    await h.manager.resumeDownload('m1')
    await waitFor(() => h.state.list[0]?.isComplate)
    const rangeReq = h.downloads.find(d => d.headers && d.headers.Range)
    assert.ok(rangeReq, '续传必须带 Range 请求头')
    assert.strictEqual(rangeReq.headers.Range, 'bytes=40-')
    assert.deepStrictEqual(h.files.get(FINAL), FULL, '拼接结果必须与整文件逐字节一致')
    assert.strictEqual(h.files.has(PART), false)
    assert.strictEqual(h.state.list[0].downloaded, TOTAL)
  })

  await run('R3 服务端忽略 Range 回 200 时丢弃旧前缀，不重复拼接', async() => {
    const h = setup()
    h.behavior.pauseAt = 40
    await h.manager.startDownload(music, 'flac')
    await waitFor(() => h.state.list[0]?.downloaded === 40)
    await h.manager.pauseDownload('m1')
    await waitFor(() => h.state.list[0]?.status === 'pause')
    h.behavior.pauseAt = 0
    h.behavior.ignoreRange = true
    await h.manager.resumeDownload('m1')
    await waitFor(() => h.state.list[0]?.isComplate)
    assert.deepStrictEqual(h.files.get(FINAL), FULL, '200 整文件必须覆盖而不是追加')
    assert.strictEqual(h.state.list[0].downloaded, TOTAL)
  })

  await run('R4 重启恢复保留 .part 与已下载进度，可继续续传', async() => {
    const h = setup()
    h.files.set(PART, FULL.slice(0, 40))
    h.store.data = [{
      id: 'm1',
      isComplate: false,
      status: 'run',
      statusKey: 'dl_status_running',
      progress: 0,
      downloaded: 0,
      total: TOTAL,
      speed: '',
      metadata: {
        musicInfo: music,
        quality: 'flac',
        filePath: FINAL,
        partPath: PART,
      },
    }]
    h.settings['download.autoStartOnLaunch'] = false
    await h.manager.initDownloadList()
    const restored = h.state.list[0]
    assert.strictEqual(restored.status, 'pause')
    assert.strictEqual(restored.downloaded, 40)
    assert.ok(Math.abs(restored.progress - 0.4) < 1e-9)
    assert.strictEqual(h.files.has(PART), true, '恢复时不得删除 .part')
    h.settings['download.autoStartOnLaunch'] = true
    await h.manager.resumeDownload('m1')
    await waitFor(() => h.state.list[0]?.isComplate)
    assert.deepStrictEqual(h.files.get(FINAL), FULL)
    assert.strictEqual(h.downloads.some(d => d.headers?.Range === 'bytes=40-'), true)
  })

  await run('R5 删除暂停任务同时清理 .part', async() => {
    const h = setup()
    h.behavior.pauseAt = 40
    await h.manager.startDownload(music, 'flac')
    await waitFor(() => h.state.list[0]?.downloaded === 40)
    await h.manager.pauseDownload('m1')
    await waitFor(() => h.state.list[0]?.status === 'pause')
    await h.manager.removeDownload('m1')
    await waitFor(() => h.state.list.length === 0)
    assert.strictEqual(h.files.has(PART), false)
  })

  console.log(`\n===== K1 断点续传：${checks} 通过 / ${failures} 失败 =====`)
  process.exit(failures ? 1 : 0)
})()
