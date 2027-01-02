/**
 * 真机健康摘要（v8.17 阶段 3，纯函数）
 *
 * 只做「事件 → 摘要」：不含网络、不含存储、不碰 RN，便于契约脚本直接跑。
 * 摘要要能回答的问题是 CI 探测答不了的：**用户手机上到底能不能出链/能不能放**。
 *
 * 隐私边界：只统计次数与错误码，不带歌名、不带 URL、不带账号；
 * device.id 是安装时随机生成的 16 位 hex，不是任何硬件/账号标识。
 */
export const DIGEST_SCHEMA = 'lx-health-digest/1'
export const DIGEST_WINDOW_HOURS = 24
export const DIGEST_RECENT_EVENTS_MAX = 200

export interface DigestEvent {
  ts: number
  event: string
  sourceId?: string
  platform?: string
  ok?: boolean
  code?: string
  latencyMs?: number
  context?: string
  fragment?: boolean
  // 采集端早已写入（healthLog 的 quality），这里补声明才能进摘要：
  // 没有它，云端只能看到「某源失败」，看不到「哪个档失败」。
  quality?: string
}

export interface DigestMeta {
  deviceId: string
  model?: string
  android?: string
  appVersion: string
  build?: number
  /** 当前生效的音源版本（取自 local 存储 active_source_version） */
  sourceVersion?: string
  now?: number
}

export interface DigestSourceCount {
  total: number
  ok: number
}

/** 按「档位 × 源」的二维计数容器 */
export interface DigestBucket {
  total: number
  ok: number
  by_source: Record<string, DigestSourceCount>
  by_quality: Record<string, DigestSourceCount>
}

export interface HealthDigest {
  schema: string
  device: { id: string, model?: string, android?: string }
  app: { version: string, build?: number }
  source: { version?: string }
  generated_at: string
  window_hours: number
  probe: DigestBucket
  play: DigestBucket
  /** R183-A4：播放器真实起播计数（playback_start），与取链/播放请求分开看 */
  playback: DigestBucket
  /** 片段/试听交付：不计入 play 成功率，避免 12 秒试听把真机成功率抬高 */
  preview: DigestBucket
  chain: {
    total: number
    ok: number
    failures: Array<{ source: string, code: string, at: string }>
    /** 按采集上下文拆分（user/refresh/preload/unknown），避免预加载 attempts 混进正式播放口径 */
    by_context: Record<string, DigestSourceCount>
  }
  recent_events: Array<{ at: string, kind: string, source?: string, code?: string, q?: string, ms?: number }>
}

const clip = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)

const count = (target: DigestBucket, src: string, quality: string | undefined, ok: boolean) => {
  const key = clip(src, 40) ?? 'unknown'
  const row = target.by_source[key] || (target.by_source[key] = { total: 0, ok: 0 })
  row.total++
  if (ok) row.ok++

  // 档位维度独立于源维度：同一个源在 128k 通、flac 挂，是两个事实。
  // 历史包没带 quality 的事件归到 unknown，让云端能看出「无音质信息」占比，而不是凭空补齐。
  const qKey = clip(quality, 12) ?? 'unknown'
  const qRow = target.by_quality[qKey] || (target.by_quality[qKey] = { total: 0, ok: 0 })
  qRow.total++
  if (ok) qRow.ok++
}

export const buildDigest = (events: DigestEvent[], meta: DigestMeta): HealthDigest => {
  const now = meta.now ?? Date.now()
  const from = now - DIGEST_WINDOW_HOURS * 3600 * 1000
  const inWindow = (Array.isArray(events) ? events : []).filter(e => e && typeof e.ts === 'number' && e.ts >= from && e.ts <= now + 60 * 1000)

  const probe: DigestBucket = { total: 0, ok: 0, by_source: {}, by_quality: {} }
  const play: DigestBucket = { total: 0, ok: 0, by_source: {}, by_quality: {} }
  const playback: DigestBucket = { total: 0, ok: 0, by_source: {}, by_quality: {} }
  const preview: DigestBucket = { total: 0, ok: 0, by_source: {}, by_quality: {} }
  const chain: HealthDigest['chain'] = { total: 0, ok: 0, failures: [], by_context: {} }

  for (const e of inWindow) {
    const src = e.sourceId ?? e.platform ?? 'unknown'
    if (e.event === 'probe_result') {
      probe.total++
      if (e.ok) probe.ok++
      count(probe, src, e.quality, !!e.ok)
    } else if (e.event === 'play_result') {
      // probe 上下文不是用户播放，必须排除，否则真机播放率被探测样本污染
      if (e.context === 'probe') continue
      // 片段/试听交付不是完整播放：单独进 preview 桶，不抬高 play 成功率。
      if (e.fragment === true) {
        preview.total++
        if (e.ok) preview.ok++
        count(preview, src, e.quality, !!e.ok)
        continue
      }
      play.total++
      if (e.ok) play.ok++
      count(play, src, e.quality, !!e.ok)
    } else if (e.event === 'playback_start') {
      playback.total++
      if (e.ok) playback.ok++
      count(playback, src, e.quality, !!e.ok)
    } else if (e.event === 'chain_result') {
      chain.total++
      if (e.ok) chain.ok++
      const ctxKey = clip(e.context, 20) ?? 'unknown'
      const ctxRow = chain.by_context[ctxKey] || (chain.by_context[ctxKey] = { total: 0, ok: 0 })
      ctxRow.total++
      if (e.ok) ctxRow.ok++
      if (!e.ok && chain.failures.length < 200) {
        chain.failures.push({
          source: clip(e.sourceId ?? e.platform, 40) ?? 'unknown',
          code: clip(e.code, 40) ?? 'UNKNOWN',
          at: new Date(e.ts).toISOString().slice(0, 40),
        })
      }
    }
  }

  // 2026-11-19（实测线索）：上报产物里同一 (at, kind, source, code, ms) 的失败事件出现过重复
  // （digests/2026-11-16.jsonl 的 recent_events 18 条去重后仅 11 条，7 组同毫秒 ×2）。
  // 音源侧探测路径已确认不会双记，重复更可能来自触发侧重复调用或归一环节；
  // 这里在产出侧去重，保证上报样本不重复（不改事件采集本身）。
  const sortedFailEvents = inWindow
    .filter(e => e && e.ok === false && e.event !== 'cache_hit')
    .sort((a, b) => b.ts - a.ts)
  const seenFailureKeys = new Set<string>()
  const failures: Array<{
    at: string
    kind: string
    source?: string
    code?: string
    q?: string
    ms?: number
  }> = []
  for (const e of sortedFailEvents) {
    // 去重键补上 quality：同一毫秒同一源在 128k 与 flac 各失败一次，是两条不同事实。
    const key = `${e.ts}|${e.event}|${e.sourceId ?? e.platform ?? ''}|${e.quality ?? ''}|${e.code ?? ''}|${Math.round(e.latencyMs ?? 0)}`
    if (seenFailureKeys.has(key)) continue
    seenFailureKeys.add(key)
    failures.push({
      at: new Date(e.ts).toISOString().slice(0, 40),
      kind: clip(e.event, 40) ?? 'unknown',
      source: clip(e.sourceId ?? e.platform, 40),
      code: clip(e.code, 40),
      q: clip(e.quality, 12),
      ms: typeof e.latencyMs === 'number' ? Math.max(0, Math.min(999999, Math.round(e.latencyMs))) : undefined,
    })
    if (failures.length >= DIGEST_RECENT_EVENTS_MAX) break
  }

  return {
    schema: DIGEST_SCHEMA,
    device: { id: meta.deviceId, model: clip(meta.model, 80), android: clip(meta.android, 40) },
    app: { version: clip(meta.appVersion, 32) ?? 'unknown', build: meta.build },
    source: { version: clip(meta.sourceVersion, 32) },
    generated_at: new Date(now).toISOString(),
    window_hours: DIGEST_WINDOW_HOURS,
    probe,
    play,
    playback,
    preview,
    chain,
    recent_events: failures,
  }
}

/** 距上次成功上报是否已满 20h（不做后台定时器：启动/回前台时判断即可） */
export const shouldUploadDigest = (lastUploadAt: number | null, now = Date.now()): boolean =>
  lastUploadAt == null ? true : now - lastUploadAt >= 20 * 3600 * 1000

/** 队列最多留 7 天，超期直接丢（避免一次积压几十条把 Issue 刷爆） */
export const pruneDigestQueue = <T extends { at: number }>(queue: T[], now = Date.now()): T[] =>
  (Array.isArray(queue) ? queue : []).filter(q => q && typeof q.at === 'number' && now - q.at <= 7 * 864e5).slice(-7)

export const digestIssueTitle = (digest: HealthDigest): string =>
  `[digest] ${digest.device.id} ${digest.generated_at.slice(0, 10)}`

export const digestIssueBody = (digest: HealthDigest): string =>
  '```json\n' + JSON.stringify(digest) + '\n```\n'
