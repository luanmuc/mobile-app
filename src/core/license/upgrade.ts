/**
 * 按激活码/设备控制 App 升级推送
 *
 * 签名清单 licensing/upgrades.json 由发布者私钥签发（公钥内置 App），语义固定为：
 * - 默认所有设备都不能自动收到升级（defaultAllow 必须为 false）；
 * - 只有显式加入「默认列表」（全局 allowLicenses/allowDevices）的授权才可收到升级；
 * - 单版本可用 releases[].allow* 追加临时授权，用 releases[].deny* 单独屏蔽（deny 优先）；
 * - 未激活、已吊销、已过期设备一律不允许升级。
 *
 * 拉取失败/验签失败/seq 回滚时沿用本地已验签缓存；无缓存则按默认拒绝处理。
 */
import { getData, saveData } from '@/plugins/storage'
import { logger } from '@/utils/logger'

import { LICENSE_PUBLIC_KEY_HEX, UPGRADE_LIST_URL } from './pubkey'
import { getLicenseStatus } from './index'
import {
  evaluateUpgradePolicy,
  parseUpgradePolicy,
  shouldApplyRevoke,
  type UpgradeEvaluation,
  type UpgradePolicyList,
} from './verify'

export type { UpgradePolicyList, UpgradeReleasePolicy } from './verify'

const UPGRADE_KEY = '@license_upgrade_policy_v1'

interface UpgradeCache {
  list: UpgradePolicyList | null
  checkedAt: number
}

const cache: { value: UpgradeCache | undefined } = { value: undefined }

const readUpgradeCache = async(): Promise<UpgradeCache> => {
  if (cache.value) return cache.value
  const raw = await getData<UpgradeCache>(UPGRADE_KEY)
  cache.value = { list: raw?.list ?? null, checkedAt: raw?.checkedAt ?? 0 }
  return cache.value
}

/** 拉取并验签升级策略清单；网络失败/验签失败保持本地缓存不动（离线沿用已验签策略） */
export const refreshUpgradePolicy = async(): Promise<boolean> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => { controller.abort() }, 8000) : null
  const init: RequestInit = { headers: { 'Cache-Control': 'no-cache' } }
  if (controller) init.signal = controller.signal
  try {
    const res = await fetch(UPGRADE_LIST_URL, init)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.text()).trim()
    if (!body) throw new Error('empty body')

    const { list, error } = await parseUpgradePolicy(body, LICENSE_PUBLIC_KEY_HEX)
    if (!list) throw new Error(error ?? 'invalid upgrade policy')

    const local = await readUpgradeCache()
    const localSeq = local.list?.seq ?? -1
    if (!shouldApplyRevoke(localSeq, list.seq)) {
      logger.warn('license', `升级策略 seq 回滚（本地 ${localSeq} > 远端 ${list.seq}），忽略`)
      return false
    }

    const next: UpgradeCache = list.seq === localSeq && local.list
      ? { list: local.list, checkedAt: Date.now() }
      : { list, checkedAt: Date.now() }
    await saveData(UPGRADE_KEY, next)
    cache.value = next
    if (list.seq === localSeq && local.list) {
      logger.info('license', `升级策略已校验（seq 未变）seq=${list.seq}`)
    } else {
      logger.info('license', `升级策略已更新 seq=${list.seq} 默认列表 ${list.allowLicenses.length + list.allowDevices.length} 项`)
    }
    return true
  } catch (e) {
    logger.warn('license', `升级策略拉取失败（沿用本地缓存）: ${(e as Error)?.message ?? e}`)
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export type UpgradeGateDecision = UpgradeEvaluation['policy'] | 'not_activated'

export interface UpgradeGateResult {
  allowed: boolean
  policy: UpgradeGateDecision
}

/** 当前设备是否有权收到指定版本的升级 */
export const isUpgradeAllowed = async(version: string): Promise<UpgradeGateResult> => {
  try {
    const status = await getLicenseStatus()
    if (!status.activated || !status.payload?.id) return { allowed: false, policy: 'not_activated' }
    const { list } = await readUpgradeCache()
    const result = evaluateUpgradePolicy(list, version, {
      licenseId: status.payload.id,
      deviceCode: status.deviceCode,
    })
    return { allowed: result.allowed, policy: result.policy }
  } catch (e) {
    logger.warn('license', `升级授权判定异常（按拒绝处理）: ${(e as Error)?.message ?? e}`)
    return { allowed: false, policy: 'default_deny' }
  }
}

/** 读取当前已缓存的升级策略（供调试/测试使用） */
export const getCachedUpgradePolicy = async(): Promise<UpgradePolicyList | null> => {
  return (await readUpgradeCache()).list
}
