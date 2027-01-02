/**
 * 音源健康状态分类与摘要（纯逻辑，不依赖 React / 主题）。
 *
 * 单一状态模型：4 主状态 + reason。旧 11 态 / 9 桶已移除，表格与摘要共用
 * `classifyHealthMainState`，不再保留第二套口径。
 */

export type HealthStateKey =
  | 'health_main_available'
  | 'health_main_degraded'
  | 'health_main_paused'
  | 'health_main_off'

export type HealthTone = 'ok' | 'warn' | 'bad' | 'muted'
export type HealthMainState = 'available' | 'degraded' | 'paused' | 'off'
export const HEALTH_MAIN_STATES: HealthMainState[] = ['available', 'degraded', 'paused', 'off']
export type HealthMainReason =
  | 'ELIGIBLE'
  | 'PENDING_SAMPLE'
  | 'DEGRADED'
  | 'PLAYBACK_FAILED'
  | 'RESOLVE_FAILED'
  | 'RATE_LIMITED'
  | 'QUALITY_OPEN'
  | 'QUALITY_HALF_OPEN'
  | 'FAULT_DOMAIN_OPEN'
  | 'QUALITY_SHORT_CIRCUIT'
  | 'PREVIEW_COOLDOWN'
  | 'CHAIN_BLOCKED'
  | 'SOURCE_SLEEPING'
  | 'AUTO_OFF_PROBE'
  | 'USER_OFF'
  | 'DEFAULT_OFF'

export interface HealthStatusItem {
  enabled: boolean
  sleeping: boolean
  state: 'closed' | 'open' | 'half-open'
  successRate: number | null
  healthScore: number
  reqCount?: number
  probeCount?: number
  playDead?: boolean
  resolveDead?: boolean
  rateLimited?: boolean
  rateLimitActive?: boolean
  userEnabled?: boolean
  autoOff?: boolean
  offReason?: string | null
  offAt?: number
  // 音源 v10.x 快照的权威只读裁决：无样本/旧源可不带，带时必须优先于页面自行推断。
  eligible?: boolean
  eligibilityReason?: string | null
  eligibilityCode?: string | null
  platformEligibility?: Record<string, {
    eligible?: boolean
    reason?: string | null
    code?: string | null
    untilMs?: number | null
    eligibleQualities?: string[]
    blockedQualities?: Array<{ platform?: string, quality: string, reason?: string | null, code?: string | null, untilMs?: number | null }>
    qualityEligibility?: Record<string, { eligible?: boolean, reason?: string | null, code?: string | null, untilMs?: number | null }>
  }>
  eligibleQualities?: string[]
  qualityEligibility?: Record<string, { eligible?: boolean, reason?: string | null, code?: string | null, untilMs?: number | null }>
}

export interface HealthMainResult {
  state: HealthMainState
  reason: HealthMainReason
  tone: HealthTone
  key: HealthStateKey
}

export const hasHealthSample = (item: Pick<HealthStatusItem, 'reqCount' | 'probeCount'>) =>
  (item.reqCount ?? 0) > 0 || (item.probeCount ?? 0) > 0

/**
 * 单一裁决：关闭/暂停优先，其次待采样、降级、可用。
 * offReason 是开关权威；不再从旧 enabled/sleeping 字段推断第二套状态。
 */
/**
 * 源侧 computeEligibility 的 reason → 主状态。页面不得把「资格被挡在链外」的源算成可用。
 * 返回 null 表示该 reason 未覆盖，由调用方落到通用 CHAIN_BLOCKED。
 */
const classifyIneligibleReason = (
  reason: string | null | undefined,
  of: (state: HealthMainState, reason: HealthMainReason, key: HealthStateKey, tone: HealthTone) => HealthMainResult,
): HealthMainResult | null => {
  const r = String(reason ?? '').toLowerCase()
  if (r === 'user-off') return of('off', 'USER_OFF', 'health_main_off', 'muted')
  if (r === 'default-off') return of('off', 'DEFAULT_OFF', 'health_main_off', 'muted')
  if (r === 'auto-off') return of('paused', 'AUTO_OFF_PROBE', 'health_main_paused', 'muted')
  if (r === 'sleeping') return of('paused', 'SOURCE_SLEEPING', 'health_main_paused', 'muted')
  if (r === 'play-dead') return of('paused', 'PLAYBACK_FAILED', 'health_main_paused', 'muted')
  if (r === 'resolve-dead') return of('paused', 'RESOLVE_FAILED', 'health_main_paused', 'muted')
  if (r === 'fault-domain-open') return of('degraded', 'FAULT_DOMAIN_OPEN', 'health_main_degraded', 'warn')
  if (r === 'quality-short-circuit') return of('degraded', 'QUALITY_SHORT_CIRCUIT', 'health_main_degraded', 'warn')
  if (r === 'preview_cooldown' || r === 'preview-cooldown') return of('degraded', 'PREVIEW_COOLDOWN', 'health_main_degraded', 'warn')
  if (r === 'rate-limited') return of('degraded', 'RATE_LIMITED', 'health_main_degraded', 'warn')
  if (r === 'open') return of('degraded', 'QUALITY_OPEN', 'health_main_degraded', 'warn')
  if (r === 'half-open') return of('degraded', 'QUALITY_HALF_OPEN', 'health_main_degraded', 'warn')
  return null
}

export const classifyHealthMainState = (
  item: HealthStatusItem,
  sampled: boolean,
): HealthMainResult => {
  const of = (state: HealthMainState, reason: HealthMainReason, key: HealthStateKey, tone: HealthTone): HealthMainResult => ({ state, reason, key, tone })
  const offReason = item.offReason
  if (offReason === 'USER_OFF') return of('off', 'USER_OFF', 'health_main_off', 'muted')
  if (offReason === 'DEFAULT_OFF') return of('off', 'DEFAULT_OFF', 'health_main_off', 'muted')
  if (offReason === 'AUTO_OFF_PROBE' || item.autoOff === true) return of('paused', 'AUTO_OFF_PROBE', 'health_main_paused', 'muted')
  if (offReason === 'SLEEPING') return of('paused', 'SOURCE_SLEEPING', 'health_main_paused', 'muted')
  if (offReason === 'PLAY_DEAD' || item.playDead === true) return of('paused', 'PLAYBACK_FAILED', 'health_main_paused', 'muted')
  if (item.resolveDead === true) return of('paused', 'RESOLVE_FAILED', 'health_main_paused', 'muted')
  // 源侧权威资格裁决：故障域熔断、档位短路、预览冷却、档位限流等都不在 offReason 里，
  // 只看 breaker/offReason 会把「链外源」误报为可用。
  if (item.eligible === false) {
    const blocked = classifyIneligibleReason(item.eligibilityReason, of)
    if (blocked) return blocked
    return of('degraded', 'CHAIN_BLOCKED', 'health_main_degraded', 'warn')
  }
  if (!sampled) return of('available', 'PENDING_SAMPLE', 'health_main_available', 'ok')
  if (item.rateLimitActive === true || item.rateLimited === true) return of('degraded', 'RATE_LIMITED', 'health_main_degraded', 'warn')
  if (item.state === 'open') return of('degraded', 'QUALITY_OPEN', 'health_main_degraded', 'warn')
  if (item.state === 'half-open') return of('degraded', 'QUALITY_HALF_OPEN', 'health_main_degraded', 'warn')
  if (item.successRate === 0 && item.healthScore < 0) return of('degraded', 'DEGRADED', 'health_main_degraded', 'warn')
  return of('available', 'ELIGIBLE', 'health_main_available', 'ok')
}

/** 多平台源被逐平台资格门挡下的平台列表（页面用于行内提示，不再隐藏） */
export const getBlockedPlatforms = (
  item: Pick<HealthStatusItem, 'platformEligibility'>,
): Array<{ platform: string, reason: string | null, code: string | null }> => {
  const map = item.platformEligibility
  if (!map || typeof map !== 'object') return []
  return Object.entries(map)
    .filter(([, v]) => v && v.eligible === false)
    .map(([platform, v]) => ({ platform, reason: v.reason ?? null, code: v.code ?? null }))
    .sort((a, b) => a.platform.localeCompare(b.platform))
}

/** 状态胶囊点击目标：关闭/暂停态点击即恢复启用（含休眠/摘除的一次性复活），可用/降级态点击停用 */
export const resolveToggleEnabled = (item: HealthStatusItem, sampled: boolean = hasHealthSample(item)): boolean => {
  const status = classifyHealthMainState(item, sampled)
  return status.state === 'off' || status.state === 'paused'
}

export type HealthSummary = Record<HealthMainState, number>

export const emptyHealthSummary = (): HealthSummary => ({ available: 0, degraded: 0, paused: 0, off: 0 })

/** 摘要按 4 主状态统计；每个源只落一个状态，合计等于源数。 */
export const buildHealthSummary = (items: HealthStatusItem[]): HealthSummary => {
  const summary = emptyHealthSummary()
  for (const item of items) summary[classifyHealthMainState(item, hasHealthSample(item)).state]++
  return summary
}

// F16：质量档矩阵。旧表格只有源级成功率，flac 坏了但 128k 好会被平均掉。
// 这里固定四档顺序，逐档展示请求/成功/失败/耗时/熔断/限流，页面只负责排版。
export const HEALTH_QUALITIES = ['128k', '320k', 'flac', 'flac24bit'] as const
export type HealthQuality = typeof HEALTH_QUALITIES[number]

export interface HealthQualityCell {
  quality: HealthQuality
  req: number
  success: number
  fail: number
  businessFail: number
  definitiveFail: number
  linkExpired: number
  rate: number | null
  avgTime: number | null
  state: 'closed' | 'open' | 'half-open'
  rateLimited: boolean
  hasSample: boolean
}

export const buildQualityMatrixRows = (item: { byQuality?: Partial<Record<string, unknown>> }): HealthQualityCell[] =>
  HEALTH_QUALITIES.map(quality => {
    const raw = item.byQuality?.[quality]
    const q = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
    const req = Number(q.req) || 0
    const success = Number(q.success) || 0
    const fail = Number(q.fail) || 0
    const businessFail = Number(q.businessFail) || 0
    const definitiveFail = Number(q.definitiveFail) || 0
    const linkExpired = Number(q.linkExpired) || 0
    const rate = q.rate == null ? null : Number(q.rate)
    const avgTime = q.avgTime == null ? null : Number(q.avgTime)
    const state = q.state === 'open' || q.state === 'half-open' ? q.state : 'closed'
    return {
      quality,
      req,
      success,
      fail,
      businessFail,
      definitiveFail,
      linkExpired,
      rate: Number.isFinite(rate) ? rate : null,
      avgTime: Number.isFinite(avgTime) ? avgTime : null,
      state,
      rateLimited: q.rateLimited === true,
      hasSample: req > 0 || success > 0 || fail > 0 || definitiveFail > 0 || linkExpired > 0,
    }
  })

/**
 * R71：`loadHealth` 的 loading 归属判定。
 *
 * 手动刷新（silent=false）置 loading，并把自己记为「loading 主人」；
 * 静默请求（30s 轮询 / 强制探路后的刷新）只递增快照序号，不碰 loading。
 * 只有「手动请求」且「自己仍是 loading 主人」才允许清 loading：
 * 否则旧手动请求返回时会把新请求的 loading 提前清掉；
 * 而用全局快照序号判断（修复前的写法）会让被静默请求覆盖的手动请求永远清不掉，
 * 刷新按钮永久停在「加载中」。
 */
export const shouldClearHealthLoading = (silent: boolean, seq: number, ownerSeq: number): boolean =>
  !silent && seq === ownerSeq
