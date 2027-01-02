import { type InitParams, onScriptAction, sendAction, type ResponseParams, type UpdateInfoParams, type RequestParams } from '@/utils/nativeModules/userApi'
import { log, overwriteUserApi, setUserApiList, setUserApiStatus } from '@/core/userApi'
import settingState from '@/store/setting/state'
import BackgroundTimer from 'react-native-background-timer'
import RNFS from 'react-native-fs'
import { fetchData } from './request'
import { getUserApiList, addUserApi, removeUserApi, getUserApiScript } from '@/utils/data'
import { getData, saveData, removeData } from '@/plugins/storage'
import { restoreSourceHealth, saveSourceHealth, type HealthStorage, type SourceHealthApi } from '@/core/sourceHealthPersistence'
import { confirmDialog, openUrl, tipDialog } from '@/utils/tools'
import { logger } from '@/utils/logger'
import { storageDataPrefix } from '@/config/constant'
import { normalizeSourceInfo, unwrapSourceResult } from './sourceContract'
import { BUILTIN_SOURCE_NAME, BUILTIN_SOURCE_STORAGE_KEYS, decideBuiltinSourceImport, decidePendingBuiltinSwitch, parseSourceVersion, resolveBuiltinTarget } from './builtinSource'
import { recordProbeEvents } from '@/core/healthLog'
import { isUnlocked } from '@/core/license'


// 原生桥监听只挂一次：激活成功后的热加载会二次进入本函数，重复 onScriptAction 会让
// 同一条脚本请求被处理两遍（多发一次网络请求、resolve 两次）。列表重建需要再跑，监听不需要。
let isBridgeAttached = false

export default async(setting: LX.AppSetting) => {
  const healthStorage: HealthStorage = { getData, saveData, removeData }
  const healthRestoreMap = new Map<string, ReturnType<typeof restoreSourceHealth>>()
  // v10.6.1：除 musicUrl/health 外，所有会读写健康态或回传的动作也必须等启动恢复完成，
  // 避免用户在恢复窗口点击探测/开关/回传后，被随后到达的 restoreHealthState 覆盖。
  const waitHealthRestore = async(sourceId: string) => {
    await healthRestoreMap.get(sourceId)
  }
  const userApiRequestMap = new Map<string, { resolve: (value: ResponseParams['result']) => void, reject: (error: Error) => void, timeout: number }>()
  const scriptRequestMap = new Map<string, { request: Promise<any>, abort: () => void }>()

  const cancelRequest = (requestKey: string, message: string) => {
    const target = scriptRequestMap.get(requestKey)
    if (!target) return
    scriptRequestMap.delete(requestKey)
    target.abort()
  }
  const sendScriptRequest = (requestKey: string, url: string, options: RequestParams['options'], sourceId?: string) => {
    // P2：只有脚本在 inited 显式声明 mediaEnvelope=2 才启用信封；旧源继续走 Buffer，避免协议回退。
    const mediaEnvelope = !!sourceId && !!global.lx.mediaEnvelopes[sourceId]
    let req = fetchData(url, { ...options, mediaEnvelope })
    req.request.then(response => {
      // console.log(response)
      sendAction('response', {
        error: null,
        requestKey,
        response,
      })
    }).catch(err => {
      sendAction('response', {
        error: err.message,
        requestKey,
        response: null,
      })
    }).finally(() => {
      scriptRequestMap.delete(requestKey)
    })
    scriptRequestMap.set(requestKey, req)
  }
  const createUserApiError = (code: string, message: string) => {
    const error = new Error(`${code}: ${message}`) as Error & { code: string }
    error.code = code
    return error
  }
  const sendUserApiRequest = async(data: LX.UserApi.UserApiRequestParams, timeoutMs = 23_000) => {
    const handleApiUpdate = () => {
      const target = userApiRequestMap.get(data.requestKey)
      if (!target) return
      userApiRequestMap.delete(data.requestKey)
      BackgroundTimer.clearTimeout(target.timeout)
      target.reject(createUserApiError('NETWORK_ERROR', 'request failed'))
    }
    const requestPromise = new Promise<ResponseParams['result']>((resolve, reject) => {
      userApiRequestMap.set(data.requestKey, {
        resolve,
        reject,
        timeout: BackgroundTimer.setTimeout(() => {
          const target = userApiRequestMap.get(data.requestKey)
          if (!target) return
          userApiRequestMap.delete(data.requestKey)
          target.reject(createUserApiError('NETWORK_TIMEOUT', 'request timeout'))
        }, timeoutMs),
      })
      sendAction('request', data)
    }).finally(() => {
      global.state_event.off('apiSourceUpdated', handleApiUpdate)
    })
    global.state_event.on('apiSourceUpdated', handleApiUpdate)
    return requestPromise
  }
  // v1.9.6（SF-09）：取消 userApi 待决请求并通知源侧 cancelMusicUrl（fire-and-forget，响应被忽略）。
  const abortUserApiRequest = (requestKey: string) => {
    const target = userApiRequestMap.get(requestKey)
    if (!target) return false
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    target.reject(createUserApiError('CANCELED', 'request canceled'))
    return true
  }
  let userApiCancelSeq = 0
  const handleUserApiResponse = ({ status, result, requestKey, errorMessage }: ResponseParams) => {
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }
  const handleStateChange = ({ status, errorMessage, info }: InitParams) => {
    // console.log(status, message, info)
    setUserApiStatus(status, errorMessage)
    if (!info || info.id !== settingState.setting['common.apiSource']) return
    if (status) {
      logger.info('userApi', `[debug] 音源初始化成功，info.id = ${info.id}, info.name = ${info.name}`)
      // 诊断包溯源：记录“当前实际加载”的源版本，不能再用内置源版本冒充。
      // 失败不阻断初始化；旧数据/旧版源没有 version 时保留上一次值。
      if (typeof info.version === 'string' && info.version) {
        void saveData('active_source_version', info.version).catch(() => {})
      }
      if (info.sources) {
        let apis: any = {}
        let qualitys: LX.QualityList = {}
        const fallbackOwners: Partial<Record<LX.Source, LX.UserApi.UserApiFallbackOwner>> = {}
        for (const [source, { actions, type, qualitys: sourceQualitys, fallbackOwner }] of Object.entries(normalizeSourceInfo(info.sources))) {
          if (type != 'music') continue
          apis[source as LX.Source] = {}
          fallbackOwners[source as LX.Source] = fallbackOwner
          logger.info('userApi', `[debug] ${source} actions = ${actions.join(',')}`)
          for (const action of actions) {
            switch (action) {
              case 'musicUrl':
                apis[source].getMusicUrl = (songInfo: LX.Music.MusicInfo, type: LX.Quality, traceId?: string, opts?: { waitForExactMs?: number }) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  const cancelId = `cancel__${Date.now().toString(36)}_${++userApiCancelSeq}`
                  let canceled = false
                  let requestSent = false
                  let finished = false
                  const sendCancelToSource = () => {
                    if (!requestSent) return
                    try {
                      // 用独立 requestKey 发送控制 action；源侧响应没有等待者，handleUserApiResponse 会直接忽略。
                      sendAction('request', {
                        requestKey: `cancel_req__${cancelId}`,
                        data: {
                          source,
                          action: 'cancelMusicUrl',
                          info: { cancelId },
                        },
                      })
                    } catch {}
                  }
                  return {
                    canceleFn() {
                      if (finished || canceled) return
                      canceled = true
                      abortUserApiRequest(requestKey)
                      sendCancelToSource()
                    },
                    promise: (healthRestoreMap.get(source) ?? Promise.resolve()).then(async() => {
                      if (canceled) throw createUserApiError('CANCELED', 'request canceled')
                      requestSent = true
                      return sendUserApiRequest({
                        requestKey,
                        data: {
                          source,
                          action: 'musicUrl',
                          info: {
                            type,
                            musicInfo: songInfo,
                            traceId,
                            cancelId,
                            ...(opts && Number(opts.waitForExactMs) > 0 ? { waitForExactMs: Number(opts.waitForExactMs) } : {}),
                          },
                        },
                        // eslint-disable-next-line @typescript-eslint/promise-function-async
                      })
                    }).then(res => {
                      // 音源返回实际交付音质（res.data.type，v1.0+）；旧音源无该字段时回退请求音质
                      // v6.0：透传实际子源（subSource id + subSourceName 中文名），旧音源无字段时为空字符串
                      // v8.12.0：透传实际交付平台（sourcePlatform），跨平台兜底后标签显示真实平台
                      // P0：兼容旧 raw 与 v2 {ok,data} envelope
                      const data = unwrapSourceResult<{
                        url: string
                        type?: LX.Quality
                        subSource?: string
                        subSourceName?: string
                        sourcePlatform?: string
                        fragment?: boolean
                        lowBitrate?: boolean
                        qualityConfidence?: 'exact' | 'estimated' | 'unknown'
                        qualityCeilingApplied?: boolean
                        expiresAt?: number
                        verified?: boolean
                        cacheable?: boolean
                      }>(res.data)
                      const expiresAt = Number(data?.expiresAt)
                      return {
                        type: data?.type ?? type,
                        url: data.url,
                        subSource: data?.subSource ?? '',
                        subSourceName: data?.subSourceName ?? '',
                        sourcePlatform: data?.sourcePlatform ?? '',
                        fragment: data?.fragment === true,
                        lowBitrate: data?.lowBitrate === true,
                        qualityConfidence: data?.qualityConfidence,
                        qualityCeilingApplied: data?.qualityCeilingApplied === true,
                        // v1.9.6（SF-02：与源仓交付契约对齐）：旧音源缺字段时按历史可缓存语义放行，
                        // 新音源显式 verified=false/cacheable=false 时由 data.ts 拒绝落盘。
                        expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : 0,
                        verified: data?.verified !== false,
                        cacheable: data?.cacheable !== false,
                      }
                    }).then(result => {
                      finished = true
                      return result
                    }).catch(err => {
                      finished = true
                      if (canceled) throw createUserApiError('CANCELED', 'request canceled')
                      logger.warn('userApi', `musicUrl 失败: ${String(err?.message ?? err)}`)
                      throw err
                    }),
                  }
                }
                break
              case 'lyric':
                apis[source].getLyric = (songInfo: LX.Music.MusicInfo) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'lyric',
                        info: {
                          type,
                          musicInfo: songInfo,
                        },
                      },
                      // eslint-disable-next-line @typescript-eslint/promise-function-async
                    }).then(res => {
                      // console.log(res)
                      return unwrapSourceResult(res.data)
                    }).catch(async err => {
                      logger.warn('userApi', `lyric 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'pic':
                apis[source].getPic = (songInfo: LX.Music.MusicInfo) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'pic',
                        info: {
                          type,
                          musicInfo: songInfo,
                        },
                      },
                      // eslint-disable-next-line @typescript-eslint/promise-function-async
                    }).then(res => {
                      // console.log(res)
                      return unwrapSourceResult(res.data)
                    }).catch(async err => {
                      logger.warn('userApi', `pic 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'health':
                // v4.0：健康快照（音源 getHealthSnapshot 聚合查询，与具体源无关；任一源可调）
                apis[source].getHealth = () => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: (healthRestoreMap.get(source) ?? Promise.resolve()).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'health',
                        info: {},
                      },
                      // eslint-disable-next-line @typescript-eslint/promise-function-async
                    })).then(res => {
                      // console.log(res)
                      return unwrapSourceResult(res.data)
                    }).then(snapshot => {
                      void saveSourceHealth(apis as Record<string, SourceHealthApi>, source, healthStorage)
                      // v8.14：把源侧探测/健康迁移事件并入本地诊断时间线（只读、去重、不上传）。
                      try {
                        const ev = apis[source].healthEvents
                        if (ev) void ev({ limit: 50 }).promise.then(async(res: { events?: unknown[] }) => await recordProbeEvents(Array.isArray(res?.events) ? res.events : [])).catch(() => {})
                      } catch {}
                      return snapshot
                    }).catch(async err => {
                      logger.warn('userApi', `health 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'toggle':
                // v4.0：源级开关（手动启用/停用某子源；停用带 manualOff 锁定，探测不自动复活）
                apis[source].toggle = (id: string, enabled: boolean) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'toggle',
                        info: { id, enabled },
                      },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `toggle 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'probe':
                // R183-A1：探测请求支持异步协议——info.async=true 立即返回 running:true，
                // info.statusOnly=true 只读进度；旧源忽略 info 仍走同步，因此同步/异步两代都能用。
                // 整轮探测可能超过默认 23s（多源×多档×冷启动），这里给探测单独放宽请求超时。
                apis[source].probe = (options?: { async?: boolean, statusOnly?: boolean }) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  const info: Record<string, unknown> = {}
                  if (options?.async === true) info.async = true
                  if (options?.statusOnly === true) info.statusOnly = true
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'probe',
                        info,
                      },
                    }, 45_000)).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `probe 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'probeSource':
                // v8.14：单源探测。默认只读（apply=false），不改变健康状态；显式 apply=true 才落账。
                // R183-A2：apply=true + reuseLast=true 复用同一 id 的上次探测结果落账，不再重跑整轮网络探测。
                apis[source].probeSource = (id: string, options?: { apply?: boolean, reuseLast?: boolean }) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'probeSource',
                        info: { id, apply: options?.apply === true, reuseLast: options?.reuseLast === true },
                      },
                    }, 45_000)).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `probeSource 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'reportPlayback':
                // v8.14：真实播放回传（playDead 的唯一真实播放入口）。App 播放成功/失败时调用。
                apis[source].reportPlayback = (id: string, info?: { ok?: boolean, quality?: string, latencyMs?: number, code?: string }) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'reportPlayback',
                        info: { sourceId: id, ...(info ?? {}) },
                      },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      // R71e：业务否定（该源已不存在）不往上抛；只有真正的协议/桥错误才 reject。
                      // 原先这里是裸 console.log，切换音源后每次残留回传都往控制台打一行噪音。
                      if (err?.code === 'UNSUPPORTED_ACTION') return { ok: false, code: err.code, reason: err.message }
                      logger.warn('userApi', `reportPlayback 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'config':
                // v8.0：配置热更新（读模式不传 info 返回当前配置；写模式传 info 更新内存值）
                apis[source].config = (updates?: Record<string, number>) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'config',
                        info: updates ?? {},
                      },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `config 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'trend':
                // v8.0：健康趋势（返回历史健康快照数组；上限由音源侧 HEALTH_HISTORY_MAX 决定，v8.10 已 60→144，以返回的 maxPoints 为准）
                apis[source].trend = () => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'trend',
                        info: {},
                      },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `trend 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'healthEvents':
                // 2.4：只读事件环形缓冲（本地诊断；不提供写能力；不记歌名/URL/账号/设备）
                apis[source].healthEvents = (query?: { traceId?: string, limit?: number }) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() {
                      // userApiRequestCancel(requestKey)
                    },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: {
                        source,
                        action: 'healthEvents',
                        info: query ?? {},
                      },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => {
                      logger.warn('userApi', `healthEvents 失败: ${String(err?.message ?? err)}`)
                      return Promise.reject(err)
                    }),
                  }
                }
                break
              case 'exportHealthState':
                apis[source].exportHealth = () => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() { /* 只读导出无独立取消 */ },
                    promise: sendUserApiRequest({
                      requestKey,
                      data: { source, action: 'exportHealthState', info: {} },
                    }).then(res => unwrapSourceResult(res.data)).catch(async err => Promise.reject(err)),
                  }
                }
                break
              case 'restoreHealthState':
                apis[source].restoreHealth = (state: unknown) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() { /* 恢复为启动期一次性动作 */ },
                    promise: sendUserApiRequest({
                      requestKey,
                      data: { source, action: 'restoreHealthState', info: state },
                    }).then(res => unwrapSourceResult(res.data)).catch(async err => ({ ok: false, reason: String(err?.message || err) })),
                  }
                }
                break
              case 'forceQualityProbe':
                // 音质政策 P1：用户强制重试高质，绕过唯一源短路探路窗口（只放行一轮，不动 breaker/健康账本）。
                apis[source].forceQualityProbe = (id: string, quality?: string) => {
                  const requestKey = `request__${Math.random().toString().substring(2)}`
                  return {
                    canceleFn() { /* 同步旁路无独立取消 */ },
                    promise: waitHealthRestore(source).then(async() => sendUserApiRequest({
                      requestKey,
                      data: { source, action: 'forceQualityProbe', info: { id, quality } },
                    })).then(res => unwrapSourceResult(res.data)).catch(async err => ({
                      // R71d：把 err.code 带出去。原先把一切失败压成 { ok:false, reason }，
                      // 上层再也分不清「源不支持」和「网络超时」，failed 文案因此永远打不出来。
                      ok: false,
                      code: typeof err?.code === 'string' ? err.code : undefined,
                      reason: String(err?.message || err),
                    })),
                  }
                }
                break
              case 'cancelMusicUrl':
                // R183-S8：源侧已声明 cancelMusicUrl；App 侧补齐对应 API，供取消链路统一走白名单内动作。
                apis[source].cancelMusicUrl = (cancelId: string) => {
                  return {
                    canceleFn() { /* 控制动作无需再取消 */ },
                    promise: Promise.resolve().then(() => {
                      try {
                        sendAction('request', {
                          requestKey: `cancel_req__${cancelId || Math.random().toString().substring(2)}`,
                          data: { source, action: 'cancelMusicUrl', info: { cancelId } },
                        })
                        return { ok: true }
                      } catch (e: any) {
                        return { ok: false, reason: String(e?.message || e) }
                      }
                    }),
                  }
                }
                break
              default:
                break
            }
          }
          qualitys[source as LX.Source] = sourceQualitys
        }
        // 同一脚本注册的 5 个平台 API 共享一份健康态：只恢复一次，再把这个 promise
        // 挂到每个平台上，保证各平台的 getMusicUrl 都等同一个恢复完成；避免 5 次重复桥调用和中间态。
        const restoreIds = Object.keys(apis as Record<string, unknown>).map(String)
        let restore: Promise<unknown> = Promise.resolve()
        if (restoreIds.length) {
          restore = restoreSourceHealth(apis as Record<string, SourceHealthApi>, restoreIds[0], String(info.version || ''), healthStorage)
        }
        for (const sourceId of restoreIds) healthRestoreMap.set(sourceId, restore as ReturnType<typeof restoreSourceHealth>)
        void restore
        global.lx.qualityList = qualitys
        global.lx.apis = apis
        global.lx.fallbackOwners = fallbackOwners
        global.lx.mediaEnvelopes[info.id] = info.mediaEnvelope === 2
        global.state_event.apiSourceUpdated(settingState.setting['common.apiSource'])
      }
    } else {
      if (errorMessage) {
        void tipDialog({
          message: `${global.i18n.t('user_api__init_failed_alert', { name: info.name })}\n${errorMessage}`,
          // selection: true,
          btnText: global.i18n.t('ok'),
        })
      }
    }
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](status)
  }
  const showUpdateAlert = ({ name, log, updateUrl }: UpdateInfoParams) => {
    if (updateUrl) {
      void confirmDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        // selection: true,
        // showCancel: true,
        confirmButtonText: global.i18n.t('user_api_update_alert_open_url'),
        cancelButtonText: global.i18n.t('close'),
      }).then(confirm => {
        if (!confirm) return
        setTimeout(() => {
          void openUrl(updateUrl)
        }, 300)
      })
    } else {
      void tipDialog({
        message: `${global.i18n.t('user_api_update_alert', { name })}\n${log}`,
        // selection: true,
        btnText: global.i18n.t('ok'),
      })
    }
  }

  if (!isBridgeAttached) {
    isBridgeAttached = true
    onScriptAction((event) => {
      // console.log('script actuon: ', event)
      switch (event.action) {
        case 'init':
          if ((event as unknown as { errorMessage?: string }).errorMessage) event.data.errorMessage = (event as unknown as { errorMessage: string }).errorMessage
          handleStateChange(event.data)
          break
        case 'response':
          handleUserApiResponse(event.data)
          break
        case 'request':
          sendScriptRequest(event.data.requestKey, event.data.url, event.data.options, event.data.sourceId)
          break
        case 'cancelRequest':
          cancelRequest(event.data, 'request canceled')
          break
        case 'showUpdateAlert':
          showUpdateAlert(event.data)
          break
        case 'log':
          switch ((event as unknown as { type: keyof typeof log }).type) {
            case 'log':
            case 'info':
              log.info((event as unknown as { log: string }).log)
              break
            case 'error':
              log.error((event as unknown as { log: string }).log)
              break
            case 'warn':
              log.warn((event as unknown as { log: string }).log)
              break
            default:
              break
          }
          break
        default:
          break
      }
    })
  }

  // 自动导入内置音源：首次导入 + 内置版本更新时自动升级（v-fix：内置源按专属 id 管理，
  // 升级/清理仅操作 id 标记的内置源——此前按名字(含"豆包定制")识别会把用户手动导入的同名音源
  // 误判为内置源并批量删除，导致"手动导入的新源重启后被删"）
  // 离线授权门禁（v1.9.4-b4）：未激活 / 被吊销 / 已过期时，一条音源脚本都不往运行时里放。
  // 为什么卡在这里而不是卡播放：源脚本是「能不能出声」的唯一入口，且这里同时挡住内置源导入，
  // 避免未授权设备把内置源写进库里再导出。授权页本身不受影响（设置页照常可进，能激活）。
  if (!await isUnlocked()) {
    logger.warn('userApi', '未授权：跳过全部音源加载')
    setUserApiList([])
    return
  }

  const userApiList = await getUserApiList()
  const builtinSourceKey = BUILTIN_SOURCE_STORAGE_KEYS.hasImported
  const builtinVersionKey = BUILTIN_SOURCE_STORAGE_KEYS.importedVersion
  const builtinSourceIdKey = BUILTIN_SOURCE_STORAGE_KEYS.sourceId
  const BUILTIN_NAME = BUILTIN_SOURCE_NAME
  let hasImportedBuiltin = !!(await getData<boolean>(builtinSourceKey))
  let importedVersion = (await getData<string>(builtinVersionKey)) ?? ''
  // 内置源 id 标记（新机制）：自动导入时记录，此后升级/清理只认这一个 id
  let storedBuiltinId = await getData<string>(builtinSourceIdKey)
  // 当前 App 版本（CI 注入的 1.9.2-bN）：换包即以内置音源为准，升级/降级都覆盖
  const currentAppVersion = (process as unknown as { versions?: { app?: string } }).versions?.app ?? ''
  const storedAppVersion = (await getData<string>(BUILTIN_SOURCE_STORAGE_KEYS.appVersion)) ?? ''

  // 在线升级“导入成功但切源结果不确定”的启动对账：
  // - 待切换源已是当前选中源：视为迟到成功，提升为内置源并补版本；
  // - 待切换源还在但未选中：保留孤儿源，阻止本次启动再次导入；
  // - 待切换源已被用户删除：清掉 pending，恢复正常升级流程。
  const pendingSourceId = (await getData<string>(BUILTIN_SOURCE_STORAGE_KEYS.pendingSourceId)) ?? ''
  if (pendingSourceId) {
    const activeSourceId = (setting['common.apiSource'] as string | undefined) ?? ''
    let pendingVersion = ''
    if (activeSourceId === pendingSourceId) {
      try {
        pendingVersion = parseSourceVersion(await getUserApiScript(pendingSourceId))
      } catch (e) {
        logger.warn('userApi', `读取 pending 内置源版本失败: ${String(e)}`)
      }
    }
    const pendingDecision = decidePendingBuiltinSwitch({
      pendingSourceId,
      sourceIds: userApiList.map(api => api.id),
      activeSourceId,
      pendingVersion,
    })
    if (pendingDecision.action === 'promote-active') {
      const previousBuiltinId = storedBuiltinId
      storedBuiltinId = pendingSourceId
      importedVersion = pendingDecision.promoteVersion
      hasImportedBuiltin = true
      await saveData(builtinSourceIdKey, pendingSourceId)
      await saveData(builtinSourceKey, true)
      await saveData(builtinVersionKey, pendingDecision.promoteVersion)
      await removeData(BUILTIN_SOURCE_STORAGE_KEYS.pendingSourceId)
      // 迟到的切源已成功，旧内置源不再是当前选中源，可以安全清理。
      if (previousBuiltinId && previousBuiltinId !== pendingSourceId) {
        const idx = userApiList.findIndex(api => api.id === previousBuiltinId)
        if (idx >= 0) {
          await removeUserApi([previousBuiltinId]).catch((e) => {
            logger.warn('userApi', `删除旧内置源失败: ${String(e)}`)
          })
          userApiList.splice(idx, 1)
        }
      }
      logger.info('userApi', `pending 内置源已提升: ${pendingSourceId} ${pendingDecision.promoteVersion}`)
    } else if (pendingDecision.action === 'clear-stale') {
      await removeData(BUILTIN_SOURCE_STORAGE_KEYS.pendingSourceId)
      logger.info('userApi', `pending 内置源已清理: ${pendingSourceId}`)
    } else if (pendingDecision.action === 'block-import') {
      // 覆盖式更新不会多出副本，这里只记录，不再阻断本次覆盖
      logger.info('userApi', `pending 内置源未选中，忽略: ${pendingSourceId}`)
    }
  }

  // 定位"真正要覆盖的那一份内置源"：优先按 id 标记；无标记时同名唯一即认它；
  // 多份同名（旧内置与用户手动导入并存）时，只认“正在启用的那份”——音源同时只能启用一个，
  // 未启用的同名旧版属于用户手动导入，不动。启用的不是它们就放弃（绝不猜、绝不新增副本）。
  const builtinTarget = resolveBuiltinTarget({
    storedId: storedBuiltinId ?? '',
    activeId: (setting['common.apiSource'] as string | undefined) ?? '',
    list: userApiList.map(api => ({ id: api.id, name: api.name })),
    builtinName: BUILTIN_NAME,
  })
  const builtinApi = builtinTarget.targetId
    ? userApiList.find(api => api.id === builtinTarget.targetId)
    : undefined

  // 版本只认 `@version` 首 token；`聚合音源 vX` 旧标记已废弃，避免与设置页/在线升级分叉。
  let builtinVer = ''
  try {
    const probeScript = await RNFS.readFileAssets('builtin_source.js', 'utf8')
    builtinVer = parseSourceVersion(probeScript)
  } catch (e) {
    logger.warn('userApi', `读取内置源版本失败: ${String(e)}`)
  }

  // 触发升级：首次安装；或内置版本严格高于已导入版本。禁止旧内置源覆盖在线升级。
  const importDecision = decideBuiltinSourceImport({
    hasBuiltinSource: !!builtinApi,
    hasImported: hasImportedBuiltin,
    builtinVersion: builtinVer,
    importedVersion,
    appVersion: currentAppVersion,
    importedAppVersion: storedAppVersion,
  })
  logger.info('userApi', `内置源决策: ${importDecision.reason} ${importDecision.builtinVersion || '-'} ${importDecision.importedVersion || '-'}`)

  if (importDecision.shouldImport) {
    try {
      // RN 的 fetch 基于 OkHttp，不支持 file:// 协议，读取内置 assets 必须用 react-native-fs
      const script = await RNFS.readFileAssets('builtin_source.js', 'utf8')
      if (script && script.length > 1000) {
        // 已定位到目标：就地覆盖同一 id（不新增、不删除、不换 id），用户只会看到版本变了
        let newApi: LX.UserApi.UserApiInfo
        if (builtinApi) {
          newApi = await overwriteUserApi(builtinApi.id, script)
          const idx = userApiList.findIndex(api => api.id === builtinApi.id)
          if (idx >= 0) userApiList.splice(idx, 1, newApi)
          logger.info('userApi', `内置源就地覆盖: ${newApi.id}`)
        } else {
          // 全新安装：库里没有任何同名源，才新增一份
          newApi = await addUserApi(script)
        }
        if (!userApiList.some(api => api.id === newApi.id)) {
          userApiList.push(newApi)
          // 仅当当前正使用旧内置源（或未选音源）时切换到新内置源；
          // 用户手动选择的其它音源保持不变，不被升级覆盖
          const curSource = setting['common.apiSource'] as string | undefined
          const usingOldBuiltin = !curSource || builtinApi?.id === curSource
          if (usingOldBuiltin) {
            setting['common.apiSource'] = newApi.id
            // 持久化 apiSource，避免仅内存生效导致重启后选中状态丢失
            try {
              const stored = await getData<Partial<LX.AppSetting>>(storageDataPrefix.setting)
              if (stored) {
                stored['common.apiSource'] = newApi.id
                await saveData(storageDataPrefix.setting, stored)
              }
            } catch (e) {
              logger.warn('userApi', `持久化 apiSource 失败: ${String(e)}`)
            }
          }
        }
        // 记录内置源 id（升级/清理仅以此为准）与版本标记。
        // 首次读 assets 只用于决策；若它失败而这次导入读取成功，用第二次脚本回填版本，
        // 避免 importedVersion 为空导致后续每次启动都重复导入。
        const verifiedBuiltinVersion = builtinVer || parseSourceVersion(script)
        await saveData(builtinSourceIdKey, newApi.id)
        await saveData(builtinSourceKey, true)
        if (verifiedBuiltinVersion) await saveData(builtinVersionKey, verifiedBuiltinVersion)
        // 记下“这次同步发生在哪个 App 版本”，下次同包重启才不会又当成换包
        if (currentAppVersion) await saveData(BUILTIN_SOURCE_STORAGE_KEYS.appVersion, currentAppVersion)
        logger.info('userApi', `内置源导入/更新: ${newApi.name} ${verifiedBuiltinVersion || ''}`)
      }
    } catch (e) {
      logger.warn('userApi', `加载内置源失败: ${String(e)}`)
    }
  }
  setUserApiList(userApiList)
}
