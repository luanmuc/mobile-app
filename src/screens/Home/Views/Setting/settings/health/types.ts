// 音源健康快照（音源 getHealthSnapshot 聚合查询；v4.0：无样本 successRate/avgTime 为 null + 样本计数；v4.0：sleeping 休眠字段）
export interface HealthItem {
  [key: string]: unknown
  id?: string
  name: string
  maxQuality: string
  enabled: boolean
  successRate: number | null
  avgTime: number | null
  state: 'closed' | 'open' | 'half-open'
  reqCount: number
  probeCount: number
  sleeping: boolean
  healthScore: number
  // v6.0：真实播放请求最后使用时间戳（音源快照提供；0=从未用过）——4 主状态排序"使用中"判定
  lastUsedAt?: number
  // 音源快照 v26.1 / v17.2 提供：播放连续失败进入暂停、连续 429 被限流
  playDead?: boolean
  qualityShortCircuit?: Partial<Record<'128k' | '320k' | 'flac' | 'flac24bit', boolean>>
  // F35/F15：快照最近探测/下次探测 ETA，用于行内展示“下一次什么时候探”。
  lastProbe?: number
  probeEtaMs?: number
  // F19/F60：源快照携带的平台列表，用于把 toggle/probeSource 绑定到对应 API。
  platforms?: string[]
  // F16：逐档质量矩阵（源快照 byQuality：req/success/fail/businessFail/rate/avgTime/state）
  byQuality?: Partial<Record<'128k' | '320k' | 'flac' | 'flac24bit', {
    req?: number
    success?: number
    fail?: number
    businessFail?: number
    definitiveFail?: number
    linkExpired?: number
    rate?: number | null
    avgTime?: number | null
    state?: 'closed' | 'open' | 'half-open'
    rateLimited?: boolean
  }>>
  rateLimited?: boolean
  // 第五轮审计：429 退避期的"当前不可用"状态。
  // rateLimited 需要连续 3 次被上游真拒才置位，而第一次 429 就把该源退避 30s、
  // 后续请求被本地拦下不构成新证据——串行使用中它几乎永远为 false，
  // 旧界面于是把"正在退避、完全不参与竞速"的源显示成正常。这两个字段分开用。
  rateLimitUntil?: number
  rateLimitActive?: boolean
  // 源仓权威资格裁决与逐平台资格：主状态/平台受限提示消费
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
  // R183-S9 快照逐档资格：源可用但个别档位短路时用于行内提示（qualityShortCircuit 仍保留兼容）。
  eligibleQualities?: string[]
  blockedQualities?: Array<{ platform?: string, quality: string, reason?: string | null, code?: string | null, untilMs?: number | null }>
  qualityEligibility?: Record<string, { eligible?: boolean, reason?: string | null, code?: string | null, untilMs?: number | null }>
  offReason?: string | null
  userEnabled?: boolean
  autoOff?: boolean
  resolveDead?: boolean
}
export type HealthSnapshot = Record<string, HealthItem>
