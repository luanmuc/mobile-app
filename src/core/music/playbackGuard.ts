/**
 * 播放链路的两道 App 侧判据（v9.1）
 *
 * 背景（v9.1 立项时 App 的 URL 缓存无 TTL；v1.9.6 起已按档位 TTL + 源仓 expiresAt 收敛，
 * 但持久化条目仍可能来自旧版本或上游返回形态异常）：命中处 `online.ts` / `utils.ts`
 * 仍需在使用前过形态判据；源仓侧跨平台缓存已服从交付 expiresAt（提前 30s 失效）。
 *
 * 这里只做**形态级**判定，不发任何网络请求：
 * - App 侧不该为一次缓存命中再打一次上游（那是源仓 `isAudioPlayable` 的职责，它有 Range 探测）
 * - 形态判据足以拦掉最常见的坏结果：空串、非 http、HTML 文档、JSON 正文
 */

const HTTP_URL_RE = /^https?:\/\//i

// 明显不是音频的形态：HTML/JSON 正文开头，或带网页/接口类后缀
const SUSPECT_SHAPE_RE = /^(\s*[<{[]|https?:\/\/[^\s]*\.(?:html?|json|txt|js|css)(?:[?#]|$))/i

/**
 * 候选 URL 是否"看起来能播"。true = 放行；false = 上游应视为不可用（缓存该被清掉 / 继续换源）。
 */
export const isPlayableCandidate = (url: unknown): url is string => {
  if (typeof url !== 'string') return false
  const trimmed = url.trim()
  if (!trimmed) return false
  if (!HTTP_URL_RE.test(trimmed)) return false
  return !SUSPECT_SHAPE_RE.test(trimmed)
}

export type UnusableUrlReason = '' | 'EMPTY_URL' | 'NON_HTTP_URL' | 'NON_AUDIO_URL'

/**
 * 不可用原因（供健康统计/诊断面板分类用）。返回 '' 表示可用。
 * 四类落点：无可用源(NO_AVAILABLE_SOURCE，由调用方)、源返回空(EMPTY_URL)、
 * 源返回非音频(NON_AUDIO_URL/NON_HTTP_URL)、超时(NETWORK_TIMEOUT，沿用源仓错误码)。
 */
export const classifyUnusableUrl = (url: unknown): UnusableUrlReason => {
  if (typeof url !== 'string' || !url.trim()) return 'EMPTY_URL'
  const trimmed = url.trim()
  if (!HTTP_URL_RE.test(trimmed)) return 'NON_HTTP_URL'
  if (SUSPECT_SHAPE_RE.test(trimmed)) return 'NON_AUDIO_URL'
  return ''
}

const URL_IN_TEXT_RE = /https?:\/\/[^\s"'<>)\]]+/gi
const URL_HOST_RE = /^https?:\/\/[^\s/?#]+/i

/**
 * R89：源被产品侧下线时的显式拒绝码。
 * 用单独码而不是 NOT_FOUND/NETWORK，避免把“我们主动关掉”误记成上游失败，
 * 也避免历史/收藏里的 au 曲目继续走 URL 缓存或重试链。
 */
export const SOURCE_DISABLED_CODE = 'SOURCE_DISABLED' as const

export const createSourceDisabledError = (source: string): Error & { code: typeof SOURCE_DISABLED_CODE } => {
  const error = new Error(`${SOURCE_DISABLED_CODE}: 音源 ${source} 已暂时下线`) as Error & { code: typeof SOURCE_DISABLED_CODE }
  error.code = SOURCE_DISABLED_CODE
  return error
}

/**
 * 把一条 URL 截成 `scheme://host/…`：保留 host 便于定位是哪个源，丢掉 path/query
 * （源返回体常把带签名的整条地址塞进 error message，整条打印等于把签名写进日志）。
 */
export const sanitizeUrlForLog = (url: string): string => {
  const host = URL_HOST_RE.exec(url)
  return host ? `${host[0]}/…` : 'URL(已隐藏)'
}

const redactText = (text: string): string => (typeof text === 'string' ? text.replace(URL_IN_TEXT_RE, (m) => sanitizeUrlForLog(m)) : text)

/**
 * 日志脱敏：错误对象里的所有 URL 截成 host + …，**保留 code**（大量按 code 分支的逻辑依赖它）。
 * 返回普通对象而不是 Error 实例：避免把原 stack 一起打出去（栈里也可能带 URL）。
 */
const sanitizeValue = (value: unknown, seen: WeakSet<object>, depth: number): unknown => {
  if (value == null) return value
  if (typeof value === 'string') return redactText(value)
  if (typeof value !== 'object') return value
  if (depth >= 6) return '[已截断]'
  if (seen.has(value)) return '[循环引用]'
  seen.add(value)
  if (value instanceof Error) {
    const code = (value as Error & { code?: unknown }).code
    return {
      name: value.name,
      message: redactText(value.message),
      ...(code != null ? { code: sanitizeValue(code, seen, depth + 1) } : {}),
    }
  }
  if (Array.isArray(value)) {
    const out = value.map(item => sanitizeValue(item, seen, depth + 1))
    seen.delete(value)
    return out
  }
  const obj = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(obj)) {
    out[key] = sanitizeValue(obj[key], seen, depth + 1)
  }
  seen.delete(value)
  return out
}

export const sanitizeError = (err: unknown): unknown => {
  return sanitizeValue(err, new WeakSet<object>(), 0)
}

/**
 * 取播放失败的结构化错误码：优先 err.code，其次 `CODE: 说明` 前缀（源仓 fail 统一格式）。
 * 用于取链重试分类，避免只认精确中文文案导致所有错误都重试或都不重试。
 */
export const getPlaybackErrorCode = (err: unknown): string => {
  const e = err as { code?: unknown, message?: unknown } | null | undefined
  if (typeof e?.code === 'string' && e.code) return e.code.toUpperCase()
  const msg = typeof e?.message === 'string' ? e.message : ''
  const m = /^([A-Z][A-Z0-9_]*):/.exec(msg)
  return m ? m[1] : ''
}

/** 限流类错误：可走短延迟重试，但必须由调用方保证最多重试一次，禁止无限递归。 */
export const isRateLimitPlaybackError = (err: unknown): boolean => {
  const code = getPlaybackErrorCode(err)
  if (code === 'RATE_LIMIT' || code === 'TOO_MANY_REQUESTS') return true
  const msg = typeof (err as { message?: unknown } | null)?.message === 'string'
    ? (err as { message: string }).message
    : ''
  return msg == '服务器繁忙' || msg.includes('RATE_LIMIT:')
}

/** 仅网络/服务端瞬时错误值得立刻再试一次；超时、预算耗尽、确定性业务错误直接失败。 */
export const shouldRetryPlaybackError = (err: unknown): boolean => {
  const code = getPlaybackErrorCode(err)
  return code === 'NETWORK_ERROR' || code === 'SERVER_ERROR'
}


/**
 * R180：后台升级等可取消取链请求共用的轻量取消信号（不依赖全局 AbortController）。
 * 结构上兼容 AbortSignal 的 aborted/addEventListener/removeEventListener 子集。
 */
export interface PlaybackCancelSignal {
  readonly aborted: boolean
  addEventListener: (type: 'abort', listener: () => void, options?: { once?: boolean }) => void
  removeEventListener: (type: 'abort', listener: () => void) => void
}

export const PLAYBACK_CANCELED_CODE = 'CANCELED' as const

export const createPlaybackCancelSource = (): { signal: PlaybackCancelSignal, cancel: () => void } => {
  let aborted = false
  const listeners = new Map<() => void, () => void>()
  const signal: PlaybackCancelSignal = {
    get aborted() { return aborted },
    addEventListener(_type, listener, options) {
      if (aborted) {
        try { listener() } catch {}
        return
      }
      const wrapped = options?.once
        ? () => { listeners.delete(listener); listener() }
        : listener
      listeners.set(listener, wrapped)
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener)
    },
  }
  const cancel = () => {
    if (aborted) return
    aborted = true
    const pending = Array.from(listeners.values())
    listeners.clear()
    for (const listener of pending) {
      try { listener() } catch {}
    }
  }
  return { signal, cancel }
}

export const createPlaybackCanceledError = (): Error & { code: typeof PLAYBACK_CANCELED_CODE } => {
  const error = new Error(`${PLAYBACK_CANCELED_CODE}: 请求已取消`) as Error & { code: typeof PLAYBACK_CANCELED_CODE }
  error.code = PLAYBACK_CANCELED_CODE
  return error
}

export const isPlaybackCanceledError = (err: unknown): boolean => getPlaybackErrorCode(err) === PLAYBACK_CANCELED_CODE

export const throwIfPlaybackCanceled = (signal?: PlaybackCancelSignal): void => {
  if (signal?.aborted) throw createPlaybackCanceledError()
}
