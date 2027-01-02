/**
 * 音源健康本地诊断（2.4 方案）。
 *
 * 纯函数，零网络、零文件、零 RN 依赖：
 * - 事件聚合：1h / 24h / 7d 成功率、P95、Top 错误码
 * - 异常规则：本地 0% 但快照健康、成功率跌 20pp、P95 翻倍、新错误码、近期失败码
 * - 人话报告 + 证据包（报告 / 事件 / 快照 / 趋势 / 日志尾部）
 *
 * 事件字段白名单与音源侧 healthEvents 保持一致，不处理歌名、URL、账号、设备信息。
 */

export interface HealthEventLike {
  ts: number
  traceId?: string
  eventId?: string
  event: string
  sourceId?: string
  platform?: string
  quality?: string
  ok?: boolean
  code?: string
  latencyMs?: number
  reason?: string
  sampleWeight?: number
  // 片段交付标记（播放成功但只有试听片段）；缺省即完整交付。
  fragment?: boolean
  // R183-A5：源侧软拒绝/裁决证据（只含枚举与码，不含歌名/URL）。
  softMismatch?: boolean
  mismatchKind?: string
  admission?: string
  sourceEvents?: unknown[]
  context?: 'user' | 'preload' | 'refresh' | 'download' | 'probe' | 'legacy'
}

export interface HealthSourceEventAggregate {
  total: number
  counts: Record<string, number>
  skips: Array<{ reason: string, count: number }>
  softMismatches: Array<{ code: string, mismatchKind: string, count: number }>
  admissions: Array<{ verdict: string, count: number, ok: number, failed: number }>
}

export interface HealthWindowStats {
  total: number
  ok: number
  failed: number
  successRate: number | null
  p95: number | null
  covered: boolean
}

export interface HealthWindows {
  h1: HealthWindowStats
  h24: HealthWindowStats
  d7: HealthWindowStats
}

export interface HealthKindAggregate {
  windows: HealthWindows
  topCodes: Array<{ code: string, count: number }>
  breakdown: HealthBreakdownRow[]
}

export interface HealthAggregate {
  // F53：windows/topCodes/breakdown 固定为“取链”块，历史字段不删，避免旧 UI/导出失效。
  windows: HealthWindows
  topCodes: Array<{ code: string, count: number }>
  breakdown: HealthBreakdownRow[]
  // 播放/探测/预加载/实际起播各自独立窗口，三块成功率不得混算。
  kinds: { chain: HealthKindAggregate, play: HealthKindAggregate, probe: HealthKindAggregate, preload: HealthKindAggregate, playback: HealthKindAggregate }
  // 片段交付（源只给试听版）：播放算成功，但不是“完整播放成功”，单列计数且不进播放成功率分母。
  fragments: { h1: number, h24: number, d7: number }
}

export interface HealthBreakdownRow {
  sourceKey: string
  platform: string
  quality: string
  total: number
  failed: number
  successRate: number | null
}

export interface HealthCoverage {
  eventCount: number
  oldestTs: number | null
  newestTs: number | null
  coveredMs: number
  truncated: boolean
  unweightedSuccesses: number
  legacyChain: number
  // 旧无 context 的 chain_result 中，能与同 traceId 的 play_result 配对的条数。
  legacyMigrated?: number
}

export interface HealthFindingSample {
  traceId?: string
  ts: number
  source: string
  code?: string
  latencyMs?: number
}

export interface HealthFindingI18n {
  titleKey: string
  titleParams?: Record<string, string | number>
  detailKey: string
  detailParams?: Record<string, string | number>
  evidenceKey: string
  evidenceParams?: Record<string, string | number>
  suggestionKey: string
}

export interface HealthFinding {
  id: string
  level: 'warn' | 'info'
  title: string
  detail: string
  evidence: string
  suggestion: string
  traceIds: string[]
  samples?: HealthFindingSample[]
  // 原始字段保留中文语义（测试/日志兼容）；展示层用这组 key 做三语格式化。
  i18n?: HealthFindingI18n
}

export interface HealthTrendPoint {
  timestamp: number
  sources: Record<string, { score?: number | null, successRate?: number | null }>
}

export type HealthSnapshotLike = Record<string, {
  name?: string
  successRate?: number | null
  healthScore?: number
  [key: string]: unknown
}>

export interface HealthCacheHits {
  h1: number
  h24: number
  d7: number
}

export interface HealthReport {
  schema: 1
  generatedAt: number
  summary: string
  windows: HealthWindows
  // F53：播放/探测窗口分开；windows 只代表取链，不把播放成功混进取链成功率。
  playWindows: HealthWindows
  // 试听片段交付次数（不计入 playWindows 的成功率分母）。
  fragments: { h1: number, h24: number, d7: number }
  playbackWindows: HealthWindows
  probeWindows: HealthWindows
  preloadWindows: HealthWindows
  coverage: HealthCoverage
  cacheHits: HealthCacheHits
  breakdown: HealthBreakdownRow[]
  playBreakdown: HealthBreakdownRow[]
  playbackBreakdown: HealthBreakdownRow[]
  probeBreakdown: HealthBreakdownRow[]
  preloadBreakdown: HealthBreakdownRow[]
  findings: HealthFinding[]
  recommendations: string[]
  traceIds: string[]
  // R183-A5：source_events 嵌套事件（source_skip/软拒绝/admission）聚合；不进取链成功率分母，防重复记账。
  sourceEvents: HealthSourceEventAggregate
}

// F08/F58：证据包上限。只保留最近事件，日志尾部截断，快照递归脱敏。
export const EVIDENCE_MAX_EVENTS = 1000
export const EVIDENCE_MAX_LOG_BYTES = 64 * 1024
export const EVIDENCE_MAX_BYTES = 2 * 1024 * 1024
export const EVIDENCE_MAX_TREND = 200

export interface HealthEvidenceManifest {
  format: 'lx-health-evidence'
  version: 2
  generatedAt: number
  appVersion?: string
  sourceVersion?: string
  redacted: true
  localOnly: true
  counts: { events: number, attempts: number, findings: number, trend: number, logTailBytes: number }
  limits: { events: number, logTailBytes: number, totalBytes: number }
  truncated: { events: boolean, logTail: boolean, trend: boolean, total: boolean }
  estimatedBytes: number
}

export interface HealthEvidencePackage {
  schema: 2
  generatedAt: number
  manifest: HealthEvidenceManifest
  report: HealthReport
  events: HealthEventLike[]
  attempts: Array<{ traceId?: string, sourceId?: string, event?: string, ok?: boolean, code?: string, latencyMs?: number, softMismatch?: boolean, mismatchKind?: string, admission?: string }>
  appVersion?: string
  sourceVersion?: string
  snapshot: HealthSnapshotLike
  trend: unknown[]
  logTail: string
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

const isChainOutcome = (e: HealthEventLike) => (e.event === 'chain_result' || e.event === 'source_result') && typeof e.ok === 'boolean'
const isPlayOutcome = (e: HealthEventLike) => e.event === 'play_result' && typeof e.ok === 'boolean'
const isProbeOutcome = (e: HealthEventLike) => e.event === 'probe_result' && typeof e.ok === 'boolean'
const isPlaybackStart = (e: HealthEventLike) => e.event === 'playback_start' && e.ok === true
const isPreloadChain = (e: HealthEventLike) => e.event === 'chain_result' && e.context === 'preload'
const isLegacyChain = (e: HealthEventLike) => e.event === 'chain_result' && (e.context === 'legacy' || e.context == null)
// 旧日志没有 context：source_result 是源侧账本，仍算用户取链；chain_result 无法区分
// preload/user，归 legacy，只展示计数、不参与异常，等 7 天自然过期。
const isUserChainOutcome = (e: HealthEventLike) => {
  if (e.event === 'source_result') return typeof e.ok === 'boolean'
  if (e.event !== 'chain_result') return false
  return e.context === 'user' || e.context === 'refresh'
}
const isOutcome = (e: HealthEventLike) => isChainOutcome(e) || isPlayOutcome(e)

/**
 * 旧无 context 的 chain_result 不再一律丢掉：如果同一 traceId 还有 play_result，
 * 说明这条链一定来自用户播放，可以安全回填为 user。没有配对的链无法区分
 * 用户取链与预加载，仍归 legacy 只计数，避免把预加载失败算成用户异常。
 */
const normalizeLegacyChainContexts = (events: HealthEventLike[]): { events: HealthEventLike[], migrated: number } => {
  const playedTraceIds = new Set<string>()
  for (const e of events) {
    if (isPlayOutcome(e) && e.traceId != null && String(e.traceId) !== '') playedTraceIds.add(String(e.traceId))
  }
  let migrated = 0
  const normalized = events.map(e => {
    if (e.event !== 'chain_result' || e.context != null) return e
    const traceId = e.traceId != null ? String(e.traceId) : ''
    if (!traceId || !playedTraceIds.has(traceId)) return e
    migrated++
    return { ...e, context: 'user' as const }
  })
  return { events: normalized, migrated }
}

const inWindow = (e: HealthEventLike, now: number, ms: number) => e.ts <= now && e.ts > now - ms

const p95 = (values: number[]): number | null => {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const idx = Math.max(Math.ceil(sorted.length * 0.95) - 1, 0)
  return Math.round(sorted[idx])
}

// 成功按 1/1 全量落盘（历史 1/5 样本仍带 sampleWeight=5）；无权重历史事件按 1 处理。
const weightOf = (e: HealthEventLike): number => {
  const w = Number(e.sampleWeight)
  return Number.isFinite(w) && w > 0 ? w : 1
}

const statsOf = (list: HealthEventLike[], covered: boolean): HealthWindowStats => {
  const total = Math.round(list.reduce((sum, e) => sum + weightOf(e), 0))
  const ok = Math.round(list.filter(e => e.ok === true).reduce((sum, e) => sum + weightOf(e), 0))
  const failed = total - ok
  const latencies = list.map(e => Number(e.latencyMs)).filter(n => Number.isFinite(n) && n >= 0)
  return {
    total,
    ok,
    failed,
    successRate: total ? ok / total : null,
    p95: p95(latencies),
    covered,
  }
}

const coversWindow = (list: HealthEventLike[], now: number, ms: number): boolean => {
  if (!list.length) return false
  const oldest = Math.min(...list.map(e => e.ts))
  return oldest <= now - ms
}

const aggregateKind = (outcomes: HealthEventLike[], now: number): HealthKindAggregate => {
  const windowOf = (ms: number) => {
    const list = outcomes.filter(e => inWindow(e, now, ms))
    return statsOf(list, coversWindow(outcomes, now, ms))
  }
  const windows: HealthWindows = {
    h1: windowOf(HOUR),
    h24: windowOf(DAY),
    d7: windowOf(7 * DAY),
  }
  const counts = new Map<string, number>()
  for (const e of outcomes) {
    if (e.ok === false && e.code) counts.set(e.code, (counts.get(e.code) ?? 0) + 1)
  }
  const topCodes = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([code, count]) => ({ code, count }))
  const groups = new Map<string, { sourceKey: string, platform: string, quality: string, total: number, ok: number }>()
  for (const e of outcomes) {
    const sourceKey = sourceOf(e)
    const platform = e.platform ? String(e.platform) : ''
    const quality = e.quality ? String(e.quality) : ''
    const key = `${sourceKey}|${platform}|${quality}`
    const row = groups.get(key) ?? { sourceKey, platform, quality, total: 0, ok: 0 }
    row.total += weightOf(e)
    if (e.ok === true) row.ok += weightOf(e)
    groups.set(key, row)
  }
  const breakdown: HealthBreakdownRow[] = Array.from(groups.values())
    .map(row => {
      const total = Math.round(row.total)
      const ok = Math.round(row.ok)
      return { sourceKey: row.sourceKey, platform: row.platform, quality: row.quality, total, failed: total - ok, successRate: total ? ok / total : null }
    })
    .sort((a, b) => b.total - a.total || a.sourceKey.localeCompare(b.sourceKey))
    .slice(0, 10)
  return { windows, topCodes, breakdown }
}

/** 片段交付：播放成功但只拿到试听片段（源侧 `fragment:true`）。 */
const isFragmentPlay = (e: HealthEventLike) => e.event === 'play_result' && e.ok === true && e.fragment === true

export const aggregateHealthEvents = (events: HealthEventLike[], now: number = Date.now()): HealthAggregate => {
  const raw = (Array.isArray(events) ? events : []).filter(e => e && typeof e.ts === 'number' && !Number.isNaN(e.ts))
  const safe = normalizeLegacyChainContexts(raw).events
  // F53/F10：取链、播放、探测分开算；任何一块的失败都不能污染另一块成功率。
  // 片段交付单独挑出来：既不算完整成功，也不算失败，只计数。
  const fragmentsOf = (ms: number) => safe.filter(e => isFragmentPlay(e) && inWindow(e, now, ms)).length
  const kinds = {
    chain: aggregateKind(safe.filter(isUserChainOutcome), now),
    play: aggregateKind(safe.filter(e => isPlayOutcome(e) && !isFragmentPlay(e)), now),
    probe: aggregateKind(safe.filter(isProbeOutcome), now),
    preload: aggregateKind(safe.filter(isPreloadChain), now),
    playback: aggregateKind(safe.filter(isPlaybackStart), now),
  }
  return {
    windows: kinds.chain.windows,
    topCodes: kinds.chain.topCodes,
    breakdown: kinds.chain.breakdown,
    kinds,
    fragments: {
      h1: fragmentsOf(HOUR),
      h24: fragmentsOf(DAY),
      d7: fragmentsOf(7 * DAY),
    },
  }
}

const sourceOf = (e: HealthEventLike) => {
  if (e.sourceId != null && e.sourceId !== '') return String(e.sourceId)
  if (e.platform != null && e.platform !== '') return String(e.platform)
  return 'unknown'
}
const pct = (n: number | null | undefined) => (n == null ? '-' : `${Math.round(n * 100)}%`)
const trimTrace = (ids: string[]) => Array.from(new Set(ids.filter(Boolean))).slice(0, 6)
const samplesOf = (list: HealthEventLike[], limit = 5): HealthFindingSample[] => list.slice(0, limit).map(e => ({
  traceId: e.traceId != null ? String(e.traceId) : undefined,
  ts: e.ts,
  source: sourceOf(e),
  code: e.code != null ? String(e.code) : undefined,
  latencyMs: Number.isFinite(Number(e.latencyMs)) ? Math.round(Number(e.latencyMs)) : undefined,
}))

interface SourceEventRow {
  ts: number
  traceId?: string
  eventId?: string
  event: string
  sourceId?: string
  quality?: string
  ok?: boolean
  code?: string
  reason?: string
  softMismatch?: boolean
  mismatchKind?: string
  admission?: string
}

// R183-A5：把 source_events 包装里的嵌套事件摊平成行，并与本地已摄取的 source_skip/soft_mismatch 合并去重。
// 嵌套行只用于 sourceEvents 聚合/专项异常，不并入 chain 窗口——同一播放的 chain_result 已有独立账本。
export const collectSourceEventRows = (events: HealthEventLike[]): SourceEventRow[] => {
  const rows: SourceEventRow[] = []
  const seen = new Set<string>()
  const push = (row: SourceEventRow) => {
    if (!row?.event) return
    const key = row.eventId
      ? `id:${row.eventId}|${row.traceId ?? ''}|${row.event}|${row.sourceId ?? ''}`
      : `c:${row.ts}|${row.traceId ?? ''}|${row.event}|${row.sourceId ?? ''}|${row.quality ?? ''}|${row.code ?? ''}|${row.reason ?? ''}`
    if (seen.has(key)) return
    seen.add(key)
    rows.push(row)
  }
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || typeof e !== 'object') continue
    if (e.event === 'source_skip' || e.event === 'soft_mismatch') {
      push({
        ts: e.ts,
        traceId: e.traceId,
        eventId: e.eventId,
        event: e.event === 'soft_mismatch' ? 'source_result' : 'source_skip',
        sourceId: e.sourceId,
        quality: e.quality,
        ok: e.event === 'source_skip' ? undefined : e.ok,
        code: e.code,
        reason: e.reason,
        softMismatch: e.event === 'soft_mismatch' ? true : e.softMismatch,
        mismatchKind: e.mismatchKind,
        admission: e.admission,
      })
      continue
    }
    if (e.event !== 'source_events' || !Array.isArray(e.sourceEvents)) continue
    for (const raw of e.sourceEvents) {
      if (!raw || typeof raw !== 'object') continue
      const r = raw as Record<string, unknown>
      const ev = typeof r.event === 'string' ? r.event : ''
      if (!ev) continue
      const rawTs = Number(r.ts)
      const ts = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : e.ts
      push({
        ts,
        traceId: typeof r.traceId === 'string' && r.traceId ? r.traceId : e.traceId,
        eventId: typeof r.eventId === 'string' ? r.eventId : undefined,
        event: ev === 'soft_mismatch' ? 'source_result' : ev,
        sourceId: typeof r.sourceId === 'string' ? r.sourceId : undefined,
        quality: typeof r.quality === 'string' ? r.quality : undefined,
        ok: typeof r.ok === 'boolean' ? r.ok : undefined,
        code: typeof r.code === 'string' ? r.code : undefined,
        reason: typeof r.reason === 'string' ? r.reason : undefined,
        softMismatch: r.softMismatch === true ? true : undefined,
        mismatchKind: typeof r.mismatchKind === 'string' ? r.mismatchKind : undefined,
        admission: typeof r.admission === 'string' ? r.admission : undefined,
      })
    }
  }
  return rows
}

export const aggregateSourceEvents = (rows: SourceEventRow[]): HealthSourceEventAggregate => {
  const counts: Record<string, number> = {}
  const skipMap = new Map<string, number>()
  const softMap = new Map<string, { code: string, mismatchKind: string, count: number }>()
  const admMap = new Map<string, { verdict: string, count: number, ok: number, failed: number }>()
  for (const r of rows) {
    counts[r.event] = (counts[r.event] ?? 0) + 1
    if (r.event === 'source_skip') {
      const reason = r.reason ?? 'unknown'
      skipMap.set(reason, (skipMap.get(reason) ?? 0) + 1)
    }
    if (r.softMismatch === true) {
      const code = r.code ?? 'UNKNOWN'
      const kind = r.mismatchKind ?? ''
      const key = `${code}|${kind}`
      const hit = softMap.get(key) ?? { code, mismatchKind: kind, count: 0 }
      hit.count++
      softMap.set(key, hit)
    }
    if (r.admission) {
      const hit = admMap.get(r.admission) ?? { verdict: r.admission, count: 0, ok: 0, failed: 0 }
      hit.count++
      if (r.ok === true) hit.ok++
      else if (r.ok === false) hit.failed++
      admMap.set(r.admission, hit)
    }
  }
  return {
    total: rows.length,
    counts,
    skips: Array.from(skipMap.entries()).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)).slice(0, 8),
    softMismatches: Array.from(softMap.values()).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)).slice(0, 8),
    admissions: Array.from(admMap.values()).sort((a, b) => b.count - a.count || a.verdict.localeCompare(b.verdict)).slice(0, 8),
  }
}

const detectSourceEventFindings = (events: HealthEventLike[], now: number): HealthFinding[] => {
  const rows = collectSourceEventRows(events).filter(r => inWindow(r, now, DAY))
  if (!rows.length) return []
  const out: HealthFinding[] = []
  const skipRows = rows.filter(r => r.event === 'source_skip')
  if (skipRows.length >= 3) {
    const agg = aggregateSourceEvents(skipRows)
    const top = agg.skips[0]
    if (top) {
      out.push({
        id: 'source_skip_cluster',
        level: 'info',
        title: `近 24h 源侧跳过 ${skipRows.length} 次，主要 ${top.reason}×${top.count}`,
        detail: '源侧因资格/熔断/限流/预览冷却等被跳过，不是取链失败，不能据此关闭音源。',
        evidence: agg.skips.map(s => `${s.reason}×${s.count}`).join('、'),
        suggestion: '若同一原因长期占主导，检查对应源的熔断/冷却与资格配置；正常换源跳过可忽略。',
        i18n: {
          titleKey: 'health_finding_source_skip_title',
          titleParams: { total: skipRows.length, reason: top.reason, count: top.count },
          detailKey: 'health_finding_source_skip_detail',
          evidenceKey: 'health_finding_source_skip_evidence',
          evidenceParams: { reasons: agg.skips.map(s => `${s.reason}×${s.count}`).join(', ') },
          suggestionKey: 'health_finding_source_skip_suggestion',
        },
        traceIds: trimTrace(skipRows.map(r => String(r.traceId ?? ''))),
      })
    }
  }
  const softRows = rows.filter(r => r.softMismatch === true)
  if (softRows.length >= 1) {
    const agg = aggregateSourceEvents(softRows)
    const top = agg.softMismatches[0]
    if (top) {
      out.push({
        id: 'soft_mismatch',
        level: 'info',
        title: `近 24h 识别到软拒绝 ${softRows.length} 次（${top.code}${top.mismatchKind ? `/${top.mismatchKind}` : ''}）`,
        detail: '源返回的音频元信息与请求歌曲相似度不足时被标记软拒绝；软拒绝可继续尝试但可能降低匹配质量。',
        evidence: agg.softMismatches.map(s => `${s.code}${s.mismatchKind ? `/${s.mismatchKind}` : ''}×${s.count}`).join('、'),
        suggestion: '若集中在某源，核对歌曲元信息（歌名/歌手/时长）是否缺失或被改写；不要仅凭软拒绝关闭源。',
        i18n: {
          titleKey: 'health_finding_soft_mismatch_title',
          titleParams: { count: softRows.length, code: top.code, kind: top.mismatchKind || '' },
          detailKey: 'health_finding_soft_mismatch_detail',
          evidenceKey: 'health_finding_soft_mismatch_evidence',
          evidenceParams: { items: agg.softMismatches.map(s => `${s.code}${s.mismatchKind ? `/${s.mismatchKind}` : ''}×${s.count}`).join(', ') },
          suggestionKey: 'health_finding_soft_mismatch_suggestion',
        },
        traceIds: trimTrace(softRows.map(r => String(r.traceId ?? ''))),
      })
    }
  }
  return out
}

export const detectHealthAnomalies = (input: {
  events: HealthEventLike[]
  snapshot?: HealthSnapshotLike
  trend?: HealthTrendPoint[]
  now?: number
}): HealthFinding[] => {
  const now = input.now ?? Date.now()
  const raw = (Array.isArray(input.events) ? input.events : []).filter(e => e && typeof e.ts === 'number')
  const events = normalizeLegacyChainContexts(raw).events
  // F54：异常检测按 block 分算。取链异常只看用户取链，preload/legacy 单独计数，
  // cache_hit 永远不是异常（缓存命中是正常路径）。
  const chainOutcomes = events.filter(isUserChainOutcome)
  const playOutcomes = events.filter(isPlayOutcome)
  const probeOutcomes = events.filter(isProbeOutcome)
  const outcomes = chainOutcomes
  const snapshot = input.snapshot ?? {}
  const findings: HealthFinding[] = []

  // 1) 本地 0% 但音源快照健康：本地证据与源自评冲突，优先怀疑端内取链/缓存/时间窗
  for (const sourceId of Object.keys(snapshot)) {
    const recent = outcomes.filter(e => sourceOf(e) === sourceId && inWindow(e, now, DAY))
    const snapRate = snapshot[sourceId]?.successRate
    if (recent.length >= 3 && recent.every(e => e.ok === false) && snapRate != null && snapRate >= 0.6) {
      findings.push({
        id: 'local_zero_snapshot_healthy',
        level: 'warn',
        title: `${sourceId} 本地 0% 但音源快照 ${pct(snapRate)}`,
        detail: '本地记录与音源自评冲突，可能是端内取链失败、缓存命中失败或音源上报时间窗不同。',
        evidence: `近 24h 本地 0/${recent.length}，音源快照成功率 ${pct(snapRate)}`,
        suggestion: '先看同 traceId 的 source_attempt/source_skip，确认是取链失败还是被熔断/限速跳过；不要直接关闭音源。',
        i18n: {
          titleKey: 'health_finding_local_zero_title',
          titleParams: { source: sourceId, rate: pct(snapRate) },
          detailKey: 'health_finding_local_zero_detail',
          evidenceKey: 'health_finding_local_zero_evidence',
          evidenceParams: { total: recent.length, rate: pct(snapRate) },
          suggestionKey: 'health_finding_local_zero_suggestion',
        },
        traceIds: trimTrace(recent.map(e => String(e.traceId ?? ''))),
        samples: samplesOf(recent.filter(e => e.ok === false)),
      })
    }
  }

  const sourceIds = Array.from(new Set(outcomes.map(sourceOf)))

  // 2) 近 24h 成功率比前 24h 跌 ≥20pp
  for (const sourceId of sourceIds) {
    const recent = outcomes.filter(e => sourceOf(e) === sourceId && inWindow(e, now, DAY))
    const prev = outcomes.filter(e => sourceOf(e) === sourceId && e.ts <= now - DAY && e.ts > now - 2 * DAY)
    if (recent.length >= 5 && prev.length >= 5) {
      // 与窗口统计同一口径：历史成功样本可能按 1/5 采样，必须用 sampleWeight 还原，
      // 否则采样比例变化会被误读成成功率变化。
      const recentStats = statsOf(recent, true)
      const prevStats = statsOf(prev, true)
      const recentRate = recentStats.successRate ?? 0
      const prevRate = prevStats.successRate ?? 0
      if (prevRate - recentRate >= 0.2) {
        findings.push({
          id: 'rate_drop',
          level: 'warn',
          title: `${sourceId} 成功率下跌 ${Math.round((prevRate - recentRate) * 100)}pp`,
          detail: '近 24h 与前 24h 对比出现明显下滑。',
          evidence: `前 24h ${pct(prevRate)}（约 ${prevStats.total} 次）→ 近 24h ${pct(recentRate)}（约 ${recentStats.total} 次）`,
          suggestion: '看近期失败码是否集中在同一类；若伴随 P95 翻倍，优先怀疑上游变慢或风控。',
          i18n: {
            titleKey: 'health_finding_rate_drop_title',
            titleParams: { source: sourceId, drop: Math.round((prevRate - recentRate) * 100) },
            detailKey: 'health_finding_rate_drop_detail',
            evidenceKey: 'health_finding_rate_drop_evidence',
            evidenceParams: {
              prevRate: pct(prevRate),
              prevTotal: prevStats.total,
              recentRate: pct(recentRate),
              recentTotal: recentStats.total,
            },
            suggestionKey: 'health_finding_rate_drop_suggestion',
          },
          traceIds: trimTrace(recent.filter(e => e.ok === false).map(e => String(e.traceId ?? ''))),
          samples: samplesOf(recent.filter(e => e.ok === false)),
        })
      }
    }
  }

  // 3) P95 翻倍（且近 24h 至少 500ms）
  for (const sourceId of sourceIds) {
    const recent = outcomes.filter(e => sourceOf(e) === sourceId && inWindow(e, now, DAY))
    const prev = outcomes.filter(e => sourceOf(e) === sourceId && e.ts <= now - DAY && e.ts > now - 2 * DAY)
    if (recent.length >= 5 && prev.length >= 5) {
      const recentP95 = p95(recent.map(e => Number(e.latencyMs)).filter(Number.isFinite))
      const prevP95 = p95(prev.map(e => Number(e.latencyMs)).filter(Number.isFinite))
      if (recentP95 != null && prevP95 != null && recentP95 >= 500 && recentP95 >= prevP95 * 2) {
        findings.push({
          id: 'p95_spike',
          level: 'warn',
          title: `${sourceId} P95 翻倍`,
          detail: '近 24h 取链尾延迟明显高于前 24h。',
          evidence: `P95 ${prevP95}ms → ${recentP95}ms（${Math.round(recentP95 / prevP95)} 倍）`,
          suggestion: '结合 source_result 的 latencyMs 分布看是否某一子源拖尾；必要时在音源配置里降低该源并发或缩短预算。',
          i18n: {
            titleKey: 'health_finding_p95_spike_title',
            titleParams: { source: sourceId },
            detailKey: 'health_finding_p95_spike_detail',
            evidenceKey: 'health_finding_p95_spike_evidence',
            evidenceParams: { prev: prevP95, recent: recentP95, ratio: Math.round(recentP95 / prevP95) },
            suggestionKey: 'health_finding_p95_spike_suggestion',
          },
          traceIds: trimTrace(recent.map(e => String(e.traceId ?? ''))),
          samples: samplesOf(recent),
        })
      }
    }
  }

  // 4) 近 24h 出现前 7d 没见过的错误码
  const recentCodes = new Set(outcomes.filter(e => inWindow(e, now, DAY) && e.ok === false && e.code).map(e => String(e.code)))
  // “新错误码”必须建立在已有基线之上：本地日志只覆盖几小时时，1~7 天前是空窗，
  // 不能把空窗当成“前 7 天没出现”，否则每个错误码都会被误判成新码。
  const baseline = outcomes.filter(e => e.ts <= now - DAY && e.ts > now - 7 * DAY)
  const baselineOldest = baseline.length ? Math.min(...baseline.map(e => e.ts)) : null
  const baselineSpan = baselineOldest == null ? 0 : Math.max(0, now - DAY - baselineOldest)
  const baselineText = baselineSpan >= DAY
    ? `${Math.max(1, Math.round(baselineSpan / DAY))} 天`
    : `${Math.max(1, Math.round(baselineSpan / HOUR))} 小时`
  const priorCodes = new Set(baseline.filter(e => e.ok === false && e.code).map(e => String(e.code)))
  const newCodes = baseline.length ? Array.from(recentCodes).filter(c => !priorCodes.has(c)) : []
  const emittedNewCodes = new Set<string>()
  for (const code of newCodes.sort((a, b) => {
    const ca = outcomes.filter(e => e.code === a).length
    const cb = outcomes.filter(e => e.code === b).length
    return cb - ca
  }).slice(0, 3)) {
    const hit = outcomes.filter(e => inWindow(e, now, DAY) && e.code === code)
    findings.push({
      id: 'new_code',
      level: 'info',
      title: `出现新错误码 ${code}`,
      detail: `该错误码在此前基线（${baselineText}）未出现过，可能是上游策略变化或新链路问题；不能仅凭本地窗口推断 7 天结论。`,
      evidence: `近 24h ${hit.length} 次 ${code}，此前 ${baselineText}未见`,
      suggestion: '把该错误码与同 traceId 的事件一起看；若是持续出现，再考虑临时降权该源。',
      i18n: {
        titleKey: 'health_finding_new_code_title',
        titleParams: { code },
        detailKey: 'health_finding_new_code_detail',
        detailParams: { baseline: baselineText },
        evidenceKey: 'health_finding_new_code_evidence',
        evidenceParams: { count: hit.length, code, baseline: baselineText },
        suggestionKey: 'health_finding_new_code_suggestion',
      },
      traceIds: trimTrace(hit.map(e => String(e.traceId ?? ''))),
      samples: samplesOf(hit),
    })
    emittedNewCodes.add(code)
  }

  // 5) 近期失败按错误码聚合，保证“最近异常”里有可直接看的证据
  const recentFails = outcomes.filter(e => inWindow(e, now, DAY) && e.ok === false)
  const byCode = new Map<string, HealthEventLike[]>()
  for (const e of recentFails) {
    const code = e.code != null && e.code !== '' ? String(e.code) : 'UNKNOWN'
    const list = byCode.get(code) ?? []
    list.push(e)
    byCode.set(code, list)
  }
  for (const [code, list] of Array.from(byCode.entries()).sort((a, b) => b[1].length - a[1].length).slice(0, 3)) {
    // 已经以“新错误码”露出过的码不再重复一条，避免同一批失败出现两个标题。
    if (emittedNewCodes.has(code)) continue
    findings.push({
      id: 'recent_failure',
      level: 'info',
      title: `近 24h ${list.length} 次 ${code}`,
      detail: '近期失败样本，按错误码聚合。',
      evidence: `涉及 ${Array.from(new Set(list.map(sourceOf))).join('、')}`,
      suggestion: '点开对应 traceId 看第几次尝试、哪一步失败；若集中在同一源再考虑换源。',
      i18n: {
        titleKey: 'health_finding_recent_failure_title',
        titleParams: { count: list.length, code },
        detailKey: 'health_finding_recent_failure_detail',
        evidenceKey: 'health_finding_recent_failure_evidence',
        evidenceParams: { sources: Array.from(new Set(list.map(sourceOf))).join(', ') },
        suggestionKey: 'health_finding_recent_failure_suggestion',
      },
      traceIds: trimTrace(list.map(e => String(e.traceId ?? ''))),
      samples: samplesOf(list),
    })
  }

  // 5b) 播放/探测失败单列，不混入取链成功率与取链错误码。
  const blockFailures: Array<{ id: string, label: string, list: HealthEventLike[] }> = [
    { id: 'play_failure', label: '播放', list: playOutcomes.filter(e => inWindow(e, now, DAY) && e.ok === false) },
    { id: 'probe_failure', label: '探测', list: probeOutcomes.filter(e => inWindow(e, now, DAY) && e.ok === false && String(e.code ?? '') !== 'UNKNOWN') },
  ]
  for (const block of blockFailures) {
    const byBlockCode = new Map<string, HealthEventLike[]>()
    for (const e of block.list) {
      const code = e.code != null && e.code !== '' ? String(e.code) : 'UNKNOWN'
      const list = byBlockCode.get(code) ?? []
      list.push(e)
      byBlockCode.set(code, list)
    }
    for (const [code, list] of Array.from(byBlockCode.entries()).sort((a, b) => b[1].length - a[1].length).slice(0, 2)) {
      findings.push({
        id: block.id,
        level: 'info',
        title: `近 24h ${block.label} ${list.length} 次 ${code}`,
        detail: `${block.label}失败独立统计，不影响取链成功率；缓存命中不计异常。`,
        evidence: `涉及 ${Array.from(new Set(list.map(sourceOf))).join('、')}`,
        suggestion: block.id === 'play_failure'
          ? '看同 traceId 的取链结果与播放器日志，区分上游链失效和端内播放失败。'
          : '探测失败只代表探测目标不可达；本地断网会记 UNKNOWN，不据此关闭音源。',
        i18n: block.id === 'play_failure'
          ? {
              titleKey: 'health_finding_play_title',
              titleParams: { count: list.length, code },
              detailKey: 'health_finding_play_detail',
              evidenceKey: 'health_finding_play_evidence',
              evidenceParams: { sources: Array.from(new Set(list.map(sourceOf))).join(', ') },
              suggestionKey: 'health_finding_play_suggestion',
            }
          : {
              titleKey: 'health_finding_probe_title',
              titleParams: { count: list.length, code },
              detailKey: 'health_finding_probe_detail',
              evidenceKey: 'health_finding_probe_evidence',
              evidenceParams: { sources: Array.from(new Set(list.map(sourceOf))).join(', ') },
              suggestionKey: 'health_finding_probe_suggestion',
            },
        traceIds: trimTrace(list.map(e => String(e.traceId ?? ''))),
        samples: samplesOf(list),
      })
    }
  }

  // 6) 快照趋势连续下降：本地事件可能还不够多，先用音源自带趋势兜住
  if (Array.isArray(input.trend) && input.trend.length >= 4) {
    const points = input.trend
      .filter(p => p && typeof p.timestamp === 'number' && p.sources)
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-4)
    const ids = Array.from(new Set(points.flatMap(p => Object.keys(p.sources ?? {}))))
    for (const sourceId of ids) {
      const series = points.map(p => p.sources?.[sourceId]?.successRate)
      if (series.some(v => typeof v !== 'number' || !Number.isFinite(v))) continue
      const nums = series as number[]
      const declining = nums.every((v, i) => i === 0 || v < nums[i - 1])
      const drop = nums[0] - nums[nums.length - 1]
      if (!declining || drop < 0.15) continue
      const local = outcomes.filter(e => sourceOf(e) === sourceId && inWindow(e, now, DAY))
      findings.push({
        id: 'trend_decline',
        level: drop >= 0.2 ? 'warn' : 'info',
        title: `${sourceId} 成功率连续下降 ${Math.round(drop * 100)}pp`,
        detail: '最近 4 次音源快照的成功率逐次下降，可能是上游变慢/风控或本地网络变化。',
        evidence: `最近 4 次探测：${nums.map(v => pct(v)).join(' → ')}`,
        suggestion: '结合近 24h 本地日志与失败码确认；单看一次探测不下结论，也不要直接关闭音源。',
        i18n: {
          titleKey: 'health_finding_trend_decline_title',
          titleParams: { source: sourceId, drop: Math.round(drop * 100) },
          detailKey: 'health_finding_trend_decline_detail',
          evidenceKey: 'health_finding_trend_decline_evidence',
          evidenceParams: { rates: nums.map(v => pct(v)).join(' → ') },
          suggestionKey: 'health_finding_trend_decline_suggestion',
        },
        traceIds: trimTrace(local.map(e => String(e.traceId ?? ''))),
        samples: samplesOf(local.filter(e => e.ok === false)),
      })
    }
  }

  findings.push(...detectSourceEventFindings(events, now))
  return findings.slice(0, 12)
}

export const spanText = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return '0 小时'
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60000))} 分钟`
  if (ms < DAY) return `${Math.round(ms / HOUR)} 小时`
  return `${Math.round(ms / DAY)} 天`
}

export const buildHealthReport = (input: {
  events: HealthEventLike[]
  snapshot?: HealthSnapshotLike
  trend?: HealthTrendPoint[]
  now?: number
  truncated?: boolean
}): HealthReport => {
  const now = input.now ?? Date.now()
  const raw = (Array.isArray(input.events) ? input.events : []).filter(e => e && typeof e.ts === 'number' && !Number.isNaN(e.ts))
  const normalized = normalizeLegacyChainContexts(raw)
  const safe = normalized.events
  const legacyMigrated = normalized.migrated
  const agg = aggregateHealthEvents(safe, now)
  const sourceEventRows = collectSourceEventRows(safe)
  const sourceEvents = aggregateSourceEvents(sourceEventRows)
  const findings = detectHealthAnomalies({ events: safe, snapshot: input.snapshot, trend: input.trend, now })
  const timestamps = safe.map(e => e.ts)
  const oldestTs = timestamps.length ? Math.min(...timestamps) : null
  const newestTs = timestamps.length ? Math.max(...timestamps) : null
  const legacyChain = safe.filter(isLegacyChain).length
  // 升级前的成功事件没有 sampleWeight，按 1 计；它们会把加权成功率拉低，
  // 报告必须显式说明，避免用户把混合口径当成当前真实成功率。
  const unweightedSuccesses = safe.filter(e => isOutcome(e) && e.ok === true && weightOf(e) === 1).length
  const coverage: HealthCoverage = {
    eventCount: safe.length,
    oldestTs,
    newestTs,
    coveredMs: oldestTs != null && newestTs != null ? Math.max(0, newestTs - oldestTs) : 0,
    truncated: Boolean(input.truncated),
    unweightedSuccesses,
    legacyChain,
    legacyMigrated,
  }
  const h1 = agg.windows.h1
  const h24 = agg.windows.h24
  const play24 = agg.kinds.play.windows.h24
  const playback24 = agg.kinds.playback.windows.h24
  const probe24 = agg.kinds.probe.windows.h24
  const preload24 = agg.kinds.preload.windows.h24
  const frag24 = agg.fragments.h24
  const fragNote = frag24 ? `，另有 ${frag24} 次为试听片段（不计入成功率）` : ''
  const playNote = play24.total ? `；播放请求近 24 小时 ${play24.total} 次、成功 ${play24.ok}（${pct(play24.successRate)}）${fragNote}` : ''
  // 没有取链记录时也要把播放/片段口径说出来，否则“只有片段”的样本在摘要里完全看不见。
  const playSentence = play24.total ? `播放请求近 24 小时 ${play24.total} 次、成功 ${play24.ok}（${pct(play24.successRate)}）${fragNote}。` : ''
  const playbackNote = playback24.total ? `；实际起播近 24 小时 ${playback24.total} 次` : ''
  const probeNote = probe24.total ? `；探测近 24 小时 ${probe24.total} 次、成功 ${probe24.ok}（${pct(probe24.successRate)}）` : ''
  const preloadNote = preload24.total ? `；后台预加载取链 ${preload24.total} 次、成功 ${preload24.ok}（${pct(preload24.successRate)}，不计入用户异常）` : ''
  const skipTotal = sourceEvents.skips.reduce((sum, s) => sum + s.count, 0)
  const softTotal = sourceEvents.softMismatches.reduce((sum, s) => sum + s.count, 0)
  const admText = sourceEvents.admissions.length ? `；裁决分布 ${sourceEvents.admissions.map(a => `${a.verdict}×${a.count}`).join('、')}` : ''
  const sourceEventNote = sourceEvents.total
    ? `；源侧事件 ${sourceEvents.total} 条（跳过 ${skipTotal} 次${sourceEvents.skips[0] ? `，主要 ${sourceEvents.skips[0].reason}×${sourceEvents.skips[0].count}` : ''}；软拒绝 ${softTotal} 次${admText}）`
    : ''
  const legacyNote = legacyMigrated || legacyChain
    ? `${legacyMigrated ? `；${legacyMigrated} 条旧口径取链已按 traceId 回填为用户取链` : ''}${legacyChain ? `；${legacyChain} 条无法判定来源的旧记录仅计数、不参与异常判断` : ''}`
    : ''
  const cacheHits: HealthCacheHits = {
    h1: safe.filter(e => e.event === 'cache_hit' && inWindow(e, now, HOUR)).length,
    h24: safe.filter(e => e.event === 'cache_hit' && inWindow(e, now, DAY)).length,
    d7: safe.filter(e => e.event === 'cache_hit' && inWindow(e, now, 7 * DAY)).length,
  }
  const cacheNote = cacheHits.h24 ? `近 24 小时缓存命中 ${cacheHits.h24} 次（不计入取链）。` : ''
  const weightingNote = coverage.unweightedSuccesses
    ? `成功按 1/1 全量记录；其中 ${coverage.unweightedSuccesses} 条成功为升级前未加权样本，成功率仅供参考。`
    : '成功按 1/1 全量记录，数值为实测。'
  const coverageNote = agg.windows.d7.covered
    ? ''
    : ` 本地日志仅覆盖最近 ${spanText(coverage.coveredMs)}，7 天结论仅供参考。`
  const summary = h24.total
    ? `取链近 1 小时约 ${h1.total} 次、成功 ${h1.ok} 次（${pct(h1.successRate)}）；近 24 小时约 ${h24.total} 次、成功 ${h24.ok} 次（${pct(h24.successRate)}）${playNote}${playbackNote}${probeNote}${preloadNote}${sourceEventNote}${legacyNote}；${cacheNote}${weightingNote}发现 ${findings.length} 项异常/线索。${coverageNote}`
    : cacheHits.h24
      ? `近 24 小时没有本地用户取链记录，缓存命中 ${cacheHits.h24} 次；${playSentence}${preloadNote ? preloadNote.slice(1) + '；' : ''}${sourceEventNote ? sourceEventNote.slice(1) + '；' : ''}要判断音源健康，播放一首未缓存的歌，或到音源健康页点一次探测。${coverageNote}`
      : `近 24 小时还没有本地用户取链记录。${playSentence}${preloadNote ? preloadNote.slice(1) + '；' : ''}${sourceEventNote ? sourceEventNote.slice(1) + '；' : ''}播放一首未缓存的歌，或到音源健康页点一次探测，再回来导出。${coverageNote}`
  const traceIds = trimTrace(findings.flatMap(f => f.traceIds))
  const recommendations = Array.from(new Set(findings.map(f => f.suggestion).filter(Boolean))).slice(0, 6)
  return {
    schema: 1,
    generatedAt: now,
    summary,
    windows: agg.windows,
    playWindows: agg.kinds.play.windows,
    fragments: agg.fragments,
    playbackWindows: agg.kinds.playback.windows,
    probeWindows: agg.kinds.probe.windows,
    preloadWindows: agg.kinds.preload.windows,
    coverage,
    cacheHits,
    breakdown: agg.breakdown,
    playBreakdown: agg.kinds.play.breakdown,
    playbackBreakdown: agg.kinds.playback.breakdown,
    probeBreakdown: agg.kinds.probe.breakdown,
    preloadBreakdown: agg.kinds.preload.breakdown,
    findings,
    recommendations,
    traceIds,
    sourceEvents,
  }
}

export const redactDiagnosticText = (text: string): string => {
  if (!text) return ''
  // 大小写与 ftp/file 也要覆盖：日志里的链接不一定是小写 http(s)。
  const URL_RE = new RegExp('(?:https?|ftp|file)' + '://[^\\s\'"]+', 'gi')
  return String(text)
    .replace(URL_RE, '[url]')
    .replace(/歌=[^\s]+/g, '歌=[已脱敏]')
    .replace(/singer=[^\s]+/g, 'singer=[已脱敏]')
    .replace(/搜索词=[^\s]+/g, '搜索词=[已脱敏]')
}

// 证据包会把源脚本返回的 sourceEvents 原样带出，里面的 reason 可能含 URL/歌名。
// 只对字符串做递归脱敏，保留结构；深度/数组长度设上限，防止异常大对象拖垮导出。
const redactValue = (value: unknown, depth = 0): unknown => {
  if (typeof value === 'string') return redactDiagnosticText(value)
  if (Array.isArray(value)) {
    if (depth >= 4) return []
    return value.slice(0, 200).map(v => redactValue(v, depth + 1))
  }
  if (value && typeof value === 'object') {
    if (depth >= 4) return '[truncated]'
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 50)) out[k] = redactValue(v, depth + 1)
    return out
  }
  return value
}

const utf8Bytes = (text: string): number => {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xD800 && c <= 0xDBFF) { bytes += 4; i++ } else bytes += 3
  }
  return bytes
}

export const buildEvidencePackage = (input: {
  report: HealthReport
  events: HealthEventLike[]
  snapshot?: HealthSnapshotLike
  trend?: unknown[]
  logTail?: string
  appVersion?: string
  sourceVersion?: string
}): HealthEvidencePackage => {
  const report = input.report
  const rawEvents = Array.isArray(input.events) ? input.events : []
  const truncated = { events: rawEvents.length > EVIDENCE_MAX_EVENTS, logTail: false, trend: false, total: false }
  // 先切片再递归脱敏，避免 2 万事件在 UI 线程上做无用的深层 redact。
  const events = rawEvents.slice(-EVIDENCE_MAX_EVENTS).map(e => redactValue({ ...e }) as HealthEventLike)
  const attempts: HealthEvidencePackage['attempts'] = []
  for (const e of events) {
    if (attempts.length >= 50) break
    if (e.event !== 'source_events' || !Array.isArray(e.sourceEvents)) continue
    for (const raw of e.sourceEvents) {
      if (attempts.length >= 50) break
      if (!raw || typeof raw !== 'object') continue
      const row = raw as { event?: unknown, source?: unknown, sourceId?: unknown, ok?: unknown, code?: unknown, latencyMs?: unknown, softMismatch?: unknown, mismatchKind?: unknown, admission?: unknown }
      attempts.push({
        traceId: e.traceId,
        sourceId: row.sourceId != null ? String(row.sourceId) : row.source != null ? String(row.source) : undefined,
        event: row.event != null ? String(row.event) : undefined,
        ok: typeof row.ok === 'boolean' ? row.ok : undefined,
        code: row.code != null ? String(row.code) : undefined,
        latencyMs: Number.isFinite(Number(row.latencyMs)) ? Math.round(Number(row.latencyMs)) : undefined,
        softMismatch: row.softMismatch === true ? true : undefined,
        mismatchKind: row.mismatchKind != null ? String(row.mismatchKind) : undefined,
        admission: row.admission != null ? String(row.admission) : undefined,
      })
    }
  }
  const rawLog = input.logTail ?? ''
  let logTail = redactDiagnosticText(rawLog)
  if (utf8Bytes(logTail) > EVIDENCE_MAX_LOG_BYTES) {
    truncated.logTail = true
    // 按 UTF-8 真实字节裁，避免中文/脱敏占位符把 64KB 上限撑破；从头部丢弃，保留最近日志。
    while (logTail.length && utf8Bytes(logTail) > EVIDENCE_MAX_LOG_BYTES) {
      logTail = logTail.slice(Math.max(1, Math.ceil(logTail.length / 8)))
    }
  }
  const rawTrend = Array.isArray(input.trend) ? input.trend : []
  const trend = rawTrend.length > EVIDENCE_MAX_TREND ? rawTrend.slice(-EVIDENCE_MAX_TREND) : rawTrend
  truncated.trend = rawTrend.length > EVIDENCE_MAX_TREND

  const generatedAt = report?.generatedAt ?? Date.now()
  const manifest: HealthEvidenceManifest = {
    format: 'lx-health-evidence',
    version: 2,
    generatedAt,
    ...(input.appVersion ? { appVersion: String(input.appVersion) } : {}),
    ...(input.sourceVersion ? { sourceVersion: String(input.sourceVersion) } : {}),
    redacted: true,
    localOnly: true,
    counts: { events: events.length, attempts: attempts.length, findings: report?.findings?.length ?? 0, trend: trend.length, logTailBytes: utf8Bytes(logTail) },
    limits: { events: EVIDENCE_MAX_EVENTS, logTailBytes: EVIDENCE_MAX_LOG_BYTES, totalBytes: EVIDENCE_MAX_BYTES },
    truncated: { ...truncated },
    estimatedBytes: 0,
  }
  const pkg: HealthEvidencePackage = {
    schema: 2,
    generatedAt,
    manifest,
    report,
    events,
    attempts,
    ...(input.appVersion ? { appVersion: String(input.appVersion) } : {}),
    ...(input.sourceVersion ? { sourceVersion: String(input.sourceVersion) } : {}),
    // 快照也可能携带上游 URL/账号字段，统一递归脱敏。
    snapshot: redactValue(input.snapshot ?? {}) as HealthSnapshotLike,
    trend,
    logTail,
  }
  // 最后再做总量兜底：组件上限都满足仍超 2MB 时，优先丢事件/attempts/趋势，报告与 manifest 保留。
  let size = utf8Bytes(JSON.stringify(pkg))
  if (size > EVIDENCE_MAX_BYTES) {
    truncated.total = true
    pkg.events = []
    pkg.attempts = []
    pkg.trend = []
    pkg.logTail = ''
    pkg.manifest.counts = { events: 0, attempts: 0, findings: report?.findings?.length ?? 0, trend: 0, logTailBytes: 0 }
    size = utf8Bytes(JSON.stringify(pkg))
  }
  pkg.manifest.truncated = { ...truncated }
  pkg.manifest.estimatedBytes = size
  return pkg
}
