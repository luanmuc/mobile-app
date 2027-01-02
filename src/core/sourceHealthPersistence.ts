/**
 * P3：源健康元数据宿主侧持久化。
 *
 * 官方移动版自定义源没有 storage API，源脚本不能落盘；本模块只通过 AsyncStorage
 * 保存健康统计/熔断/档位短路/播放摘除元数据，绝不保存 success URL、歌名、歌手、账号。
 * P3-R：快照是全局元数据，统一写 canonical key，不再按平台复制全量副本。
 */
export const HEALTH_STATE_VERSION = 2
// 单一路径：只接受 v2；v1 合并态不再读取。
export const HEALTH_STATE_ACCEPTED_VERSIONS = [2]
export const HEALTH_STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const HEALTH_STATE_FUTURE_TOLERANCE_MS = 60 * 60 * 1000
export const HEALTH_STATE_MAX_BYTES = 256 * 1024
export const HEALTH_STATE_KEY_PREFIX = '@___SOURCE_HEALTH___'
// P3-R：健康快照是全局元数据，不再按平台复制 5 份；旧平台键只用于一次性迁移。
export const HEALTH_STATE_CANONICAL_KEY = `${HEALTH_STATE_KEY_PREFIX}global`
// F36/F57：用户控制独立 key，不绑 sourceVersion，也不随健康 TTL 一起丢。
export const HEALTH_CONTROL_VERSION = 2
export const HEALTH_CONTROL_KEY = '@___SOURCE_CONTROL___global'
export const HEALTH_CONTROL_MAX_BYTES = 64 * 1024
export const HEALTH_STATE_LEGACY_SOURCE_IDS = ['kw', 'wy', 'tx', 'mg', 'kg']

const QUALITIES = ['128k', '320k', 'flac', 'flac24bit']
// G5：不再维护 provider 固定名单。源脚本升级/增源后，快照键由源自身导出；
// 宿主只校验键名形态，调用方需要更强边界时可显式传 knownSourceIds。
const SOURCE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
const FORBIDDEN_KEY = /^(url|successurl|failcache|successcache|cache|songinfo|musicinfo|name|singer|account|cookie|token|headers|body)$/i

export interface HealthStorage {
  getData: <T = unknown>(key: string) => Promise<T | null>
  saveData: (key: string, value: any) => Promise<void>
  removeData: (key: string) => Promise<void>
}

export interface HealthStateSource {
  breaker: Record<string, unknown>
  byQuality: Record<string, { [key: string]: number | boolean | undefined, rateLimited?: boolean, rateLimitCount?: number, rateLimitUntil?: number }>
  playDead: { streak: number, deadline: number }
}
export interface HealthControlEntry {
  enabled: boolean
  manualOff?: boolean
  // v8.14：手动关闭时间，源侧 offAt 跨重启不丢；旧 v2 控制态缺省为 0。
  manualOffAt?: number
  autoOff?: boolean
  autoOffAt?: number
  autoOffReason?: string
}
export interface HealthControlState {
  v: number
  savedAt: number
  controls: Record<string, HealthControlEntry>
}
export interface HealthState {
  v: number
  sourceVersion: string
  savedAt: number
  sources: Record<string, HealthStateSource>
  qualityShortCircuit: Record<string, number>
  // 源 export 仍带 controls 供 App 拆分；写健康 key 前必须剥离。
  controls?: Record<string, HealthControlEntry>
}
export interface SanitizeResult {
  ok: boolean
  state?: HealthState
  reason?: string
}
export interface SourceHealthApi {
  restoreHealth?: (state: HealthState) => { promise: Promise<{ ok?: boolean, restored?: number, controlsRestored?: number, reason?: string }> }
  exportHealth?: () => { promise: Promise<HealthState> }
}
export interface RestoreResult {
  restored: number
  controlsRestored?: number
  reason?: string
}

const isPlainObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const findForbiddenKey = (value: unknown, path: string): string | null => {
  if (!isPlainObject(value)) return null
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEY.test(key)) return `${path}.${key}`
    const nested = findForbiddenKey(value[key], `${path}.${key}`)
    if (nested) return nested
  }
  return null
}

/** 解析 x.y.z 版本号；不可解析返回 null。 */
const parseSourceVersion = (version: string): number[] | null => {
  const parts = String(version).trim().split('.')
  if (parts.length !== 3) return null
  const nums = parts.map(p => Number(p))
  if (nums.some(n => !Number.isInteger(n) || n < 0)) return null
  return nums
}

/**
 * HC：旧版本数据（结构合法）必须可恢复，未来版本数据仍拒绝。
 *
 * 原来用 `input.sourceVersion === expectedVersion` 精确相等：音源每升一个版本，
 * 用户积累的熔断/短路/摘除记录就会被 readCanonical 物理删除，升级后已判定坏的源
 * 重新参与竞速。改为数值比较——旧版本接受、同版本接受、未来版本拒绝。
 * 返回 'older' | 'same' | 'newer' | 'unknown'。
 */
export const compareSourceVersion = (stateVersion: string, currentVersion: string): 'older' | 'same' | 'newer' | 'unknown' => {
  const a = parseSourceVersion(stateVersion)
  const b = parseSourceVersion(currentVersion)
  if (!a || !b) return 'unknown'
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? 'older' : 'newer'
  }
  return 'same'
}

/** 白名单校验；合法时返回原对象（不增删字段），非法时返回 reason。 */
export const sanitizeSourceHealthState = (input: unknown, opts: {
  sourceId?: string
  sourceVersion?: string
  knownSourceIds?: string[]
  now?: number
  maxBytes?: number
} = {}): SanitizeResult => {
  const now = opts.now ?? Date.now()
  if (!isPlainObject(input)) return { ok: false, reason: 'state 必须是对象' }
  if (!HEALTH_STATE_ACCEPTED_VERSIONS.includes(Number(input.v))) return { ok: false, reason: 'schema version 不符' }
  const expectedVersion = opts.sourceVersion
  if (typeof input.sourceVersion !== 'string' || !input.sourceVersion) return { ok: false, reason: 'sourceVersion 非法' }
  if (expectedVersion !== undefined) {
    const relation = compareSourceVersion(input.sourceVersion, expectedVersion)
    // 旧版本可恢复（跨音源升级保留熔断/短路），同版本可恢复；未来版本与非法版本号仍拒绝。
    if (relation === 'newer') return { ok: false, reason: 'sourceVersion 不符（快照来自更新的音源版本）' }
    if (relation === 'unknown') return { ok: false, reason: 'sourceVersion 非法' }
  }
  if (!isFiniteNumber(input.savedAt)) return { ok: false, reason: 'savedAt 非法' }
  const age = now - input.savedAt
  if (age < -HEALTH_STATE_FUTURE_TOLERANCE_MS || age > HEALTH_STATE_TTL_MS) return { ok: false, reason: 'savedAt 超出 TTL' }
  const maxBytes = opts.maxBytes ?? HEALTH_STATE_MAX_BYTES
  if (JSON.stringify(input).length > maxBytes) return { ok: false, reason: 'state 超过容量上限' }
  const forbidden = findForbiddenKey(input, 'state')
  if (forbidden) return { ok: false, reason: `禁止字段 ${forbidden}` }
  if (!isPlainObject(input.sources) || !Object.keys(input.sources).length) return { ok: false, reason: 'sources 为空或非法' }
  // 注意：state.sources 的键是源脚本内部 provider id（suyinKuwo 等），
  // 而 App 侧保存槽位用的是平台 id（kw/wy/tx/mg/kg）。两者不是同一命名空间，
  // 不能要求 state.sources[opts.sourceId] 存在，否则真实 App 的 kw/wy 槽位永远存不进去。
  const allowed = opts.knownSourceIds ? new Set(opts.knownSourceIds) : null
  const qualityShortCircuit = input.qualityShortCircuit === undefined ? {} : input.qualityShortCircuit
  if (!isPlainObject(qualityShortCircuit)) return { ok: false, reason: 'qualityShortCircuit 非法' }
  for (const [key, at] of Object.entries(qualityShortCircuit)) {
    const [id, quality] = String(key).split(':')
    if (!SOURCE_ID_PATTERN.test(id)) return { ok: false, reason: `qualityShortCircuit.${key} 非法` }
    if (allowed && !allowed.has(id)) return { ok: false, reason: `qualityShortCircuit.${key} 非法` }
    if (!QUALITIES.includes(quality)) return { ok: false, reason: `qualityShortCircuit.${key} 非法` }
    if (!isFiniteNumber(at) || at <= 0) return { ok: false, reason: `qualityShortCircuit.${key} 非法` }
  }
  for (const [id, item] of Object.entries(input.sources)) {
    if (!SOURCE_ID_PATTERN.test(id)) return { ok: false, reason: `源 ID 非法 ${id}` }
    if (allowed && !allowed.has(id)) return { ok: false, reason: `未知源 ${id}` }
    if (!isPlainObject(item) || !isPlainObject(item.breaker)) return { ok: false, reason: `${id}.breaker 非法` }
    if (!isPlainObject(item.byQuality)) return { ok: false, reason: `${id}.byQuality 非法` }
    if (!isPlainObject(item.playDead)) return { ok: false, reason: `${id}.playDead 非法` }
    for (const [quality, q] of Object.entries(item.byQuality)) {
      if (!QUALITIES.includes(quality) || !isPlainObject(q)) return { ok: false, reason: `${id}.byQuality.${quality} 非法` }
      if (q.rateLimited !== undefined && typeof q.rateLimited !== 'boolean') return { ok: false, reason: `${id}.byQuality.${quality}.rateLimited 非法` }
      if (q.rateLimitCount !== undefined && (!isFiniteNumber(q.rateLimitCount) || q.rateLimitCount < 0)) return { ok: false, reason: `${id}.byQuality.${quality}.rateLimitCount 非法` }
      if (q.rateLimitUntil !== undefined && (!isFiniteNumber(q.rateLimitUntil) || q.rateLimitUntil < 0)) return { ok: false, reason: `${id}.byQuality.${quality}.rateLimitUntil 非法` }
    }
  }
  return { ok: true, state: input as HealthState }
}

/**
 * L0 控制态校验：用户意图是持久配置，不是健康快照。
 * 只拒绝未来时间，不设 7 天 TTL；sourceVersion 不参与校验。
 */
export const sanitizeSourceHealthControls = (input: unknown, opts: { now?: number, maxBytes?: number } = {}): { ok: boolean, state?: HealthControlState, reason?: string } => {
  const now = opts.now ?? Date.now()
  if (!isPlainObject(input)) return { ok: false, reason: 'control 必须是对象' }
  if (input.v !== HEALTH_CONTROL_VERSION) return { ok: false, reason: 'control version 不符' }
  if (!isFiniteNumber(input.savedAt)) return { ok: false, reason: 'control savedAt 非法' }
  const age = now - input.savedAt
  if (age < -HEALTH_STATE_FUTURE_TOLERANCE_MS) return { ok: false, reason: 'control savedAt 在未来' }
  if (JSON.stringify(input).length > (opts.maxBytes ?? HEALTH_CONTROL_MAX_BYTES)) return { ok: false, reason: 'control 超过容量上限' }
  if (!isPlainObject(input.controls)) return { ok: false, reason: 'controls 非法' }
  const forbidden = findForbiddenKey(input, 'control')
  if (forbidden) return { ok: false, reason: `禁止字段 ${forbidden}` }
  const count = Object.keys(input.controls).length
  if (!count) return { ok: false, reason: 'controls 为空' }
  for (const [id, c] of Object.entries(input.controls)) {
    if (!SOURCE_ID_PATTERN.test(id)) return { ok: false, reason: `control 源 ID 非法 ${id}` }
    if (!isPlainObject(c) || typeof c.enabled !== 'boolean') return { ok: false, reason: `controls.${id}.enabled 非法` }
    if (c.manualOff !== undefined && typeof c.manualOff !== 'boolean') return { ok: false, reason: `controls.${id}.manualOff 非法` }
    if (c.manualOffAt !== undefined && (!isFiniteNumber(c.manualOffAt) || c.manualOffAt < 0)) return { ok: false, reason: `controls.${id}.manualOffAt 非法` }
    if (c.autoOff !== undefined && typeof c.autoOff !== 'boolean') return { ok: false, reason: `controls.${id}.autoOff 非法` }
    if (c.autoOffAt !== undefined && (!isFiniteNumber(c.autoOffAt) || c.autoOffAt < 0)) return { ok: false, reason: `controls.${id}.autoOffAt 非法` }
    if (c.autoOffReason !== undefined && c.autoOffReason !== null && typeof c.autoOffReason !== 'string') return { ok: false, reason: `controls.${id}.autoOffReason 非法` }
  }
  return { ok: true, state: input as HealthControlState }
}

export const sourceHealthStateKey = (sourceId: string) => `${HEALTH_STATE_KEY_PREFIX}${sourceId}`

const stateFingerprint = (state: HealthState): string => {
  const copy: any = { ...state }
  delete copy.savedAt
  return JSON.stringify(copy)
}
const canonicalWriteCache = new WeakMap<object, { fingerprint: string, savedAt: number }>()
const controlWriteCache = new WeakMap<object, { fingerprint: string, savedAt: number }>()
const CANONICAL_REFRESH_MS = 60 * 60 * 1000

const removeLegacyKeys = async(storage: HealthStorage): Promise<void> => {
  for (const id of HEALTH_STATE_LEGACY_SOURCE_IDS) {
    try { await storage.removeData(sourceHealthStateKey(id)) } catch (e) { /* 迁移清理失败不阻断 */ }
  }
}

// R183-A6：返回「是否曾存在 canonical」——canonical 存在但被拒（未来版本/TTL/损坏）时，
// 它是唯一权威快照，不允许再回退到旧平台键把已被取代的旧状态复活。
const readCanonical = async(storage: HealthStorage, sourceVersion: string, now: number): Promise<{ state: HealthState | null, present: boolean }> => {
  let raw: unknown = null
  try { raw = await storage.getData<HealthState>(HEALTH_STATE_CANONICAL_KEY) } catch (e) { return { state: null, present: false } }
  if (raw === null || raw === undefined) return { state: null, present: false }
  const result = sanitizeSourceHealthState(raw, { sourceVersion, now })
  if (result.ok) return { state: result.state!, present: true }
  try { await storage.removeData(HEALTH_STATE_CANONICAL_KEY) } catch (e) { /* 忽略清理失败；下次读仍按 present 拒绝，不回退 */ }
  return { state: null, present: true }
}

export const readSourceHealthControls = async(storage: HealthStorage, now = Date.now()): Promise<HealthControlState | null> => {
  let raw: unknown = null
  try { raw = await storage.getData<HealthControlState>(HEALTH_CONTROL_KEY) } catch (e) { return null }
  const result = sanitizeSourceHealthControls(raw, { now })
  if (result.ok) return result.state!
  if (raw !== null && raw !== undefined) {
    try { await storage.removeData(HEALTH_CONTROL_KEY) } catch (e) { /* 忽略清理失败 */ }
  }
  return null
}

export const writeSourceHealthControls = async(storage: HealthStorage, state: HealthControlState, now = Date.now()): Promise<boolean> => {
  const result = sanitizeSourceHealthControls(state, { now })
  if (!result.ok) return false
  const fingerprint = JSON.stringify({ ...state, savedAt: 0 })
  const cached = controlWriteCache.get(storage)
  if (cached && fingerprint === cached.fingerprint && now - cached.savedAt < CANONICAL_REFRESH_MS) return true
  try {
    await storage.saveData(HEALTH_CONTROL_KEY, state)
    controlWriteCache.set(storage, { fingerprint, savedAt: now })
    return true
  } catch (e) { return false }
}

export const readSourceHealthState = async(storage: HealthStorage, sourceId: string, sourceVersion: string, now = Date.now()): Promise<HealthState | null> => {
  const canonical = await readCanonical(storage, sourceVersion, now)
  if (canonical.state) return canonical.state
  if (canonical.present) {
    // 旧平台键已被 canonical 取代：canonical 被拒时一并清理（含当前 sourceId 的旧键），
    // 避免下次 canonical 已删后回退复活已被取代的旧状态。
    try { await storage.removeData(sourceHealthStateKey(sourceId)) } catch (e) { /* 忽略清理失败 */ }
    try { await removeLegacyKeys(storage) } catch (e) { /* 忽略清理失败 */ }
    return null
  }
  const key = sourceHealthStateKey(sourceId)
  let raw: unknown = null
  try {
    raw = await storage.getData<HealthState>(key)
  } catch (e) {
    return null
  }
  const result = sanitizeSourceHealthState(raw, { sourceVersion, now })
  if (result.ok) {
    // 旧平台键一次性提升为 canonical；只有写成功后才删除旧键，失败则保留可重试。
    try {
      await storage.saveData(HEALTH_STATE_CANONICAL_KEY, result.state!)
      canonicalWriteCache.set(storage, { fingerprint: stateFingerprint(result.state!), savedAt: now })
      await removeLegacyKeys(storage)
    } catch (e) { /* 迁移失败：本次仍返回内存态，下次再试 */ }
    return result.state!
  }
  if (raw !== null && raw !== undefined) {
    try { await storage.removeData(key) } catch (e) { /* 忽略删除失败，下一次读仍会拒绝 */ }
  }
  return null
}

export const writeSourceHealthState = async(storage: HealthStorage, sourceId: string, state: HealthState, now = Date.now()): Promise<boolean> => {
  const result = sanitizeSourceHealthState(state, { now })
  if (!result.ok) return false
  const fingerprint = stateFingerprint(state)
  const cached = canonicalWriteCache.get(storage)
  if (cached && fingerprint === cached.fingerprint && now - cached.savedAt < CANONICAL_REFRESH_MS) return true
  try {
    await storage.saveData(HEALTH_STATE_CANONICAL_KEY, state)
    canonicalWriteCache.set(storage, { fingerprint, savedAt: now })
    await removeLegacyKeys(storage)
    return true
  } catch (e) {
    return false
  }
}

export const restoreSourceHealth = async(
  apis: Record<string, SourceHealthApi>,
  sourceId: string,
  sourceVersion: string,
  storage: HealthStorage,
  now = Date.now(),
): Promise<RestoreResult> => {
  const api = apis[sourceId]?.restoreHealth
  if (typeof api !== 'function') return { restored: 0, reason: 'no-action' }
  const control = await readSourceHealthControls(storage, now)
  let controlsRestored = 0
  if (control) {
    // F57：控制态单独恢复，sourceVersion 不匹配也不丢用户意图。
    const controlState = { v: HEALTH_CONTROL_VERSION, sourceVersion, savedAt: control.savedAt, sources: {}, qualityShortCircuit: {}, controls: control.controls }
    try {
      const res = await api(controlState).promise
      if (res && res.ok) controlsRestored = res.controlsRestored ?? Object.keys(control.controls).length
    } catch (e) { /* 控制恢复失败不阻断健康恢复 */ }
  }
  const state = await readSourceHealthState(storage, sourceId, sourceVersion, now)
  if (!state) return { restored: 0, controlsRestored, reason: control ? undefined : 'no-state' }
  // HC：快照可能来自更旧的音源版本；交给源前统一标记为当前版本，
  // 否则源侧白名单会成为第二道误拦（旧版本数据在源侧被再次拒绝）。
  const health = { ...state, sourceVersion }
  // 单一路径：健康态永不携带 controls，控制意图只从独立 control key 恢复。
  // G-A07：`controls` 在类型上是必需属性，TS 不允许 delete 必需成员；用 `Partial` 收窄表达「删除可选化」，
  // 比 `as any` 精确（其余字段仍受校验）
  delete (health as Partial<typeof health>).controls
  try {
    const res = await api(health).promise
    if (res && res.ok) return { restored: res.restored ?? 1, controlsRestored }
    return { restored: 0, controlsRestored, reason: res?.reason ?? 'restore-rejected' }
  } catch (e: any) {
    return { restored: 0, controlsRestored, reason: String(e?.message || e) }
  }
}

export const saveSourceHealth = async(
  apis: Record<string, SourceHealthApi>,
  sourceId: string,
  storage: HealthStorage,
  now = Date.now(),
): Promise<boolean> => {
  const api = apis[sourceId]?.exportHealth
  if (typeof api !== 'function') return false
  try {
    const state = await api().promise
    const controls = state?.controls ? { v: HEALTH_CONTROL_VERSION, savedAt: state.savedAt, controls: state.controls } : null
    const health = { ...state }
    // G-A07：同 L319，用 `Partial` 收窄而非 `as any`
    delete (health as Partial<typeof health>).controls
    const healthOk = await writeSourceHealthState(storage, sourceId, health, now)
    const controlOk = controls ? await writeSourceHealthControls(storage, controls, now) : true
    return healthOk && controlOk
  } catch (e) {
    return false
  }
}

// G5：生产路径不再导出固定 provider 名单/版本；源快照自带 sourceVersion，
// 源 ID 由源自身导出的 sources 键决定，宿主只做键名形态校验。
