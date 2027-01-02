import { memo, useState, useEffect, useCallback, useRef } from 'react'
import { View, ScrollView, Pressable } from 'react-native'

import Section from '../components/Section'
import SubTitle from '../components/SubTitle'
import Button from '../components/Button'
import SettingsTextScope from '../components/SettingsTextScope'
import HealthConfigModal from './health/HealthConfigModal'
import HealthDigestBox from './health/HealthDigestBox'
import HealthSourceTable from './health/HealthSourceTable'
import { styles } from './health/styles'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { SurfaceTextTheme, useSurfaceTheme } from '@/store/theme/SurfaceTextTheme'
import { getData, saveData } from '@/plugins/storage'
import { logger } from '@/utils/logger'
import {
  BOOL_CONFIG_DEFAULT,
  BOOL_CONFIG_KEYS,
  CONFIG_UNIT_CONFIG,
  SECRET_CONFIG_KEYS,
  buildConfigUpdates,
  pickChangedUpdates,
  msToDisplay,
} from '@/core/sourceConfig'
import { buildHealthSummary, classifyHealthMainState, hasHealthSample, resolveToggleEnabled, shouldClearHealthLoading } from '@/core/healthStatus'
import { bindHealthSource } from '@/core/healthSourceBinding'
import { buildEvidencePackage, buildHealthReport, type HealthReport } from '@/core/healthDiagnostics'
import { buildHealthDiagnosticsView, localizeHealthFinding } from '@/core/healthDiagnosticsView'
import { REPORT_EVENT_LIMIT, ensureHealthLogsDir, exportAndShareDiagnostics, readDiagnoseLogTail, readRecentHealthEvents } from '@/core/healthLog'
import { clipboardWriteText, confirmDialog } from '@/utils/tools'
import { getDigestToken, setDigestToken, uploadDigestNow } from '@/core/healthDigestUpload'
import { clearMusicUrlBySource } from '@/utils/data'
import type { HealthItem, HealthSnapshot } from './health/types'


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
  const contentTheme = useSurfaceTheme('content')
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
      interface ProbeStatus { ok?: boolean, async?: boolean, running?: boolean, doneAt?: number | string, active?: unknown[], sleeping?: unknown[] }
      // R183-A1：新源支持异步探测协议——先发起（info.async）立即返回，再轮询 statusOnly 直到结束；
      // 避免整轮多源探测超过旧 23s 请求超时被 App 误判失败、源侧却仍在跑。旧源同步返回 running:false，直接兼容。
      let res = await querier({ async: true }).promise as ProbeStatus | null
      if (res?.async === true && res.running) {
        let polls = 0
        while (res?.running && polls < 150) {
          await new Promise<void>(resolve => setTimeout(resolve, 1000))
          if (isUnmountedRef.current) return
          polls++
          res = await querier({ statusOnly: true }).promise as ProbeStatus | null
        }
      }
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
      // R183-A2：源返回业务拒绝（如 source-not-probeable）时不弹「应用结果」确认——
      // 没探测到任何目标，apply 只会再触发一次完整探测/无意义操作。
      if (res && res.ok === false) {
        const reason = String(res.reason || res.code || 'UNKNOWN')
        setProbeInfo(`${name ?? id}: ${reason}`)
        setProbingId('')
        return
      }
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
        // R183-A2：apply 时带 reuseLast 复用刚拿到的探测结果，不重复跑一轮网络探测。
        const applied: any = await querier(id, { apply: true, reuseLast: true }).promise
        if (isUnmountedRef.current) return
        if (applied && applied.ok === false) {
          setProbeInfo(`${name ?? id}: ${String(applied.reason || applied.code || 'UNKNOWN')}`)
        } else {
          setProbeInfo(`${name ?? id}: ${applied?.outcome || outcome} · ${t('health_probe_apply_button')}`)
        }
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
      const nextEnabled = resolveToggleEnabled(item)
      const { promise } = querier(id, nextEnabled)
      await promise
      // 子源停用后清掉它名下全部旧 URL 缓存，避免再次命中停用子源的链。
      if (!nextEnabled) {
        await clearMusicUrlBySource(id).catch((e: unknown) => {
          logger.warn('Health', 'clearMusicUrlBySource failed: ' + String(e))
        })
      }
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
          <Text size={12} color={f.level === 'warn' ? theme['settings-warning-font'] : theme['settings-font-main']}>
            {localized.title}{f.samples?.length ? (expanded ? ' ▾' : ' ▸') : ''}
          </Text>
        </Pressable>
        <Text size={11} color={theme['settings-font-label']}>{localized.evidence}</Text>
        <Text size={11} color={theme['settings-font-label']}>{t('health_anomaly_suggestion')}: {localized.suggestion}</Text>
        {
          expanded && f.samples?.length ? (
            <View style={{ marginTop: 4 }}>
              {f.samples.map((sample, i) => (
                <Text key={i} size={10} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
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
    <SettingsTextScope>
    <Section title={t('setting_health')}>
      <SubTitle title={t('health_desc')}>
        <View style={styles.btnRow5}>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(loadHealth()) }} disabled={loading}>{loading ? t('health_loading') : t('health_refresh')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(runProbe()) }}>{t('health_probe')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(showConfig()) }}>{t('health_config_btn')}</Button>
          <Button style={styles.btnFlex} textSize={13} onPress={() => { ignored(exportDiagnosticsPackage()) }}>{t('health_export_diag')}</Button>
        </View>
        <View>
          <Text size={11} color={theme['settings-font-label']}>{t('health_export_hint')}</Text>
        </View>
        {
          probeInfo ? (
            <View style={styles.desc}>
              <Text size={12} color={theme['settings-font-label']}>{probeInfo}</Text>
            </View>
          ) : null
        }
        {
          error ? (
            <View style={styles.desc}>
              <Text size={13} color={theme['settings-font-label']}>{error}</Text>
            </View>
          ) : null
        }
        {
          // v8.0：平台级降级提示条
          degradedPlatforms.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              <Text size={12} color={theme['settings-warning-font']}>{t('health_platform_degraded', { platforms: degradedPlatforms.join(t('health_list_separator')) })}</Text>
              {fallbackPlatform ? <Text size={11} color={theme['settings-font-label']}>{t('health_platform_fallback', { platform: platformLabel(fallbackPlatform) })}</Text> : null}
            </View>
          ) : null
        }
        {
          // v10.6.1：平台风险提示（源快照 _platformRisk；不再只展示平台全挂提示）
          platformRisks.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              {platformRisks.map(([platform, risk]) => (
                <View key={platform}>
                  <Text size={12} color={theme['settings-warning-font']}>{t('health_platform_risk', { platform: platformLabel(platform), risk: risk.risk ?? '-' })}</Text>
                  {risk.reason ? <Text size={10} color={theme['settings-font-label']}>{risk.reason}</Text> : null}
                </View>
              ))}
            </View>
          ) : null
        }
        {
          // 趋势预警单一来源：直接展示本地诊断报告里的 trend_decline finding
          trendDeclineFindings.length ? (
            <View style={[styles.summary, { backgroundColor: theme['c-primary-background-active'] }]}>
              <Text size={12} color={theme['settings-warning-font']}>{t('health_declining')} {trendDeclineFindings.map(f => f.title).join(t('health_list_separator'))}</Text>
              <Text size={11} color={theme['settings-font-label']}>{t('health_decline_hint')}</Text>
            </View>
          ) : null
        }
        {
          diagView ? (
            <View style={[styles.diagnosticsBox, { borderColor: theme['c-border-background'] }]}>
              <Pressable onPress={() => { setDiagnosticsExpanded(v => !v) }} style={styles.diagHeader}>
                <View style={{ flex: 1 }}>
                  <Text size={12} style={{ fontWeight: 'bold' }}>{t('health_recent_anomaly')}</Text>
                  <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                    {diagView.stats.total
                      ? `${diagView.collapsed.ok}/${diagView.collapsed.total} · ${diagView.collapsed.rateText} · ${diagView.collapsed.findingCount}${t('health_diag_items')}`
                      : diagView.cacheHits.hasAny
                        ? t('health_diag_cache_collapsed', { n: diagView.cacheHits.h24 })
                        : t('health_diag_none')}
                  </Text>
                  <Text size={10} color={diagView.coverage.full ? theme['settings-success-font'] : theme['settings-warning-font']} style={{ marginTop: 2 }}>
                    {diagView.coverage.full
                      ? t('health_diag_coverage_full')
                      : t('health_diag_coverage_short', { span: diagView.coverage.span })}
                    {diagView.coverage.truncated ? ` · ${t('health_diag_truncated')}` : ''}
                  </Text>
                </View>
                <Text size={14} color={theme['settings-font-label']}>{diagnosticsExpanded ? '▾' : '▸'}</Text>
              </Pressable>
              {
                diagnosticsExpanded ? (
                  <View>
                    <View style={[styles.diagStats, { marginTop: 4 }]}>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['settings-font-label']}>{t('health_diag_h24')}</Text>
                        <Text size={18}>{diagView.stats.total}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['settings-font-label']}>{t('health_diag_ok')}</Text>
                        <Text size={18} color={theme['settings-success-font']}>{diagView.stats.ok}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['settings-font-label']}>{t('health_diag_failed')}</Text>
                        <Text size={18} color={theme['settings-danger-font']}>{diagView.stats.failed}</Text>
                      </View>
                      <View style={styles.diagStat}>
                        <Text size={10} color={theme['settings-font-label']}>{t('health_diag_rate')}</Text>
                        <Text size={18} color={diagView.stats.rateWarn ? theme['settings-danger-font'] : theme['settings-font-main']}>
                          {diagView.stats.rateText}
                        </Text>
                      </View>
                    </View>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 6 }}>
                      {diagView.h1.empty
                        ? t('health_diag_h1_none')
                        : t('health_diag_h1', { n: diagView.h1.total, ok: diagView.h1.ok })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_chain'), total: diagView.blocks.chain.h24.total, ok: diagView.blocks.chain.h24.ok, rate: diagView.blocks.chain.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_play'), total: diagView.blocks.play.h24.total, ok: diagView.blocks.play.h24.ok, rate: diagView.blocks.play.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_playback'), total: diagView.blocks.playback.h24.total, ok: diagView.blocks.playback.h24.ok, rate: diagView.blocks.playback.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_probe'), total: diagView.blocks.probe.h24.total, ok: diagView.blocks.probe.h24.ok, rate: diagView.blocks.probe.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_block', { label: t('health_diag_preload'), total: diagView.blocks.preload.h24.total, ok: diagView.blocks.preload.h24.ok, rate: diagView.blocks.preload.h24.rateText })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
                      {t('health_diag_cache_hits', { n: diagView.cacheHits.h24 })}
                    </Text>
                    <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 2 }}>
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
                        <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 8 }}>{t('health_diag_conclusions_disabled')}</Text>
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
                      <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 8 }}>{t('health_diag_none')}</Text>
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
              <Text size={12} color={theme['settings-font-label']}>{t('health_summary')}</Text>
              <View style={styles.summaryItems}>
                <Text size={12} color={theme['settings-success-font']}>● {summary.available}{t('health_main_available')}</Text>
                <Text size={12} color={theme['settings-warning-font']}>● {summary.degraded}{t('health_main_degraded')}</Text>
                <Text size={12} color={theme['settings-font-label']}>○ {summary.paused}{t('health_main_paused')}</Text>
                <Text size={12} color={theme['settings-font-label']}>○ {summary.off}{t('health_main_off')}</Text>
              </View>
            </View>
          ) : null
        }
        <HealthSourceTable
          items={items}
          snapshot={snapshot}
          theme={theme}
          t={t}
          tt={tt}
          sourceLabel={sourceLabel}
          platformLabel={platformLabel}
          boundSourceId={boundSourceId}
          togglingId={togglingId}
          expandedQuality={expandedQuality}
          setExpandedQuality={setExpandedQuality}
          probingId={probingId}
          probeOne={probeOne}
          retryQuality={retryQuality}
          toggleSource={toggleSource}
        />
        {
          snapshot && items.length ? (
            <View style={styles.desc}>
              <Text size={12} color={theme['settings-font-label']}>{t('health_footnote')}</Text>
            </View>
          ) : null
        }
        {
          snapshot && !items.length && !error ? (
            <View style={styles.desc}>
              <Text size={13} color={theme['settings-font-label']}>{t('health_no_source')}</Text>
            </View>
          ) : null
        }
        <HealthDigestBox
          digestToken={digestToken}
          setDigestTokenValue={setDigestTokenValue}
          digestBusy={digestBusy}
          digestStatus={digestStatus}
          saveDigestToken={saveDigestToken}
          pushDigestNow={pushDigestNow}
          clearDigestToken={clearDigestToken}
          t={t}
          theme={theme}
        />
      </SubTitle>
    </Section>
    </SettingsTextScope>

    <SurfaceTextTheme surface="content">
      <HealthConfigModal
        visible={showConfigModal}
        theme={contentTheme}
        t={t}
        tt={tt}
        error={error}
        configData={configData}
        configInputs={configInputs}
        setConfigInputs={setConfigInputs}
        configBools={configBools}
        setConfigBools={setConfigBools}
        configErrors={configErrors}
        setConfigErrors={setConfigErrors}
        configSecrets={configSecrets}
        setConfigSecrets={setConfigSecrets}
        secretDirty={secretDirty}
        setSecretDirty={setSecretDirty}
        configErrorText={configErrorText}
        onClose={() => { setShowConfigModal(false) }}
        onSave={() => { ignored(saveConfig()) }}
      />
    </SurfaceTextTheme>

    </ScrollView>
  )
})
