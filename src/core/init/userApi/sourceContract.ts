/**
 * 音源契约 v2（App 侧唯一 action / envelope 权威表）。
 *
 * 约束：
 * - 这里只做纯数据与纯函数，不依赖 React Native / 原生桥；
 * - 源脚本仍可返回旧 raw 值；unwrapSourceResult 同时兼容旧 raw 与 v2 envelope；
 * - action 列表是 App 侧唯一权威来源，preload 不再按 source 维护白名单。
 */

export const SOURCE_ACTIONS = [
  'musicUrl',
  'lyric',
  'pic',
  'health',
  'toggle',
  'probe',
  'probeSource',
  'reportPlayback',
  'config',
  'trend',
  'healthEvents',
  'exportHealthState',
  'restoreHealthState',
  'forceQualityProbe',
  'cancelMusicUrl',
] as const

export type SourceAction = typeof SOURCE_ACTIONS[number]

export type FallbackOwner = 'host' | 'source'

export const SOURCE_QUALITIES = ['128k', '320k', 'flac', 'flac24bit'] as const

// 与源仓 src/core/02-error-codes.js 的 19 个对外值一一对齐（v9.8）。
export const SOURCE_ERROR_CODES = [
  'NETWORK_TIMEOUT',
  'BUDGET_EXHAUSTED',
  'NETWORK_ERROR',
  'PARAM_ERROR',
  'RATE_LIMIT',
  'SERVER_ERROR',
  'NOT_FOUND',
  'SONG_MISMATCH',
  'CONFIG_ERROR',
  'LINK_EXPIRED',
  'PREVIEW_FRAGMENT',
  'NOT_AUDIO',
  'STREAM_PLAYLIST',
  'TRUNCATED_MEDIA',
  'BAD_ENVELOPE',
  'CONTRACT_ERROR',
  'PLAYBACK_FAILED',
  'UNSUPPORTED_ACTION',
  'CANCELED',
] as const

export type SourceErrorCode = typeof SOURCE_ERROR_CODES[number]

// 仅瞬时/传输类默认允许上层重试；本地拦截、业务否定、取消与内容类不重试。
const RETRYABLE_ERROR_CODES = new Set<SourceErrorCode>([
  'NETWORK_ERROR',
  'NETWORK_TIMEOUT',
  'RATE_LIMIT',
  'SERVER_ERROR',
  'LINK_EXPIRED',
  'TRUNCATED_MEDIA',
  'BAD_ENVELOPE',
])

export const isSourceAction = (value: unknown): value is SourceAction =>
  typeof value === 'string' && (SOURCE_ACTIONS as readonly string[]).includes(value)

export const isSourceQuality = (value: unknown): value is LX.Quality =>
  typeof value === 'string' && (SOURCE_QUALITIES as readonly string[]).includes(value)

export const getErrorRetryable = (code: SourceErrorCode | string): boolean =>
  RETRYABLE_ERROR_CODES.has(code as SourceErrorCode)

export const normalizeFallbackOwner = (value: unknown): FallbackOwner =>
  value === 'source' ? 'source' : 'host'

/** 只有显式声明 source 所有权的源，App 才不启动自己的换源。 */
export const shouldHostFallback = (owner: FallbackOwner | string | undefined): boolean =>
  owner !== 'source'

export interface SourceError {
  code: SourceErrorCode
  message: string
  retryable?: boolean
  stage?: 'request' | 'verify' | 'deliver'
  source?: string
  detail?: unknown
}

export type SourceEnvelope<T> =
  | { ok: true, data: T, meta?: Record<string, unknown> }
  | { ok: false, error: SourceError }

const isSourceEnvelope = (value: unknown): value is SourceEnvelope<unknown> => {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (typeof record.ok !== 'boolean') return false
  return record.ok ? 'data' in record : 'error' in record
}

/**
 * 业务否定（R71d）：源存在，但这个能力它没有。
 *
 * 与协议错误的分界**不靠「有没有 error 字段」**，而靠 code 是否落在本白名单：
 * - `{ ok:false, error }` → 协议错误，unwrap 抛，上层归因 failed；
 * - `{ ok:false, code:'UNSUPPORTED_ACTION' }` → 业务否定，unwrap 原样透出，上层归因 miss。
 *
 * 白名单必须有：源脚本内部有大量 `{ ok:false, code:'NOT_AUDIO' }` 之类的链路结果，
 * 它们同样不带 error 字段。不圈定就会把它们一并误标成业务否定。
 */
export const BUSINESS_REJECTION_CODES = ['UNSUPPORTED_ACTION'] as const

export interface BusinessRejection {
  ok: false
  code: string
  [key: string]: unknown
}

export const isBusinessRejection = (value: unknown): value is BusinessRejection => {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.ok !== false) return false
  if ('error' in record) return false
  return typeof record.code === 'string' && (BUSINESS_REJECTION_CODES as readonly string[]).includes(record.code)
}

/**
 * 旧音源：原样返回。
 * 业务否定：原样返回（上层看 ok===false 走 miss 分支）。
 * v2 成功：返回 data。
 * v2 失败：抛 Error，message 固定为 `CODE: message`，并带 code/retryable/stage 供上层归因。
 */
export const unwrapSourceResult = <T = any>(value: unknown): T => {
  // 业务否定必须先于 envelope 判定：它也是 `{ ok:false }`，若先走 envelope 分支会被抛掉，
  // 上层就再也分不出「源不支持」与「真的失败」。
  if (isBusinessRejection(value)) return value as T
  if (!isSourceEnvelope(value)) return value as T
  if (value.ok) return value.data as T

  const error = value.error
  const code = typeof error?.code === 'string' ? error.code : 'INTERNAL'
  const message = typeof error?.message === 'string' && error.message ? error.message : 'unknown source error'
  const err = new Error(`${code}: ${message}`) as Error & {
    code?: string
    retryable?: boolean
    stage?: SourceError['stage']
    source?: string
    detail?: unknown
  }
  err.code = code
  err.retryable = error?.retryable ?? getErrorRetryable(code)
  err.stage = error?.stage
  err.source = error?.source
  err.detail = error?.detail
  throw err
}

/**
 * 只保留 music 源，过滤未知 action / 非法音质，并去重。
 * 返回值仍保持 LX.UserApi.UserApiSourceInfo 形状，消费方可无感替换。
 */
export const normalizeSourceInfo = (raw: unknown): Partial<Record<LX.Source, LX.UserApi.UserApiSourceInfo>> => {
  if (!raw || typeof raw !== 'object') return {}
  const output: Partial<Record<LX.Source, LX.UserApi.UserApiSourceInfo>> = {}

  for (const [source, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const item = value as Record<string, unknown>
    if (item.type !== 'music') continue

    const actions = Array.isArray(item.actions)
      ? [...new Set(item.actions.filter(isSourceAction))]
      : []
    const qualitys = Array.isArray(item.qualitys)
      ? [...new Set(item.qualitys.filter(isSourceQuality))]
      : []

    output[source as LX.Source] = {
      name: typeof item.name === 'string' ? item.name : '',
      type: 'music',
      actions,
      qualitys,
      fallbackOwner: normalizeFallbackOwner(item.fallbackOwner),
    }
  }

  return output
}
