/**
 * 签名清单多源拉取（吊销清单 revoked.json / 升级策略 upgrades.json 共用）
 *
 * 国内网络访问 raw.githubusercontent.com 经常超时/被重置；单源失败时：
 * - 吊销清单沿用本地缓存（首次安装无缓存等于没吊销）
 * - 升级策略无缓存按默认拒绝 → 白名单授权也收不到更新弹窗
 *
 * 所有签名清单都内置公钥验签，镜像篡改/伪造会被拒绝；这里并行拉取多个镜像，
 * 等首个有效结果后再留一小段收尾窗口，取其中 seq 最高的一份，全部失败才返回 null。
 * 慢源在收尾后直接 abort，不拖慢启动检查。
 */
export interface SignedManifestFetchResult<T> {
  list: T | null
  source: string | null
  errors: string[]
}

export interface SignedManifestFetchOptions {
  /** 单个源的总超时（默认 5000ms） */
  timeoutMs?: number
  /** 首个有效结果到达后等待其它快源收尾的时间（默认 600ms） */
  graceMs?: number
}

interface Candidate<T> {
  list: T
  source: string
}

export const fetchSignedManifest = async<T>(
  urls: readonly string[],
  verify: (text: string) => Promise<{ list: T | null, error: string | null }>,
  getSeq: (list: T) => number,
  options: SignedManifestFetchOptions = {},
): Promise<SignedManifestFetchResult<T>> => {
  const timeoutMs = options.timeoutMs ?? 5000
  const graceMs = options.graceMs ?? 600
  if (!urls.length) return { list: null, source: null, errors: ['no manifest source'] }

  const controllers = new Set<AbortController>()
  const state: { best: Candidate<T> | null, errors: string[], pending: number } = {
    best: null,
    errors: [],
    pending: urls.length,
  }

  return await new Promise<SignedManifestFetchResult<T>>((resolve) => {
    let done = false
    let graceTimer: ReturnType<typeof setTimeout> | null = null

    const finish = () => {
      if (done) return
      done = true
      if (graceTimer) clearTimeout(graceTimer)
      for (const controller of controllers) {
        try { controller.abort() } catch {}
      }
      controllers.clear()
      resolve({ list: state.best?.list ?? null, source: state.best?.source ?? null, errors: state.errors })
    }

    for (const url of urls) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
      if (controller) controllers.add(controller)
      const timer = setTimeout(() => {
        try { controller?.abort() } catch {}
      }, timeoutMs)

      const run = async() => {
        try {
          const init: RequestInit = { headers: { 'Cache-Control': 'no-cache' } }
          if (controller) init.signal = controller.signal
          const res = await fetch(url, init)
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const body = (await res.text()).trim()
          if (!body) throw new Error('empty body')
          const { list, error } = await verify(body)
          if (!list) throw new Error(error ?? 'invalid manifest')
          if (done) return
          if (!state.best || getSeq(list) > getSeq(state.best.list)) {
            state.best = { list, source: url }
            if (!graceTimer) graceTimer = setTimeout(finish, graceMs)
          }
        } catch (e) {
          if (!done) state.errors.push(`${url}: ${(e as Error)?.message ?? e}`)
        } finally {
          clearTimeout(timer)
          if (controller) controllers.delete(controller)
          state.pending--
          if (state.pending === 0) finish()
        }
      }
      void run()
    }
  })
}
