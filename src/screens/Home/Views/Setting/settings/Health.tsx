import { memo, useState, useEffect, useCallback, useRef } from 'react'
import { StyleSheet, View, ScrollView, TextInput, Modal, Switch, Pressable } from 'react-native'

import Section from '../components/Section'
import SubTitle from '../components/SubTitle'
import Button from '../components/Button'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { getData, saveData } from '@/plugins/storage'
import { logger } from '@/utils/logger'
import {
  BOOL_CONFIG_DEFAULT,
  BOOL_CONFIG_KEYS,
  CONFIG_UNIT_CONFIG,
  SECRET_CONFIG_KEYS,
  SECRET_MASK,
  buildConfigUpdates,
  pickChangedUpdates,
  configDescKey,
  configLabelKey,
  msToDisplay,
} from '@/core/sourceConfig'
import { buildHealthSummary, buildQualityMatrixRows, classifyHealthMainState, getBlockedPlatforms, hasHealthSample, resolveToggleEnabled, shouldClearHealthLoading } from '@/core/healthStatus'
import { bindHealthSource } from '@/core/healthSourceBinding'
import { buildEvidencePackage, buildHealthReport, type HealthReport } from '@/core/healthDiagnostics'
import { buildHealthDiagnosticsView, localizeHealthFinding } from '@/core/healthDiagnosticsView'
import { REPORT_EVENT_LIMIT, ensureHealthLogsDir, exportAndShareDiagnostics, readDiagnoseLogTail, readRecentHealthEvents } from '@/core/healthLog'
import { clipboardWriteText, confirmDialog } from '@/utils/tools'
import { getDigestToken, setDigestToken, uploadDigestNow } from '@/core/healthDigestUpload'

// 音源健康快照（音源 getHealthSnapshot 聚合查询；v4.0：无样本 successRate/avgTime 为 null + 样本计数；v4.0：sleeping 休眠字段）
interface HealthItem {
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
  platformEligibility?: Record<string, { eligible?: boolean, reason?: string | null, code?: string | null }>
  offReason?: string | null
  userEnabled?: boolean
  autoOff?: boolean
  resolveDead?: boolean
}
type HealthSnapshot = Record<string, HealthItem>

// 音源熔断器语义：closed=正常放行、open=熔断(冷却中)、half-open=半开试探
// 状态 → 文案/颜色/摘要桶统一由 @/core/healthStatus 判定，这里不再维护第二套 if。

// 配置名/说明、源名、单位、弹窗文案全部走 i18n，中文硬编码不再保留。

// 获取当前音源的健康查询器（任一声明对应 action 的源均可，聚合结果与源无关）
// F19/F60：按 provider 的 platforms 绑定 API；没有匹配才回退第一个声明者，避免多源时打错 API。
const getQuerier = (fn: 'getHealth' | 'toggle' | 'probe' | 'probeSource' | 'config' | 'trend' | 'forceQualityProbe', item?: Pick<HealthItem, 'id' | 'platforms'>): ((...args: any[]) => { promise: Promise<unknown> }) | null => {
  // G-A07：`global.lx` 已由 `src/types/app.d.ts` 的 `declare global { var lx: GlobalData }` 声明，
  // `(global as any)` 是多余的一层；这里只保留到 `Record<string, any>` 的收窄（`bindHealthSource` 的签名需要）
  const apis = global.lx?.apis as Record<string, any> | undefined
  if (!apis) return null
  // R71：`apis` 的键是平台名（`userApi/index.ts:101-103` 的 `apis[source as LX.Source]`），
  // 不是源 id。第三参数传 `item.id` 永远匹配不到 `explicit` 分支，只会让 `matched` 失真。
  // 这里按 provider platforms 绑定；`explicit` 能力保留给「apis 按源 id 组织」的宿主形态。
  const binding = bindHealthSource(apis, fn, undefined, item?.platforms)
  return binding ? apis[binding.sourceId][fn] : null
}
const boundSourceId = (item: HealthItem): string => {
  // G-A07：同上，`global.lx` 有声明，无需 `(global as any)`
  const apis = global.lx?.apis as Record<string, any> | undefined
  return bindHealthSource(apis, 'toggle', item.id, item.platforms)?.sourceId ?? ''
}

// 无样本（未产生任何请求/探测）判定
const hasSample = hasHealthSample

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const tt = useCallback((key: string) => t(key as Parameters<typeof t>[0]), [t])
  const ignored = (promise: Promise<unknown>) => { promise.catch(e => { logger.warn('Health', String(e)) }) }
  const [snapshot, setSnapshot] = useState<HealthSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [togglingId, setTogglingId] = useState('')
  const [expandedQuality, setExpandedQuality] = useState<string | null>(null)
  const [probeInfo, setProbeInfo] = useState('')
  // v8.17：真机摘要上报（PAT 只存本机）
  const [digestToken, setDigestTokenValue] = useState('')
  const [digestStatus, setDigestStatus] = useState('')
  const [digestBusy, setDigestBusy] = useState(false)

  useEffect(() => {
    isUnmountedRef.current = false
    return () => { isUnmountedRef.current = true }
  }, [])

  useEffect(() => {
    void getDigestToken().then(token => {
      if (isUnmountedRef.current) return
      setDigestTokenValue(token)
    })
  }, [])
  const [probingId, setProbingId] = useState('')
  // v8.0：配置编辑相关 state
  const [showConfigModal, setShowConfigModal] = useState(false)
  const [configData, setConfigData] = useState<Record<string, any> | null>(null)
  const [configInputs, setConfigInputs] = useState<Record<string, string>>({})
  // v8.11.7：布尔开关状态（音源 config 通道已开放写入）
  const [configBools, setConfigBools] = useState<Record<string, boolean>>({})
  // v8.11.7：逐项校验错误（保存前全量校验，任一错误整次不提交）
  const [configErrors, setConfigErrors] = useState<Record<string, string>>({})
  // v10.5.0：凭据源 token（本机保存，启动注入；只对改动过的键提交，空串=清空）
  const [configSecrets, setConfigSecrets] = useState<Record<string, string>>({})
  const [secretDirty, setSecretDirty] = useState<Record<string, boolean>>({})
  // v8.0：趋势图相关 state
  const [trendData, setTrendData] = useState<Array<{ timestamp: number, sources: Record<string, { score: number | null, successRate: number | null }> }>>([])
  // 2.4：本地诊断报告（最近异常 + 一键导出）
  const [diagnostics, setDiagnostics] = useState<HealthReport | null>(null)
  // 趋势预警只保留报告一套判定，页面不再维护第二套阈值
  const trendDeclineFindings = (diagnostics?.findings.filter(f => f.id === 'trend_decline') ?? [])
    .map(f => localizeHealthFinding(f, tt))
  // 诊断窗口默认折叠，点标题展开；避免首屏被一大段统计和线索占满
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false)
  const [expandedFinding, setExpandedFinding] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // R71：健康快照并发守卫。30s 静默轮询、手动刷新、强制探路后的 loadHealth(true)
  // 三源可能重叠，旧响应后到会覆盖新快照；用单调序号只接受最后一次发起的响应。
  const healthReqSeqRef = useRef(0)
  // R71 复审：loading 单独记「主人序号」。手动请求置 true 并登记自己；
  // 静默请求只递增 healthReqSeqRef，不碰 loading，也不会把它清掉。
  const loadingOwnerSeqRef = useRef(0)
  // A05-009：页面快速退出时在途 promise 仍会回写 state（本文件原先只有 timerRef，没有卸载标志）。
  const isUnmountedRef = useRef(false)

  const refreshDiagnostics = useCallback(async(snap: HealthSnapshot | null, history: Array<{ timestamp: number, sources: Record<string, { score: number | null, successRate: number | null }> }>) => {
    try {
      await ensureHealthLogsDir()
      const events = await readRecentHealthEvents(REPORT_EVENT_LIMIT)
      const report = buildHealthReport({ events, snapshot: (snap ?? {}), trend: history, now: Date.now(), truncated: events.length >= REPORT_EVENT_LIMIT })
      if (isUnmountedRef.current) return
      setDiagnostics(report)
    } catch (e) {
      logger.warn('Health', `诊断包生成失败: ${String(e)}`)
    }
  }, [])

  const reportToText = useCallback((report: HealthReport) => [
    report.summary,
    ...report.findings.slice(0, 5).map(f => {
      const localized = localizeHealthFinding(f, tt)
      return `- ${localized.title}: ${localized.evidence}; ${t('health_anomaly_suggestion')}: ${localized.suggestion}`
    }),
  ].join('\n'), [t, tt])

  const exportDiagnosticsPackage = useCallback(async() => {
    let report: HealthReport | null = null
    try {
      const events = await readRecentHealthEvents(REPORT_EVENT_LIMIT)
      const logTail = await readDiagnoseLogTail()
      report = buildHealthReport({ events, snapshot: snapshot ?? {}, trend: trendData, now: Date.now(), truncated: events.length >= REPORT_EVENT_LIMIT })
      const appVersion = (process as unknown as { versions?: { app?: string } }).versions?.app
      const sourceVersion = (await getData<string>('active_source_version')) ??
        (await getData<string>('imported_builtin_source_version')) ?? undefined
      const pkg = buildEvidencePackage({ report, events, snapshot: snapshot ?? {}, trend: trendData, logTail, appVersion, sourceVersion })
      const path = await exportAndShareDiagnostics(pkg)
      if (path) {
        setProbeInfo(`${t('health_export_done')} ${path}`)
        return
      }
      setError(t('health_export_failed'))
    } catch (e: any) {
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_export_failed'))
    }
    // 分享通道不可用（无文件管理器/分享取消/写盘失败）时，至少把摘要复制出来，
    // 避免用户点一次导出只得到一句“失败”而拿不到任何现场。
    if (report) {
      clipboardWriteText(reportToText(report))
      setProbeInfo(t('health_copy_done'))
    }
  }, [snapshot, trendData, t, reportToText])

  const loadHealth = useCallback(async(silent = false) => {
    const seq = ++healthReqSeqRef.current
    if (!silent) {
      loadingOwnerSeqRef.current = seq
      setLoading(true)
    }
    if (!silent) setError('')
    try {
      const querier = getQuerier('getHealth')
      if (!querier) {
        if (!silent && seq === healthReqSeqRef.current) {
          setError(t('health_no_source'))
          setSnapshot(null)
        }
        return
      }
      const { promise } = querier()
      const data = await promise as HealthSnapshot
      if (isUnmountedRef.current || seq !== healthReqSeqRef.current) return
      setSnapshot(data)
      // 成功拿到数据说明音源支持 health action，之前的 error（如"未检测到音源"）是误报，清空
      setError('')
      // 快照已到即结束手动刷新 loading；趋势是附加信息，不能把刷新按钮拖到 23s 桥超时。
      if (shouldClearHealthLoading(silent, seq, loadingOwnerSeqRef.current)) setLoading(false)

      // 自动获取趋势数据，判断健康分连续下降（提前预警）——后台读取，不阻塞快照展示
      void (async() => {
        try {
          const trendQuerier = getQuerier('trend')
          if (!trendQuerier) {
            void refreshDiagnostics(data, [])
            return
          }
          const trendPromise = trendQuerier().promise
          const trendResult = await trendPromise as { history?: Array<{ timestamp: number, sources: Record<string, { score: number | null, successRate: number | null }> }> } | null
          const history = trendResult?.history ?? []
          if (isUnmountedRef.current || seq !== healthReqSeqRef.current) return
          setTrendData(history)
          void refreshDiagnostics(data, history)
        } catch (e) {
          // trend 获取失败不影响主流程，静默忽略
          logger.warn('Health', `趋势自动加载失败: ${String(e)}`)
          if (!isUnmountedRef.current && seq === healthReqSeqRef.current) void refreshDiagnostics(data, [])
        }
      })()
    } catch (e: any) {
      if (!silent && seq === healthReqSeqRef.current) {
        logger.warn('Health', String(e?.message ?? e))
        setError(t('health_load_failed'))
      }
    } finally {
      if (shouldClearHealthLoading(silent, seq, loadingOwnerSeqRef.current)) setLoading(false)
    }
  }, [t, refreshDiagnostics])

  // v4.0：面板停留自动刷新（30s 静默轮询），卸载清理
  useEffect(() => {
    void loadHealth()
    timerRef.current = setInterval(() => { void loadHealth(true) }, 30000)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [loadHealth])

  // 手动探测：触发一轮健康探测（并发 ~6s）；全局探测会应用结果，必须先确认
  const runProbe = useCallback(async() => {
    setError('')
    const querier = getQuerier('probe')
    if (!querier) {
      setError(t('health_no_source'))
      return
    }
    const apply = await confirmDialog({
      message: t('health_probe_all_apply_tip'),
      confirmButtonText: t('health_probe'),
    })
    if (!apply) return
    setProbeInfo(t('health_probing'))
    try {
      const { promise } = querier()
      const res = await promise as { running?: boolean, doneAt?: number | string, active?: unknown[], sleeping?: unknown[] } | null
      if (res?.running) {
        setProbeInfo(t('health_probe_running'))
      } else if (res) {
        const time = new Date(res.doneAt ?? Date.now())
        const hh = String(time.getHours()).padStart(2, '0')
        const mm = String(time.getMinutes()).padStart(2, '0')
        setProbeInfo(`${t('health_probe_done_at')} ${hh}:${mm} · ${res.active?.length ?? 0}${t('health_probe_active')} · ${res.sleeping?.length ?? 0}${t('health_probe_sleeping')}`)
      }
    } catch (e: any) {
      setProbeInfo('')
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_load_failed'))
      return
    }
    void loadHealth(true)
  }, [t, loadHealth])

  // v8.0：查看音源配置（调用 config action 读模式）
  const showConfig = useCallback(async() => {
    setError('')
    setConfigErrors({})
    const querier = getQuerier('config')
    if (!querier) {
      setError(t('health_no_source'))
      return
    }
    try {
      const { promise } = querier()
      const res = await promise as Record<string, unknown> | null
      setConfigData(res)
      // v8.0：ms值自动转成直观单位值显示（比如 21600000ms → 6小时）
      // v8.11.7：只把有单位配置的数字键放进输入框；布尔键进开关，卡密/对象键不渲染
      setConfigInputs(Object.fromEntries(
        Object.entries(res ?? {})
          .filter(([k]) => !!CONFIG_UNIT_CONFIG[k])
          .map(([k, v]) => [k, String(msToDisplay(k, Number(v)))]),
      ))
      setConfigBools(Object.fromEntries(
        BOOL_CONFIG_KEYS.map(k => [k, typeof res?.[k] === 'boolean' ? res[k] as boolean : BOOL_CONFIG_DEFAULT[k]]),
      ))
      // v10.6.1：不再把本地明文 token 回填到密码框；已设置状态只看源侧掩码，
      // 未改动不提交，点「清除」才发送空串（避免明文进入 UI 状态）。
      setConfigSecrets(Object.fromEntries(SECRET_CONFIG_KEYS.map(k => [k, ''])))
      setSecretDirty({})
      setShowConfigModal(true)
    } catch (e: any) {
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_load_failed'))
    }
  }, [t])

  // v8.11.7：保存配置（全量校验 → 有错整次不提交 → 写模式 + 本地持久化）
  const saveConfig = useCallback(async() => {
    setError('')
    setConfigErrors({})
    const querier = getQuerier('config')
    const secretUpdates: Record<string, string> = {}
    for (const key of SECRET_CONFIG_KEYS) {
      if (secretDirty[key]) secretUpdates[key] = configSecrets[key] ?? ''
    }
    const { updates: allUpdates, errors } = buildConfigUpdates(configData, configInputs, configBools, secretUpdates)
    const errorKeys = Object.keys(errors)
    if (errorKeys.length) {
      setConfigErrors(errors)
      setError(t('health_config_errors', { n: errorKeys.length }))
      return
    }
    // v10.6.1：只提交真正变化的键（此前 32 数字+9 布尔每次全量提交，无改动分支不可达）
    const updates = pickChangedUpdates(configData, allUpdates)
    try {
      if (Object.keys(updates).length === 0) {
        setShowConfigModal(false)
        setProbeInfo(t('health_config_no_change'))
        return
      }
      if (querier) {
        const { promise } = querier(updates)
        await promise
      }
      // v10.5.0：合并本地旧配置，未改动的凭据 token 不因保存面板而丢失
      let prevSaved: Record<string, unknown> = {}
      try {
        prevSaved = (await getData<Record<string, unknown>>('lx_source_config')) ?? {}
      } catch {}
      await saveData('lx_source_config', { ...prevSaved, ...updates })
      setShowConfigModal(false)
      setSecretDirty({})
      setProbeInfo(t('health_config_saved', { n: Object.keys(updates).length }))
    } catch (e: any) {
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_config_save_failed'))
    }
  }, [t, configInputs, configBools, configData, configSecrets, secretDirty])


  // v8.14：行内单源探测——只读（apply=false），不关闭/启用/暂停任何源，不改全局健康状态。
  const probeOne = useCallback(async(id: string, name?: string, platforms?: string[]) => {
    if (probingId) return
    setError('')
    const querier = getQuerier('probeSource', { id, platforms })
    if (!querier) { setError(t('health_no_source')); return }
    setProbingId(id)
    try {
      const { promise } = querier(id, { apply: false })
      const res: any = await promise
      if (isUnmountedRef.current) return
      const outcome = res?.outcome || 'UNKNOWN'
      setProbeInfo(`${name ?? id}: ${outcome}`)
      // R71：确认弹窗期间不占 probingId。原先 setProbingId(id) 在弹窗之前，
      // 用户只要在弹窗上停留，整页所有 disabled={!!probingId} 的按钮（含 K07 重试）全灰。
      setProbingId('')
      const apply = await confirmDialog({
        message: t('health_probe_apply_tip').replace('{outcome}', String(outcome)),
        confirmButtonText: t('health_probe_apply_button'),
      })
      if (isUnmountedRef.current) return
      if (apply) {
        setProbingId(id)
        const applied: any = await querier(id, { apply: true }).promise
        if (isUnmountedRef.current) return
        setProbeInfo(`${name ?? id}: ${applied?.outcome || outcome} · ${t('health_probe_apply_button')}`)
        // 应用探测结果会改动源健康/启用状态，立即刷新快照，不等 30s 轮询
        await loadHealth(true)
      }
    } catch (e: any) {
      if (isUnmountedRef.current) return
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_probe_failed'))
    } finally {
      if (!isUnmountedRef.current) setProbingId('')
    }
  }, [t, probingId, loadHealth])

  // K07（源仓 v9.1.6 配套）：档位短路强制探路。源侧 forceQualityProbe 只把该源该档的
  // qualitySkipProbeAt 标记为已到期、放行一轮链构建，不碰熔断与健康账本（QP11 覆盖）。
  // 此前只有源侧能力，App 侧没有任何入口，用户被短路压住时点不了「这一档再试一次」。
  const retryQuality = useCallback(async(item: HealthItem, id: string, quality: string) => {
    if (probingId) return
    setError('')
    const querier = getQuerier('forceQualityProbe', item)
    if (!querier) { setError(t('health_no_source')); return }
    setProbingId(id)
    try {
      const res: any = await querier(id, quality).promise
      if (isUnmountedRef.current) return
      const q = quality.toUpperCase()
      // R71d：三分流。业务否定（源没有这个能力）走 miss；其余失败（超时/桥错误/协议错误）
      // 才走 failed。原先只按 res.ok 二分，而包装层把所有失败压成 { ok:false }，
      // 结果是 health_quality_retry_failed 这条文案永远打不出来。
      // `reason === 'UNKNOWN_SOURCE'` 保留是兼容未升版的旧音源（R71 版只带 reason 不带 code）。
      if (res?.ok) {
        setProbeInfo(`${item.name ?? id}: ${t('health_quality_retry_ok', { q })}`)
      } else if (res?.code === 'UNSUPPORTED_ACTION' || res?.reason === 'UNKNOWN_SOURCE') {
        setProbeInfo(`${item.name ?? id}: ${t('health_quality_retry_miss', { q })}`)
      } else {
        setError(t('health_quality_retry_failed'))
      }
      void loadHealth(true)
    } catch (e: any) {
      if (isUnmountedRef.current) return
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_quality_retry_failed'))
    } finally {
      if (!isUnmountedRef.current) setProbingId('')
    }
  }, [t, probingId, loadHealth])

  // v4.0：行内开关——点击状态胶囊切换该源启用/停用（停用带 manualOff 锁定，探测不自动复活）
  const toggleSource = useCallback(async(item: HealthItem, id: string) => {
    if (togglingId) return
    setError('')
    const querier = getQuerier('toggle', item)
    if (!querier) {
      setError(t('health_no_source'))
      return
    }
    setTogglingId(id)
    try {
      // v10.6.1：暂停源（休眠/摘除）点击即恢复启用并清账；不再因 enabled=true 把「暂停中」误发成关闭
      const { promise } = querier(id, resolveToggleEnabled(item))
      await promise
      if (isUnmountedRef.current) return
      await loadHealth(true)
    } catch (e: any) {
      if (isUnmountedRef.current) return
      logger.warn('Health', String(e?.message ?? e))
      setError(t('health_toggle_failed'))
    } finally {
      if (!isUnmountedRef.current) setTogglingId('')
    }
  }, [t, loadHealth, togglingId])

  // 4 主状态排序：可用（使用中优先）→ 降级 → 暂停 → 已关闭；组内按健康分降序
  const isUsing = (it: HealthItem) => !!it.lastUsedAt && (Date.now() - it.lastUsedAt) < 10 * 60 * 1000
  const groupRank = (it: HealthItem) => {
    const status = classifyHealthMainState(it, hasSample(it))
    const base = status.state === 'available' ? 0 : status.state === 'degraded' ? 2 : status.state === 'paused' ? 4 : 6
    return base + (status.state === 'available' && isUsing(it) ? 0 : 1)
  }
  // v8.0：提取平台级降级聚合（_ 开头的特殊字段，不参与子源列表渲染）
  const sourceLabel = (id: string, fallback?: string) => {
    const name = tt(`health_source_${id}`)
    if (name !== '') return name
    if (fallback != null && fallback !== '') return fallback
    return id
  }
  const platformLabel = (id: string) => {
    const name = tt(`health_platform_${id}`)
    return name !== '' ? name : id
  }
  const configErrorText = (code: string) => {
    const map: Record<string, string> = {
      'not-in-source': 'not_in_source',
      empty: 'empty',
      'not-number': 'not_number',
      negative: 'negative',
      'zero-not-allowed': 'zero',
      'below-min': 'below_min',
      'above-max': 'above_max',
      'above-total-budget': 'above_total_budget',
      'not-boolean': 'not_boolean',
      'not-string': 'not_string',
      'token-too-long': 'token_too_long',
      'token-invalid': 'token_invalid',
      missing: 'missing',
      __form: 'not_in_source',
    }
    return tt(`health_config_err_${map[code] || 'not_in_source'}`)
  }
  const platformSummary = snapshot?._platformSummary as Record<string, { degraded: boolean, activeCount: number, deadCount: number }> | undefined
  const fallbackPlatform = snapshot?._fallbackPlatform as string | undefined
  const degradedPlatforms = platformSummary ? Object.entries(platformSummary).filter(([, v]) => v.degraded).map(([k]) => platformLabel(k)) : []
  // v10.6.1：消费源快照 _platformRisk（覆盖缺口/单源风险），不再把风险平台静默当健康
  const platformRisks = snapshot?._platformRisk
    ? Object.entries(snapshot._platformRisk as Record<string, { risk?: string, reason?: string, reviewAt?: string | null }>)
      .filter(([, v]) => v && (v.risk ?? v.reason))
    : []

  const items = snapshot ? Object.entries(snapshot)
    .filter(([id]) => !id.startsWith('_')) // 过滤平台聚合等特殊字段
    .map(([id, it]) => ({ id, ...it }))
    .sort((a, b) => {
      const g = groupRank(a) - groupRank(b)
      return g !== 0 ? g : b.healthScore - a.healthScore
    }) : []

  // 单一状态模型：4 主状态计数；旧状态桶不再参与 UI。
  const summary = buildHealthSummary(items)

  // 窗口展示逻辑收敛到纯函数视图模型，页面只负责文案与样式
  const diagView = diagnostics ? buildHealthDiagnosticsView(diagnostics) : null

  const renderFinding = (f: HealthReport['findings'][number], idx: number) => {
    const key = `${f.id}-${idx}`
    const expanded = expandedFinding === key
    const localized = localizeHealthFinding(f, tt)
    return (
      <View key={key} style={{ marginTop: 6 }}>
        <Pressable onPress={() => { setExpandedFinding(expanded ? null : key) }}>
          <Text size={12} color={f.level === 'warn' ? '#fa541c' : theme['c-font']}>
            {localized.title}{f.samples?.length ? (expanded ? ' ▾' : ' ▸') : ''}
          </Text>
        </Pressable>
        <Text size={11} color={theme['c-font-label']}>{localized.evidence}</Text>
        <Text size={11} color={theme['c-font-label']}>{t('health_anomaly_suggestion')}: {localized.suggestion}</Text>
        {
          expanded && f.samples?.length ? (
            <View style={{ marginTop: 4 }}>
              {f.samples.map((sample, i) => (
                <Text key={i} size={10} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                  {new Date(sample.ts).toLocaleTimeString()} · {sample.source}{sample.code ? ` · ${sample.code}` : ''}{sample.latencyMs != null ? ` · ${sample.latencyMs}ms` : ''}{sample.traceId ? ` · ${sample.traceId}` : ''}
                </Text>
              ))}
            </View>
          ) : null
        }
      </View>
    )
  }

  const saveDigestToken = () => {
    setDigestBusy(true)
    void (async() => {
      await setDigestToken(digestToken)
      setDigestStatus(t('health_digest_saved'))
    })().catch(e => { setDigestStatus(String(e?.message || e)) }).finally(() => { setDigestBusy(false) })
  }

  const pushDigestNow = () => {
    setDigestBusy(true)
    setDigestStatus(t('health_digest_pushing'))
    void (async() => {
      try {
        const r = await uploadDigestNow(digestToken || undefined)
        setDigestStatus(r.ok ? t('health_digest_ok') : `${t('health_digest_fail')} ${r.reason}${r.detail ? ' ' + r.detail : ''}`)
      } catch (e: any) {
        setDigestStatus(`${t('health_digest_fail')} ${String(e?.message || e)}`)
      }
    })().finally(() => { setDigestBusy(false) })
  }

  const clearDigestToken = () => {
    void (async() => {
      try {
        await setDigestToken('')
        setDigestTokenValue('')
        setDigestStatus(t('health_digest_cleared'))
      } catch (e: any) {
        setDigestStatus(String(e?.message || e))
      }
    })()
  }

  return (
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps={'always'}>
    <Section title={t('setting_health')}>
      <SubTitle title={t('health_desc')}>
        <View style={styles.btnRow5}>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(loadHealth()) }} disabled={loading}>{loading ? t('health_loading') : t('health_refresh')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(runProbe()) }}>{t('health_probe')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(showConfig()) }}>{t('health_config_btn')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(exportDiagnosticsPackage()) }}>{t('health_export_diag')}</Button>
        </View>
        <View>
          <Text size={11} color={theme['c-font-label']}>{t('health_export_hint')}</Text>
        </View>
        {
          probeInfo ? (
            <View style={styles.desc}>
              <Text size={12} color={theme['c-font-label']}>{probeInfo}</Text>
            </View>
          ) : null
        }
        {
          error ? (
            <View style={styles.desc}>
              <Text size={13} color={theme['c-font-label']}>{error}</Text>
            </View>
          ) : null
        }
        {
          // v8.0：平台级降级提示条
          degradedPlatforms.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              <Text size={12} color="#d48806">{t('health_platform_degraded', { platforms: degradedPlatforms.join(t('health_list_separator')) })}</Text>
              {fallbackPlatform ? <Text size={11} color={theme['c-font-label']}>{t('health_platform_fallback', { platform: platformLabel(fallbackPlatform) })}</Text> : null}
            </View>
          ) : null
        }
        {
          // v10.6.1：平台风险提示（源快照 _platformRisk；不再只展示平台全挂提示）
          platformRisks.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              {platformRisks.map(([platform, risk]) => (
                <View key={platform}>
                  <Text size={12} color="#d48806">{t('health_platform_risk', { platform: platformLabel(platform), risk: risk.risk ?? '-' })}</Text>
                  {risk.reason ? <Text size={10} color={theme['c-font-label']}>{risk.reason}</Text> : null}
                </View>
              ))}
            </View>
          ) : null
        }
        {
          // 趋势预警单一来源：直接展示本地诊断报告里的 trend_decline finding
          trendDeclineFindings.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              <Text size={12} color="#fa541c">{t('health_declining')} {trendDeclineFindings.map(f => f.title).join(t('health_list_separator'))}</Text>
              <Text size={11} color={theme['c-font-label']}>{t('health_decline_hint')}</Text>
            </View>
          ) : null
        }
        {
          diagView ? (
            <View style={[styles.diagnosticsBox, { borderColor: theme['c-border-background'] }]}>
              <Pressable onPress={() => { setDiagnosticsExpanded(v => !v) }} style={styles.diagHeader}>
                <View style={{ flex: 1 }}>
                  <Text size={12} style={{ fontWeight: 'bold' }}>{t('health_recent_anomaly')}</Text>
                  <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                    {diagView.stats.total
                      ? `${diagView.collapsed.ok}/${diagView.collapsed.total} · ${diagView.collapsed.rateText} · ${diagView.collapsed.findingCount}${t('health_diag_items')}`
                      : diagView.cacheHits.hasAny
                        ? t('health_diag_cache_collapsed', { n: diagView.cacheHits.h24 })
                        : t('health_diag_none')}
                  </Text>
                  <Text size={10} color={diagView.coverage.full ? '#52c41a' : '#fa8c16'} style={{ marginTop: 2 }}>
                    {diagView.coverage.full
                      ? t('health_diag_coverage_full')
                      : t('health_diag_coverage_short', { span: diagView.coverage.span })}
                    {diagView.coverage.truncated ? ` · ${t('health_diag_truncated')}` : ''}
                  </Text>
                </View>
                <Text size={14} color={theme['c-font-label']}>{diagnosticsExpanded ? '▾' : '▸'}</Text>
              </Pressable>
              {
                diagnosticsExpanded ? (
                  <View>
                    <View style={[styles.diagStats, { marginTop: 4 }]}>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['c-font-label']}>{t('health_diag_h24')}</Text>
                        <Text size={18}>{diagView.stats.total}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['c-font-label']}>{t('health_diag_ok')}</Text>
                        <Text size={18} color="#52c41a">{diagView.stats.ok}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['c-font-label']}>{t('health_diag_failed')}</Text>
                        <Text size={18} color="#ff4d4f">{diagView.stats.failed}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['c-font-label']}>{t('health_diag_rate')}</Text>
                        <Text size={18} color={diagView.stats.rateWarn ? '#ff4d4f' : theme['c-font']}>
                          {diagView.stats.rateText}
                        </Text>
                      </View>
                    </View>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 6 }}>
                      {diagView.h1.empty
                        ? t('health_diag_h1_none')
                        : t('health_diag_h1', { n: diagView.h1.total, ok: diagView.h1.ok })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_chain'), total: diagView.blocks.chain.h24.total, ok: diagView.blocks.chain.h24.ok, rate: diagView.blocks.chain.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_play'), total: diagView.blocks.play.h24.total, ok: diagView.blocks.play.h24.ok, rate: diagView.blocks.play.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_playback'), total: diagView.blocks.playback.h24.total, ok: diagView.blocks.playback.h24.ok, rate: diagView.blocks.playback.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_probe'), total: diagView.blocks.probe.h24.total, ok: diagView.blocks.probe.h24.ok, rate: diagView.blocks.probe.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_preload'), total: diagView.blocks.preload.h24.total, ok: diagView.blocks.preload.h24.ok, rate: diagView.blocks.preload.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_cache_hits', { n: diagView.cacheHits.h24 })}
                    </Text>
                    <Text size={11} color={theme['c-font-label']} style={{ marginTop: 2 }}>
                      {diagView.weighting.hasUnweighted
                        ? t('health_diag_unweighted', { n: diagView.weighting.unweightedSuccesses })
                        : t('health_diag_weighted')}
                    </Text>
                    {
                      diagView.coverage.full && diagView.codes.length ? (
                        <View>
                          <Text size={11} style={styles.diagSection}>{t('health_diag_codes')}</Text>
                          {diagView.codes.map(renderFinding)}
                        </View>
                      ) : null
                    }
                    {
                      !diagView.coverage.full && (diagView.codes.length || diagView.others.length) ? (
                        <Text size={11} color={theme['c-font-label']} style={{ marginTop: 8 }}>{t('health_diag_conclusions_disabled')}</Text>
                      ) : null
                    }
                    {
                      diagView.coverage.full && diagView.others.length ? (
                        <View>
                          <Text size={11} style={styles.diagSection}>{t('health_diag_other')}</Text>
                          {diagView.others.map(renderFinding)}
                        </View>
                      ) : null
                    }
                    {diagView.empty ? (
                      <Text size={11} color={theme['c-font-label']} style={{ marginTop: 8 }}>{t('health_diag_none')}</Text>
                    ) : null}
                  </View>
                ) : null
              }
            </View>
          ) : null
        }
        {
          items.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              <Text size={12} color={theme['c-font-label']}>{t('health_summary')}</Text>
              <View style={styles.summaryItems}>
                <Text size={12} color="#52c41a">● {summary.available}{t('health_main_available')}</Text>
                <Text size={12} color="#faad14">● {summary.degraded}{t('health_main_degraded')}</Text>
                <Text size={12} color="#8c8c8c">○ {summary.paused}{t('health_main_paused')}</Text>
                <Text size={12} color={theme['c-font-label']}>○ {summary.off}{t('health_main_off')}</Text>
              </View>
            </View>
          ) : null
        }
        {
          snapshot && items.length ? (
            <View style={styles.tableWrap}>
              <View style={[styles.row, styles.headRow, { backgroundColor: theme['c-primary-background-active'] }]}>
                <Text size={12} style={styles.colName}>{t('health_col_source')}</Text>
                <Text size={12} style={styles.colSmall}>{t('health_col_quality')}</Text>
                <Text size={12} style={styles.colSmall}>{t('health_col_success')}</Text>
                <Text size={12} style={styles.colSmall}>{t('health_col_time')}</Text>
                <Text size={12} style={styles.colSmall}>{t('health_col_state')}</Text>
                <Text size={12} style={styles.colSmall}>{t('health_col_score')}</Text>
              </View>
              {
                // v4.0：全部行直接渲染，表格随音源数量自动撑高（整页滚动，不再 maxHeight 截断）
                // v4.0：状态胶囊可点按开关源
                items.map((item) => {
                  const id = item.id || item.name
                  const sampled = hasSample(item)
                  const rateText = item.successRate == null ? '-' : `${(item.successRate * 100).toFixed(0)}%`
                  const timeText = item.avgTime == null ? '-' : `${Math.round(item.avgTime)}ms`
                  const status = classifyHealthMainState(item, sampled)
                  const stateText = tt(status.key)
                  // reason 本地化展示；原始技术码保留在无障碍标签/诊断包，排障时可追溯。
                  const reasonText = tt(`health_reason_${status.reason}`) || status.reason
                  const shortQualities = item.qualityShortCircuit
                    ? Object.entries(item.qualityShortCircuit).filter(([, v]) => v).map(([q]) => q.toUpperCase())
                    : []
                  const blockedPlatforms = getBlockedPlatforms(item)
                  const stateColor = status.tone === 'ok' ? '#52c41a'
                    : status.tone === 'warn' ? '#faad14'
                      : status.tone === 'bad' ? '#ff4d4f'
                        : theme['c-font-label']
                  // 健康分 10 分制（音源 v7.0 起快照 ×10）：一位小数；阈值 ≥3 绿 / ≥−5 默认 / <−5 红
                  const scoreText = !sampled ? '-' : item.healthScore.toFixed(1)
                  const scoreColor = !sampled ? theme['c-font-label']
                    : item.healthScore >= 3 ? '#52c41a' : item.healthScore >= -5 ? theme['c-font'] : '#ff4d4f'
                  const rateColor = !sampled || item.successRate == null ? theme['c-font-label']
                    : item.successRate >= 0.6 ? theme['c-font'] : '#ff4d4f'
                  return (
                    <View key={id}>
                    <View style={[styles.row, { borderBottomColor: theme['c-border-background'] }]}>
                      <View style={styles.colName}>
                        <Text numberOfLines={1} size={12} color={item.enabled ? theme['c-font'] : theme['c-font-label']}>{sourceLabel(id, item.name)}</Text>
                        <Text size={9} color={theme['c-font-label']} onPress={() => { void probeOne(id, item.name, item.platforms) }}>{probingId === id ? '…' : t('health_probe_one')}</Text>
                        {item.enabled && Number(item.probeEtaMs) > 0
                          ? <Text size={8} color={theme['c-font-label']}>{t('health_probe_eta', { m: Math.max(1, Math.ceil(Number(item.probeEtaMs) / 60000)) })}</Text>
                          : null}
                        {shortQualities.length
                          ? <Text size={9} color="#faad14">{t('health_quality_short_circuit', { q: shortQualities.join('/') })}</Text>
                          : null}
                        {blockedPlatforms.length
                          ? <Text size={9} color="#faad14">{t('health_platform_limited', {
                            platforms: blockedPlatforms.map((b) => {
                              const detail = b.code ?? b.reason
                              return `${platformLabel(b.platform)}${detail ? `(${detail})` : ''}`
                            }).join('/'),
                          })}</Text>
                          : null}
                        {shortQualities.length
                          ? (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                              {shortQualities.map(q => (
                                <Pressable key={q} disabled={!!probingId} onPress={() => { void retryQuality(item, id, q.toLowerCase()) }}>
                                  <Text size={9} color={theme['c-primary']}>{t('health_quality_retry_probe_quality', { q })}</Text>
                                </Pressable>
                              ))}
                            </View>
                            )
                          : null}
                      </View>
                      <Pressable
                        style={styles.colSmall}
                        onPress={() => { setExpandedQuality(expandedQuality === id ? null : id) }}
                      >
                        <Text size={12}>{item.maxQuality.toUpperCase()}{expandedQuality === id ? ' ▾' : ' ▸'}</Text>
                      </Pressable>
                      <Text size={12} style={styles.colSmall} color={rateColor}>{rateText}</Text>
                      <Text size={12} style={styles.colSmall} color={sampled ? theme['c-font'] : theme['c-font-label']}>{timeText}</Text>
                      <View style={styles.colSmall}>
                        <View
                          style={[styles.stateChip, { borderColor: stateColor, opacity: togglingId === id ? 0.5 : 1 }]}
                          onTouchEnd={() => { void toggleSource(item, id) }}
                        >
                          <Text size={10} color={stateColor}>{togglingId === id ? '…' : stateText}</Text>
                        </View>
                        <Text size={8} color={theme['c-font-label']} numberOfLines={1} accessibilityLabel={`${reasonText} (${status.reason})`}>{reasonText}</Text>
                      </View>
                      <Text size={12} style={styles.colSmall} color={scoreColor}>{scoreText}</Text>
                    </View>
                    {
                      expandedQuality === id ? (
                        <View style={styles.qualityMatrix}>
                          <Text size={9} color={theme['c-font-label']}>{t('health_quality_matrix_tip')}{boundSourceId(item) ? ` · ${t('health_source_binding', { id: boundSourceId(item) })}` : ''}</Text>
                          <View style={styles.qualityMatrixRows}>
                            {
                              buildQualityMatrixRows(item).map(q => {
                                const tone = q.rateLimited || q.state === 'open' ? '#ff4d4f'
                                  : q.state === 'half-open' ? '#faad14'
                                    : q.hasSample ? theme['c-font'] : theme['c-font-label']
                                const avg = q.avgTime == null ? '-' : `${Math.round(q.avgTime)}ms`
                                return (
                                  <Text key={q.quality} size={10} style={styles.qualityMatrixCell} color={tone}>
                                    {[
                                      q.quality.toUpperCase(),
                                      t('health_q_req', { n: q.req }),
                                      t('health_q_ok', { n: q.success }),
                                      t('health_q_fail', { n: q.fail }),
                                      q.businessFail ? t('health_q_biz', { n: q.businessFail }) : '',
                                      q.definitiveFail ? t('health_q_def', { n: q.definitiveFail }) : '',
                                      q.linkExpired ? t('health_q_exp', { n: q.linkExpired }) : '',
                                      avg,
                                      q.state !== 'closed' ? q.state : '',
                                      q.rateLimited ? t('health_q_limited') : '',
                                    ].filter(Boolean).join(' · ')}
                                  </Text>
                                )
                              })
                            }
                          </View>
                        </View>
                      ) : null
                    }
                    </View>
                  )
                })
              }
            </View>
          ) : null
        }
        {
          snapshot && items.length ? (
            <View style={styles.desc}>
              <Text size={12} color={theme['c-font-label']}>{t('health_footnote')}</Text>
            </View>
          ) : null
        }
        {
          snapshot && !items.length && !error ? (
            <View style={styles.desc}>
              <Text size={13} color={theme['c-font-label']}>{t('health_no_source')}</Text>
            </View>
          ) : null
        }
        <View style={[styles.digestBox, { borderColor: theme['c-border-background'] }]}>
          <Text size={12} style={{ fontWeight: 'bold' }}>{t('health_digest_title')}</Text>
          <Text size={11} color={theme['c-font-label']} style={{ marginTop: 4 }}>{t('health_digest_desc')}</Text>
          <TextInput
            value={digestToken}
            onChangeText={setDigestTokenValue}
            placeholder={t('health_digest_placeholder')}
            autoCapitalize={'none'}
            autoCorrect={false}
            secureTextEntry
            style={[styles.digestInput, { color: theme['c-font'], borderColor: theme['c-border-background'] }]}
          />
          <View style={styles.btnRow}>
            <Button onPress={saveDigestToken} disabled={digestBusy}>{t('health_digest_save')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={pushDigestNow} disabled={digestBusy}>{t('health_digest_now')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={clearDigestToken} disabled={digestBusy}>{t('health_digest_clear')}</Button>
          </View>
          {digestStatus ? <Text size={11} color={theme['c-font-label']} style={{ marginTop: 6 }}>{digestStatus}</Text> : null}
        </View>
      </SubTitle>
    </Section>

    {/* v8.0：配置编辑弹窗 */}
    <Modal visible={showConfigModal} animationType="slide" transparent={true}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme['c-content-background'] }]}>
          <Text size={16} color={theme['c-font']} style={styles.modalTitle}>{t('health_config_title')}</Text>
          {error ? <Text size={11} color="#ff4d4f">{error}</Text> : null}
          <ScrollView style={styles.modalScroll}>
            {configData && Object.keys(configData)
              .filter(key => !!CONFIG_UNIT_CONFIG[key])
              .map(key => {
                const unitCfg = CONFIG_UNIT_CONFIG[key]
                const unit = tt(unitCfg.unit)
                const presets = unitCfg.presets
                const currentVal = configInputs[key] ?? ''
                return (
                  <View key={key} style={styles.configBlock}>
                    <Text size={12} color={theme['c-font']} style={styles.configLabel}>{tt(configLabelKey(key)) || key}</Text>
                    {<Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>}
                    <View style={styles.configInputLine}>
                      <TextInput
                        style={[styles.configInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
                        value={currentVal}
                        onChangeText={(text) => {
                          setConfigInputs(prev => ({ ...prev, [key]: text }))
                          setConfigErrors(prev => {
                            if (!prev[key]) return prev
                            const next = { ...prev }
                            delete next[key]
                            return next
                          })
                        }}
                        keyboardType="numeric"
                      />
                      {unit ? <Text size={11} color={theme['c-font-label']} style={styles.configUnit}>{unit}</Text> : null}
                    </View>
                    {configErrors[key] ? <Text size={10} color="#ff4d4f">{configErrorText(configErrors[key])}</Text> : null}
                    {/* 预设按钮 */}
                    {presets.length > 0 && (
                      <View style={styles.presetRow}>
                        {presets.map(p => {
                          const isActive = currentVal === String(p)
                          return (
                            <Button
                              key={p}
                              style={styles.presetBtn}
                              onPress={() => { setConfigInputs(prev => ({ ...prev, [key]: String(p) })) }}
                            >
                              <Text size={11} color={isActive ? theme['c-primary'] : theme['c-font-label']}>{p}{unit}</Text>
                            </Button>
                          )
                        })}
                      </View>
                    )}
                  </View>
                )
              })}
            {configData ? (
              <View style={styles.configSection}>
                <Text size={12} color={theme['c-font']}>{t('health_credentials_title')}</Text>
                <Text size={10} color={theme['c-font-label']}>{t('health_credentials_desc')}</Text>
              </View>
            ) : null}
            {configData && SECRET_CONFIG_KEYS.map(key => {
              const configured = configData[key] === SECRET_MASK
              const markedClear = secretDirty[key] && (configSecrets[key] ?? '') === ''
              return (
                <View key={key} style={styles.configBlock}>
                  <Text size={12} color={theme['c-font']} style={styles.configLabel}>{tt(configLabelKey(key)) || key}</Text>
                  <Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>
                  <TextInput
                    style={[styles.configInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
                    value={configSecrets[key] ?? ''}
                    onChangeText={(text) => {
                      setConfigSecrets(prev => ({ ...prev, [key]: text }))
                      setSecretDirty(prev => ({ ...prev, [key]: true }))
                      setConfigErrors(prev => {
                        if (!prev[key]) return prev
                        const next = { ...prev }
                        delete next[key]
                        return next
                      })
                    }}
                    placeholder={markedClear ? t('health_credentials_clear_placeholder') : configured ? t('health_credentials_set_placeholder') : t('health_credentials_empty_placeholder')}
                    placeholderTextColor={theme['c-font-label']}
                    secureTextEntry={true}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {configured && !markedClear ? (
                    <Button
                      style={styles.presetBtn}
                      onPress={() => {
                        setConfigSecrets(prev => ({ ...prev, [key]: '' }))
                        setSecretDirty(prev => ({ ...prev, [key]: true }))
                        setConfigErrors(prev => {
                          if (!prev[key]) return prev
                          const next = { ...prev }
                          delete next[key]
                          return next
                        })
                      }}
                    >{t('health_credentials_clear')}</Button>
                  ) : null}
                  {configErrors[key] ? <Text size={10} color="#ff4d4f">{configErrorText(configErrors[key])}</Text> : null}
                </View>
              )
            })}
            {configData ? (
              <View style={styles.configSection}>
                <Text size={12} color={theme['c-font']}>{t('health_advanced_toggle')}</Text>
                <Text size={10} color={theme['c-font-label']}>{t('health_advanced_warning')}</Text>
              </View>
            ) : null}
            {configData && BOOL_CONFIG_KEYS.filter(key => key in configData).map(key => (
              <View key={key} style={styles.configSwitchRow}>
                <View style={styles.configSwitchText}>
                  <Text size={12} color={theme['c-font']}>{tt(configLabelKey(key)) || key}</Text>
                  {<Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>}
                  {configErrors[key] ? <Text size={10} color="#ff4d4f">{configErrorText(configErrors[key])}</Text> : null}
                </View>
                <Switch
                  value={configBools[key] ?? BOOL_CONFIG_DEFAULT[key]}
                  onValueChange={(v) => {
                    setConfigBools(prev => ({ ...prev, [key]: v }))
                    setConfigErrors(prev => {
                      if (!prev[key]) return prev
                      const next = { ...prev }
                      delete next[key]
                      return next
                    })
                  }}
                />
              </View>
            ))}
          </ScrollView>
          <View style={styles.modalBtnRow}>
            <Button
              onPress={() => {
                // 恢复默认值
                const defaults: Record<string, string> = {}
                for (const [key, cfg] of Object.entries(CONFIG_UNIT_CONFIG)) {
                  if (key in (configData ?? {})) {
                    defaults[key] = String(cfg.default)
                  }
                }
                setConfigInputs(prev => ({ ...prev, ...defaults }))
                setConfigBools(prev => ({ ...prev, ...BOOL_CONFIG_DEFAULT }))
              }}
            >
              {t('health_restore_default')}
            </Button>
            <View style={styles.btnGap} />
            <Button onPress={() => { setShowConfigModal(false) }}>{t('health_cancel')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={() => { ignored(saveConfig()) }}>{t('health_save')}</Button>
          </View>
        </View>
      </View>
    </Modal>

    </ScrollView>
  )
})

const styles = StyleSheet.create({
  digestBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    padding: 10,
    marginTop: 10,
    marginBottom: 8,
  },
  digestInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
  },
  desc: {
    marginTop: 10,
    marginBottom: 8,
  },
  diagnosticsBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    padding: 10,
    marginBottom: 8,
  },
  diagHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  diagStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 10,
  },
  diagStat: {
    minWidth: 64,
  },
  diagSection: {
    marginTop: 10,
    marginBottom: 2,
    fontWeight: 'bold',
  },
  btnRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  // 音源健康页 5 个按钮一行均分：去掉 Button 自带的 10dp 右外边距，靠 gap 控制间距
  btnRow5: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  btnFlex: {
    flex: 1,
    alignItems: 'center',
    marginRight: 0,
    paddingLeft: 4,
    paddingRight: 4,
  },
  btnGap: {
    width: 12,
  },
  // v8.0：配置弹窗样式
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 20,
  },
  modalContent: {
    borderRadius: 10,
    padding: 16,
    maxHeight: '80%',
    width: '100%',
  },
  modalTitle: {
    marginBottom: 12,
    fontWeight: 'bold',
  },
  modalScroll: {
    marginBottom: 12,
  },
  configRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  // v8.11.7：配置块（名称 + 说明 + 输入行 + 预设）
  configBlock: {
    marginBottom: 14,
  },
  configDesc: {
    marginTop: 2,
    lineHeight: 15,
  },
  configInputLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  configSection: {
    marginTop: 6,
    marginBottom: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ddd',
  },
  configSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  configSwitchText: {
    flex: 1,
    marginRight: 10,
  },
  configLabel: {
    flex: 1,
    marginRight: 8,
  },
  configInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
  },
  // v8.0：配置输入行（输入框 + 单位）
  configInputRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  configUnit: {
    marginLeft: 6,
    width: 36,
  },
  // v8.0：预设按钮行
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
    marginLeft: 'auto',
    flex: 2,
  },
  presetBtn: {
    marginLeft: 0,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  summary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 4,
  },
  summaryItems: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tableWrap: {
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headRow: {
    paddingVertical: 5,
    borderRadius: 4,
  },
  colName: {
    flex: 1,
    minWidth: 0,
    paddingRight: 4,
  },
  colSmall: {
    width: 58,
    alignItems: 'center',
  },
  qualityMatrix: {
    paddingLeft: 8,
    paddingRight: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  qualityMatrixRows: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  qualityMatrixCell: {
    minWidth: 132,
  },
  stateChip: {
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
})
