import type { Dispatch, SetStateAction } from 'react'
import { View, Pressable } from 'react-native'
import Text from '@/components/common/Text'
import { classifyHealthMainState, getBlockedPlatforms, hasHealthSample, buildQualityMatrixRows } from '@/core/healthStatus'
import { styles } from './styles'
import type { HealthItem, HealthSnapshot } from './types'

interface HealthSourceTableProps {
  items: HealthItem[]
  snapshot: HealthSnapshot | null
  theme: LX.ActiveTheme
  t: (key: any, params?: any) => string
  tt: (key: string) => string
  sourceLabel: (id: string, fallback?: string) => string
  platformLabel: (id: string) => string
  boundSourceId: (item: HealthItem) => string
  togglingId: string
  expandedQuality: string | null
  setExpandedQuality: Dispatch<SetStateAction<string | null>>
  probingId: string
  probeOne: (id: string, name?: string, platforms?: string[]) => Promise<void> | void
  retryQuality: (item: HealthItem, id: string, quality: string) => Promise<void> | void
  toggleSource: (item: HealthItem, id: string) => Promise<void> | void
}

export default function HealthSourceTable(props: HealthSourceTableProps) {
  const { items, snapshot, theme, t, tt, sourceLabel, platformLabel, boundSourceId, togglingId, expandedQuality, setExpandedQuality, probingId, probeOne, retryQuality, toggleSource } = props
  if (!snapshot || !items.length) return null
  const hasSample = hasHealthSample
  return (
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
                  const id = item.id && item.id.length > 0 ? item.id : item.name
                  const sampled = hasSample(item)
                  const rateText = item.successRate == null ? '-' : `${(item.successRate * 100).toFixed(0)}%`
                  const timeText = item.avgTime == null ? '-' : `${Math.round(item.avgTime)}ms`
                  const status = classifyHealthMainState(item, sampled)
                  const stateText = tt(status.key)
                  // reason 本地化展示；原始技术码保留在无障碍标签/诊断包，排障时可追溯。
                  // R183-A7：tt 对缺失 key 可能返回空串或原 key，必须显式判定后再回落原始 code。
                  const reasonKey = `health_reason_${status.reason}`
                  const reasonTranslated = tt(reasonKey)
                  const reasonText = reasonTranslated && reasonTranslated !== reasonKey ? reasonTranslated : status.reason
                  const shortQualities = item.qualityShortCircuit
                    ? Object.entries(item.qualityShortCircuit).filter(([, v]) => v).map(([q]) => q.toUpperCase())
                    : []
                  const blockedPlatforms = getBlockedPlatforms(item)
                  const stateColor = status.tone === 'ok' ? theme['settings-success-font']
                    : status.tone === 'warn' ? theme['settings-warning-font']
                      : status.tone === 'bad' ? theme['settings-danger-font']
                        : theme['settings-font-label']
                  // 健康分 10 分制（音源 v7.0 起快照 ×10）：一位小数；阈值 ≥3 绿 / ≥−5 默认 / <−5 红
                  const scoreText = !sampled ? '-' : item.healthScore.toFixed(1)
                  const scoreColor = !sampled ? theme['settings-font-label']
                    : item.healthScore >= 3 ? theme['settings-success-font'] : item.healthScore >= -5 ? theme['settings-font-main'] : theme['settings-danger-font']
                  const rateColor = !sampled || item.successRate == null ? theme['settings-font-label']
                    : item.successRate >= 0.6 ? theme['settings-font-main'] : theme['settings-danger-font']
                  return (
                    <View key={id}>
                    <View style={[styles.row, { borderBottomColor: theme['c-border-background'] }]}>
                      <View style={styles.colName}>
                        <Text numberOfLines={1} size={12} color={item.enabled ? theme['settings-font-main'] : theme['settings-font-label']}>{sourceLabel(id, item.name)}</Text>
                        <Text size={9} color={theme['settings-font-label']} onPress={() => { void probeOne(id, item.name, item.platforms) }}>{probingId === id ? '…' : t('health_probe_one')}</Text>
                        {item.enabled && Number(item.probeEtaMs) > 0
                          ? <Text size={8} color={theme['settings-font-label']}>{t('health_probe_eta', { m: Math.max(1, Math.ceil(Number(item.probeEtaMs) / 60000)) })}</Text>
                          : null}
                        {shortQualities.length
                          ? <Text size={9} color={theme['settings-warning-font']}>{t('health_quality_short_circuit', { q: shortQualities.join('/') })}</Text>
                          : null}
                        {blockedPlatforms.length
                          ? <Text size={9} color={theme['settings-warning-font']}>{t('health_platform_limited', {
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
                                  <Text size={9} color={theme['settings-accent-font']}>{t('health_quality_retry_probe_quality', { q })}</Text>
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
                      <Text size={12} style={styles.colSmall} color={sampled ? theme['settings-font-main'] : theme['settings-font-label']}>{timeText}</Text>
                      <View style={styles.colSmall}>
                        <View
                          style={[styles.stateChip, { borderColor: stateColor, opacity: togglingId === id ? 0.5 : 1 }]}
                          onTouchEnd={() => { void toggleSource(item, id) }}
                        >
                          <Text size={10} color={stateColor}>{togglingId === id ? '…' : stateText}</Text>
                        </View>
                        <Text size={8} color={theme['settings-font-label']} numberOfLines={1} accessibilityLabel={`${reasonText} (${status.reason})`}>{reasonText}</Text>
                      </View>
                      <Text size={12} style={styles.colSmall} color={scoreColor}>{scoreText}</Text>
                    </View>
                    {
                      expandedQuality === id ? (
                        <View style={styles.qualityMatrix}>
                          <Text size={9} color={theme['settings-font-label']}>{t('health_quality_matrix_tip')}{boundSourceId(item) ? ` · ${t('health_source_binding', { id: boundSourceId(item) })}` : ''}</Text>
                          <View style={styles.qualityMatrixRows}>
                            {
                              buildQualityMatrixRows(item).map(q => {
                                const tone = q.rateLimited || q.state === 'open' ? theme['settings-danger-font']
                                  : q.state === 'half-open' ? theme['settings-warning-font']
                                    : q.hasSample ? theme['settings-font-main'] : theme['settings-font-label']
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
  )
}
