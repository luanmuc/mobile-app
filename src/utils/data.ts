import { getData, saveData, getAllKeys, removeDataMultiple, saveDataMultiple, removeData, getDataMultiple } from '@/plugins/storage'
import { DEFAULT_SETTING, LEGACY_DEFAULT_LIST_ID, LIST_IDS, storageDataPrefix, type NAV_ID_Type } from '@/config/constant'
import { throttle } from './common'
import { buildOverwrittenApiInfo } from '@/core/init/userApi/builtinSource'
import { readSourceHealthControls } from '@/core/sourceHealthPersistence'
// import { gzip, ungzip } from '@/utils/nativeModules/gzip'
// import { readFile, writeFile, temporaryDirectoryPath, unlink } from '@/utils/fs'
// import { isNotificationsEnabled, openNotificationPermissionActivity, shareText } from '@/utils/nativeModules/utils'
// import { i18n } from '@/plugins/i18n'
// import musicSdk from '@/utils/musicSdk'

const fontSizeKey = storageDataPrefix.fontSize
const themeKey = storageDataPrefix.theme
const playInfoStorageKey = storageDataPrefix.playInfo
const userListKey = storageDataPrefix.userList
const viewPrevStateKey = storageDataPrefix.viewPrevState
const listScrollPositionKey = storageDataPrefix.listScrollPosition
const listUpdateInfoKey = storageDataPrefix.listUpdateInfo
const ignoreVersionKey = storageDataPrefix.ignoreVersion
const ignoreVersionFailTipTimeKey = storageDataPrefix.ignoreVersionFailTipTimeKey
const officialVersionShownPrefix = storageDataPrefix.officialVersionShown
const searchSettingKey = storageDataPrefix.searchSetting
const searchHistoryListKey = storageDataPrefix.searchHistoryList
const songListSettingKey = storageDataPrefix.songListSetting
const leaderboardSettingKey = storageDataPrefix.leaderboardSetting
const listPrevSelectIdKey = storageDataPrefix.listPrevSelectId
const listPrefix = storageDataPrefix.list
const dislikeListPrefix = storageDataPrefix.dislikeList
const userApiPrefix = storageDataPrefix.userApi
const openStoragePathPrefix = storageDataPrefix.openStoragePath
const selectedManagedFolderPrefix = storageDataPrefix.selectedManagedFolder

// const loveListKey = listPrefix + 'love'

let listPosition: LX.List.ListPositionInfo
let listPrevSelectId: string
let listUpdateInfo: LX.List.ListUpdateInfo

let searchSetting: typeof DEFAULT_SETTING['search']
let songListSetting: typeof DEFAULT_SETTING['songList']
let leaderboardSetting: typeof DEFAULT_SETTING['leaderboard']
let searchHistoryList: string[]

const saveListPositionThrottle = throttle(() => {
  void saveData(listScrollPositionKey, listPosition)
}, 1000)
const saveSearchSettingThrottle = throttle(() => {
  void saveData(searchSettingKey, searchSetting)
}, 1000)
const saveSearchHistoryThrottle = throttle(() => {
  void saveData(searchHistoryListKey, searchHistoryList)
}, 1000)
const saveSongListSettingThrottle = throttle(() => {
  void saveData(songListSettingKey, songListSetting)
}, 1000)
const saveLeaderboardSettingThrottle = throttle(() => {
  void saveData(leaderboardSettingKey, leaderboardSetting)
}, 1000)
const saveViewPrevStateThrottle = throttle((state) => {
  void saveData(viewPrevStateKey, state)
}, 1000)

export const getFontSize = async() => (await getData<number>(fontSizeKey) ?? 1)
export const saveFontSize = async(size: number) => {
  await saveData(fontSizeKey, size)
}

export const getUserTheme = async() => (await getData<LX.Theme[]>(themeKey) ?? [])
export const saveUserTheme = async(themes: LX.Theme[]) => {
  await saveData(themeKey, themes)
}


const initPosition = async() => {
  // eslint-disable-next-line require-atomic-updates
  listPosition ??= await getData(listScrollPositionKey) ?? {}
}
export const getListPosition = async(id: string): Promise<number> => {
  await initPosition()
  return listPosition[id] ?? 0
}
export const saveListPosition = async(id: string, position?: number) => {
  await initPosition()
  listPosition[id] = position ?? 0
  saveListPositionThrottle()
}
export const removeListPosition = async(id: string) => {
  await initPosition()
  delete listPosition[id]
  saveListPositionThrottle()
}
export const overwriteListPosition = async(ids: string[]) => {
  await initPosition()
  const removedIds = []
  for (const id of Object.keys(listPosition)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listPosition[id]
  saveListPositionThrottle()
}

const saveListPrevSelectIdThrottle = throttle(() => {
  void saveData(listPrevSelectIdKey, listPrevSelectId)
}, 200)
export const getListPrevSelectId = async() => {
  // eslint-disable-next-line require-atomic-updates
  listPrevSelectId ??= (await getData<string>(listPrevSelectIdKey)) ?? LIST_IDS.LOVE
  // 定制：试听列表（default）已下线，旧版上次停留为 default 时归到「我的收藏」（love）
  return listPrevSelectId == LEGACY_DEFAULT_LIST_ID ? LIST_IDS.LOVE : (listPrevSelectId || LIST_IDS.LOVE)
}
export const saveListPrevSelectId = (id: string) => {
  listPrevSelectId = id
  saveListPrevSelectIdThrottle()
}

const saveListUpdateInfoThrottle = throttle(() => {
  void saveData(listUpdateInfoKey, listUpdateInfo)
}, 1000)

const initListUpdateInfo = async() => {
  // eslint-disable-next-line require-atomic-updates
  listUpdateInfo ??= await getData(listUpdateInfoKey) ?? {}
}
export const getListUpdateInfo = async() => {
  await initListUpdateInfo()
  return listUpdateInfo
}
export const saveListUpdateInfo = async(info: LX.List.ListUpdateInfo) => {
  await initListUpdateInfo()
  listUpdateInfo = info
  saveListUpdateInfoThrottle()
}
export const setListAutoUpdate = async(id: string, enable: boolean) => {
  await initListUpdateInfo()
  const targetInfo = listUpdateInfo[id] ?? { updateTime: 0, isAutoUpdate: false }
  targetInfo.isAutoUpdate = enable
  listUpdateInfo[id] = targetInfo
  saveListUpdateInfoThrottle()
}
export const setListUpdateTime = async(id: string, time: number) => {
  await initListUpdateInfo()
  const targetInfo = listUpdateInfo[id] ?? { updateTime: 0, isAutoUpdate: false }
  targetInfo.updateTime = time
  listUpdateInfo[id] = targetInfo
  saveListUpdateInfoThrottle()
}
// export const setListUpdateInfo = (id, { updateTime, isAutoUpdate }) => {
//   listUpdateInfo[id] = { updateTime, isAutoUpdate }
//   saveListUpdateInfo()
// }
export const removeListUpdateInfo = async(id: string) => {
  await initListUpdateInfo()
  delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}
export const overwriteListUpdateInfo = async(ids: string[]) => {
  await initListUpdateInfo()
  const removedIds = []
  for (const id of Object.keys(listUpdateInfo)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}

let ignoreVersion: string | null
export const saveIgnoreVersion = (version: string | null) => {
  ignoreVersion = version
  if (version == null) {
    void removeData(ignoreVersionKey)
  } else {
    void saveData(ignoreVersionKey, version)
  }
}
// 获取忽略更新的版本号
export const getIgnoreVersion = async() => {
  // eslint-disable-next-line require-atomic-updates
  if (ignoreVersion === undefined) ignoreVersion = (await getData<string | null>(ignoreVersionKey)) ?? null
  return ignoreVersion
}

let ignoreVersionFailTipTime: number | null
export const saveIgnoreVersionFailTipTime = (time: number | null) => {
  ignoreVersionFailTipTime = time
  if (time == null) {
    void removeData(ignoreVersionFailTipTimeKey)
  } else {
    void saveData(ignoreVersionFailTipTimeKey, time)
  }
}
// 获取忽略更新的版本号
export const getIgnoreVersionFailTipTime = async() => {
  // eslint-disable-next-line require-atomic-updates
  if (ignoreVersionFailTipTime === undefined) ignoreVersionFailTipTime = (await getData<number | null>(ignoreVersionFailTipTimeKey))
  return ignoreVersionFailTipTime ?? 0
}

// 官方上游版本提醒去重：已弹过提示的官方版本号（同一官方版本只提醒一次，官方再出新版本才再提醒）
let officialVersionShown: string | null
export const saveOfficialVersionShown = (version: string | null) => {
  officialVersionShown = version
  if (version == null) {
    void removeData(officialVersionShownPrefix)
  } else {
    void saveData(officialVersionShownPrefix, version)
  }
}
// 获取已提醒过的官方版本号
export const getOfficialVersionShown = async() => {
  // eslint-disable-next-line require-atomic-updates
  if (officialVersionShown === undefined) officialVersionShown = (await getData<string | null>(officialVersionShownPrefix)) ?? null
  return officialVersionShown
}

let openStoragePath: string | null = ''
export const saveOpenStoragePath = async(path: string) => {
  if (path) {
    openStoragePath = path
    await saveData(openStoragePathPrefix, path)
  } else {
    if (!openStoragePath) return
    openStoragePath = null
    await removeData(openStoragePathPrefix)
  }
}
// 获取上次打开的存储路径
export const getOpenStoragePath = async() => {
  if (openStoragePath === '') {
    // eslint-disable-next-line require-atomic-updates
    openStoragePath = await getData<string | null>(openStoragePathPrefix)
  }
  return openStoragePath
}

export const getSearchSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  searchSetting ??= await getData(searchSettingKey) ?? { ...DEFAULT_SETTING.search }
  return { ...searchSetting }
}
export const saveSearchSetting = async(setting: Partial<typeof DEFAULT_SETTING['search']>) => {
  if (!searchSetting) await getSearchSetting()
  let requiredSave = false
  if (setting.source && searchSetting.source != setting.source) requiredSave = true
  if (setting.type && searchSetting.type != setting.type) requiredSave = true
  if (setting.temp_source && searchSetting.temp_source != setting.temp_source) requiredSave = true

  if (!requiredSave) return
  searchSetting = Object.assign(searchSetting, setting)
  saveSearchSettingThrottle()
}

export const getSearchHistory = async() => {
  // eslint-disable-next-line require-atomic-updates
  searchHistoryList ??= await getData(searchHistoryListKey) ?? []
  return [...searchHistoryList]
}
export const saveSearchHistory = async(historyList: typeof searchHistoryList) => {
  // if (!searchHistoryList) await getSearchHistory()
  searchHistoryList = historyList
  saveSearchHistoryThrottle()
}

export const getSongListSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  songListSetting ??= await getData(songListSettingKey) ?? { ...DEFAULT_SETTING.songList }
  return { ...songListSetting }
}
export const saveSongListSetting = async(setting: Partial<typeof DEFAULT_SETTING['songList']>) => {
  if (!songListSetting) await getSongListSetting()
  songListSetting = Object.assign(songListSetting, setting)
  saveSongListSettingThrottle()
}

export const getLeaderboardSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  leaderboardSetting ??= await getData(leaderboardSettingKey) ?? { ...DEFAULT_SETTING.leaderboard }
  return { ...leaderboardSetting }
}
export const saveLeaderboardSetting = async(setting: Partial<typeof DEFAULT_SETTING['leaderboard']>) => {
  if (!leaderboardSetting) await getLeaderboardSetting()
  leaderboardSetting = Object.assign(leaderboardSetting, setting)
  saveLeaderboardSettingThrottle()
}

export const getViewPrevState = async() => {
  return (await getData<{ id: NAV_ID_Type }>(viewPrevStateKey)) ?? { ...DEFAULT_SETTING.viewPrevState }
}
export const saveViewPrevState = (state: { id: NAV_ID_Type }) => {
  saveViewPrevStateThrottle(state)
}


const idFixRxp = /\.0$/
/**
 * 获取用户列表
 */
export const getUserLists = async(): Promise<LX.List.UserListInfo[]> => {
  const list = await getData<LX.List.UserListInfo[]>(userListKey) ?? []
  for (const info of list) {
    // 兼容v2.3.0之前版本PC端插入数字类型的ID导致其意外在末尾追加 .0 的问题
    if (info.sourceListId?.endsWith?.('.0')) {
      info.sourceListId = info.sourceListId.replace(idFixRxp, '')
    }
  }
  return list
}

/**
 * 保存用户列表
 * @param listInfo
 */
export const saveUserList = async(listInfo: LX.List.UserListInfo[]) => {
  await saveData(userListKey, listInfo)
}

/**
 * 获取列表内歌曲
 * @param listId 列表id
 * @returns
 */
export const getListMusics = async(listId: string): Promise<LX.Music.MusicInfo[]> => {
  const list = await getData<LX.Music.MusicInfo[]>(listPrefix + listId)
  return list ?? []
}

/**
 * 保存列表内歌曲
 * @param listData 列表数据
 */
export const saveListMusics = async(listData: Array<{ id: string, musics: LX.Music.MusicInfo[] }>) => {
  if (listData.length > 1) {
    await saveDataMultiple(listData.map(list => ([listPrefix + list.id, list.musics])))
  } else {
    const list = listData[0]
    await saveData(listPrefix + list.id, list.musics)
  }
}

/**
 * 移除歌曲列表
 * @param ids
 */
export const removeListMusics = async(ids: string[]): Promise<void> => {
  if (ids.length > 1) {
    await removeDataMultiple(ids.map(id => {
      // delete global.lx.listScrollPosition[id]
      // delete global.lx.listSort[id]
      return listPrefix + id
    }))
  } else {
    await removeData(listPrefix + ids[0])
  }
  // await saveData(listSortPrefix, global.lx.listSort)
  // delaySaveListScrollPosition(global.lx.listScrollPosition)
}

export const qualitys = ['128k', '320k', 'flac', 'flac24bit']
// URL 缓存 TTL：高音质签名链较短（与源仓 30min 对齐），128k 放宽到 6h。
// 旧版无时间戳的字符串条目一律视为过期，不再直接复用。
const MUSIC_URL_TTL_MS: Record<string, number> = {
  '128k': 6 * 60 * 60 * 1000,
}
const MUSIC_URL_DEFAULT_TTL_MS = 30 * 60 * 1000
const MUSIC_URL_FUTURE_TOLERANCE_MS = 5 * 60 * 1000
// v1.9.6（R169）：验真未定论的交付只允许短 TTL 落盘——下一曲预取在最后 10 秒写入、
// 切歌后立即命中，避免每切一首歌都重新等 1~3 秒取链；过期后仍按无缓存重新取链。
const MUSIC_URL_UNVERIFIED_TTL_MS = 2 * 60 * 1000
interface StoredMusicUrl { url: string, ts: number, expiresAt?: number, verified?: boolean, quality?: LX.Quality }

const parseStoredMusicEntry = (raw: unknown, type: LX.Quality): StoredMusicUrl | null => {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as Partial<StoredMusicUrl>
  if (typeof entry.url !== 'string' || !entry.url || typeof entry.ts !== 'number' || !Number.isFinite(entry.ts)) return null
  const now = Date.now()
  const age = now - entry.ts
  if (age < -MUSIC_URL_FUTURE_TOLERANCE_MS) return null
  let ttl = MUSIC_URL_TTL_MS[type] ?? MUSIC_URL_DEFAULT_TTL_MS
  // v1.9.6（R169）：未验真条目仅 2 分钟短 TTL；即便误落盘/旧版残留也不会长期复用死链。
  if (entry.verified === false) ttl = Math.min(ttl, MUSIC_URL_UNVERIFIED_TTL_MS)
  // v1.9.6（SF-02）：源仓交付的 expiresAt（epoch ms）与档位 TTL 取较小值；旧条目无该字段保持兼容。
  const expiresAt = Number(entry.expiresAt)
  if (Number.isFinite(expiresAt) && expiresAt > 0) {
    if (now >= expiresAt) return null
    ttl = Math.min(ttl, expiresAt - entry.ts)
  }
  if (ttl <= 0 || age >= ttl) return null
  return {
    url: entry.url,
    ts: entry.ts,
    expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : undefined,
    verified: entry.verified,
    quality: typeof entry.quality === 'string' ? entry.quality as LX.Quality : undefined,
  }
}
const parseStoredMusicUrl = (raw: unknown, type: LX.Quality): string => parseStoredMusicEntry(raw, type)?.url ?? ''

/** 子源是否被「音源健康」控制持久化停用；停用后的旧 URL 缓存不得再命中。 */
export const isMusicSourceDisabled = async(sourceId?: string | null): Promise<boolean> => {
  if (!sourceId) return false
  try {
    const state = await readSourceHealthControls({ getData, saveData, removeData })
    const entry = state?.controls?.[sourceId]
    return entry?.enabled === false
  } catch {
    return false
  }
}

export const hasMusicUrlByMusic = async(musicInfo: LX.Music.MusicInfo) => {
  return getDataMultiple(qualitys.map(q => `${storageDataPrefix.musicUrl}${musicInfo.id}_${q}`)).then((urls) => {
    return urls.some(([, raw], index) => !!parseStoredMusicUrl(raw, qualitys[index] as LX.Quality))
  })
}
export const clearMusicUrlByMusic = async(musicInfo: LX.Music.MusicInfo) => {
  await removeDataMultiple(qualitys.map(q => `${storageDataPrefix.musicUrl}${musicInfo.id}_${q}`))
  // 同步清理该歌曲的子源缓存键
  await removeDataMultiple(qualitys.map(q => `${storageDataPrefix.musicSource}${musicInfo.id}_${q}`))
}
export const getMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality) => {
  const key = `${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`
  const raw = await getData<StoredMusicUrl>(key)
  const url = parseStoredMusicUrl(raw, type)
  if (!url && raw != null) await removeData(key).catch(() => { /* 过期缓存清理失败不阻断取链 */ })
  return url
}
/** R178：读缓存时带出「实际交付音质」，避免请求档槽位里缓存的是降档结果却被标成请求档。 */
export const getMusicUrlEntry = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality): Promise<{ url: string, quality: LX.Quality, verified?: boolean, expiresAt?: number } | null> => {
  const key = `${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`
  const raw = await getData<StoredMusicUrl>(key)
  const entry = parseStoredMusicEntry(raw, type)
  if (!entry) {
    if (raw != null) await removeData(key).catch(() => { /* 过期缓存清理失败不阻断取链 */ })
    return null
  }
  return { url: entry.url, quality: entry.quality ?? type, verified: entry.verified, expiresAt: entry.expiresAt }
}
export const saveMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality, url: string, meta?: { expiresAt?: number, verified?: boolean, cacheable?: boolean, quality?: LX.Quality }) => {
  const key = `${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`
  // v1.9.6（R169）：cacheable=false（片段/已过期）才拒绝落盘并清旧条目；
  // verified=false（验真未定论）保留落盘但标记短 TTL，供预取的下一曲接力，避免切歌重新取链。
  if (meta && meta.cacheable === false) {
    await removeData(key).catch(() => { /* 清理旧缓存失败不阻断播放 */ })
    return
  }
  const expiresAt = Number(meta?.expiresAt)
  const entry: StoredMusicUrl = { url, ts: Date.now() }
  if (meta?.verified === false) entry.verified = false
  if (Number.isFinite(expiresAt) && expiresAt > 0) entry.expiresAt = expiresAt
  // R178：请求档槽位与降档结果解耦——槽位按请求档复用，quality 记录真实交付档，展示时按实际档回传，不冒充请求档。
  if (meta?.quality) entry.quality = meta.quality
  await saveData(key, entry satisfies StoredMusicUrl)
}
export const saveMusicSource = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality, source: { id: string, name: string, platform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' }) => saveData(`${storageDataPrefix.musicSource}${musicInfo.id}_${type}`, source)
export const getStoreMusicSource = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality) => getData<{ id: string, name: string, platform?: string, fragment?: boolean, lowBitrate?: boolean, qualityConfidence?: 'exact' | 'estimated' | 'unknown' }>(`${storageDataPrefix.musicSource}${musicInfo.id}_${type}`)
export const clearMusicUrl = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicUrl))
  await removeDataMultiple(keys)
  // 同步清理子源缓存键（与 URL 键平行写入；只清 URL 会残留子源脏数据）
  const sourceKeys = keys.map(k => k.replace(storageDataPrefix.musicUrl, storageDataPrefix.musicSource)).filter(k => k.startsWith(storageDataPrefix.musicSource))
  if (sourceKeys.length) await removeDataMultiple(sourceKeys)
}

/* 用户停用某个子源后，清掉该子源对应的全部 URL 与子源缓存（跨歌曲/跨音质档）。 */
export const clearMusicUrlBySource = async(sourceId: string) => {
  if (!sourceId) return
  const sourcePrefix = storageDataPrefix.musicSource
  const urlPrefix = storageDataPrefix.musicUrl
  const keys = (await getAllKeys()).filter(key => key.startsWith(sourcePrefix))
  const removeKeys: string[] = []
  for (const key of keys) {
    const source = await getData<{ id?: string }>(key)
    if (source?.id !== sourceId) continue
    removeKeys.push(key)
    removeKeys.push(urlPrefix + key.slice(sourcePrefix.length))
  }
  if (removeKeys.length) await removeDataMultiple(removeKeys)
}

/* v9.1：清掉某首歌某档位的 URL 缓存（含平行写入的子源键）。
 * 调用方不要自己拼 key —— key 构造只在本模块内持有，拼错就删不掉，等于没修。 */
export const deleteMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality) => {
  await clearMusicUrl([`${storageDataPrefix.musicUrl}${musicInfo.id}_${type}`])
}

export const getLyric = async(musicInfo: LX.Music.MusicInfo) => getData<LX.Music.LyricInfo>(`${storageDataPrefix.lyric}${musicInfo.id}`).then(lrcInfo => lrcInfo ?? { lyric: '' })
export const saveLyric = async(musicInfo: LX.Music.MusicInfo, lyricInfo: LX.Music.LyricInfo) => saveData(`${storageDataPrefix.lyric}${musicInfo.id}`, lyricInfo)
export const clearLyric = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.lyric))
  await removeDataMultiple(keys)
}
export const saveEditedLyric = async(musicInfo: LX.Music.MusicInfo, lyricInfo: LX.Music.LyricInfo) => saveData(`${storageDataPrefix.lyric}${musicInfo.id}_edited`, lyricInfo)
export const clearEditedLyric = async() => {
  let keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.lyric) && key.endsWith('_edited'))
  await removeDataMultiple(keys)
}
export const getPlayerLyric = async(musicInfo: LX.Music.MusicInfo): Promise<LX.Player.LyricInfo> => {
  return getDataMultiple([
    `${storageDataPrefix.lyric}${musicInfo.id}`,
    `${storageDataPrefix.lyric}${musicInfo.id}_edited`,
  ]).then(([lrcInfo, lrcInfo_edited]) => {
    const lyricInfo: LX.Music.LyricInfo = lrcInfo_edited[1] as LX.Music.LyricInfo | null ?? {
      lyric: '',
    }
    let rawLyricInfo: LX.Music.LyricInfo = lrcInfo[1] as LX.Music.LyricInfo | null ?? {
      lyric: '',
    }
    return lyricInfo.lyric ? {
      ...lyricInfo,
      rawlrcInfo: rawLyricInfo,
    } : {
      ...rawLyricInfo,
      rawlrcInfo: rawLyricInfo,
    }
  })
}

export const getOtherSource = async(id: string) => getData<LX.Music.MusicInfoOnline[]>(`${storageDataPrefix.musicOtherSource}${id}`).then((url) => url ?? [])
export const saveOtherSource = async(id: string, sourceInfo: LX.Music.MusicInfoOnline[]) => saveData(`${storageDataPrefix.musicOtherSource}${id}`, sourceInfo)
export const clearOtherSource = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicOtherSource))
  await removeDataMultiple(keys)
}

/**
 * 获取不喜欢列表信息
 * @returns 不喜欢列表信息
 */
export const getDislikeListRules = async() => {
  return await getData<string>(dislikeListPrefix) ?? ''
}
/**
 * 保存列表信息
 * @param rules 规则信息
 */
export const saveDislikeListRules = async(rules: string) => {
  await saveData(dislikeListPrefix, rules)
}

// export const clearMusicUrlAndLyric = async() => {
//   let keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicUrl) || key.startsWith(storageDataPrefix.lyric))
//   await removeDataMultiple(keys)
// }

export const getMetaCache = async() => {
  const keys = await getAllKeys()
  const info = {
    otherSourceKeys: [] as string[],
    // musicUrlKeys: [] as string[],
    lyricKeys: [] as string[],
  }

  for (const key of keys) {
    if (key.startsWith(storageDataPrefix.musicOtherSource)) info.otherSourceKeys.push(key)
    else if (key.startsWith(storageDataPrefix.lyric)) info.lyricKeys.push(key)
  }

  return info
}

export const savePlayInfo = async(playInfo: LX.Player.SavedPlayInfo) => {
  return saveData(playInfoStorageKey, playInfo)
}
// 获取上次关闭时的当前歌曲播放信息
export const getPlayInfo = async() => {
  return getData<LX.Player.SavedPlayInfo | null>(playInfoStorageKey)
}

let selectedManagedFolder: string | null = ''
export const setSelectedManagedFolder = async(uri: string) => {
  selectedManagedFolder = uri
  return saveData(selectedManagedFolderPrefix, uri)
}
export const getSelectedManagedFolder = async() => {
  if (selectedManagedFolder != '') return selectedManagedFolder
  let uri = await getData<string>(selectedManagedFolderPrefix)
  if (selectedManagedFolder != uri) selectedManagedFolder = uri
  return selectedManagedFolder
}

let userApis: LX.UserApi.UserApiInfo[] = []
export const getUserApiList = async(): Promise<LX.UserApi.UserApiInfo[]> => {
  userApis = await getData<LX.UserApi.UserApiInfo[]>(userApiPrefix) ?? []

  // 移除 1.7.1 及之前版本的脚本数据被意外存储到列表中的问题
  let updated = false
  for (const info of userApis) {
    if ((info as LX.UserApi.UserApiInfo & { script?: string }).script != null) {
      delete (info as LX.UserApi.UserApiInfo & { script?: string }).script
      updated = true
    }
  }
  if (updated) void saveData(userApiPrefix, userApis)

  return [...userApis]
}
export const getUserApiScript = async(id: string): Promise<string> => {
  const script = await getData<string>(`${userApiPrefix}${id}`) ?? ''
  return script
}

const INFO_NAMES = {
  name: 24,
  description: 36,
  author: 56,
  homepage: 1024,
  version: 36,
} as const
type INFO_NAMES_Type = typeof INFO_NAMES
const matchInfo = (scriptInfo: string) => {
  const infoArr = scriptInfo.split(/\r?\n/)
  const rxp = /^\s?\*\s?@(\w+)\s(.+)$/
  const infos: Partial<Record<keyof typeof INFO_NAMES, string>> = {}
  for (const info of infoArr) {
    const result = rxp.exec(info)
    if (!result) continue
    const key = result[1] as keyof typeof INFO_NAMES
    if (INFO_NAMES[key] == null) continue
    infos[key] = result[2].trim()
  }

  for (const [key, len] of Object.entries(INFO_NAMES) as Array<{ [K in keyof INFO_NAMES_Type]: [K, INFO_NAMES_Type[K]] }[keyof INFO_NAMES_Type]>) {
    infos[key] ||= ''
    if (infos[key] == null) infos[key] = ''
    else if (infos[key].length > len) infos[key] = infos[key].substring(0, len) + '...'
  }

  return infos as Record<keyof typeof INFO_NAMES, string>
}
export const updateUserApi = async(id: string, script: string): Promise<LX.UserApi.UserApiInfo> => {
  const result = /^\/\*[\S|\s]+?\*\//.exec(script)
  if (!result) throw new Error(global.i18n.t('user_api_add_failed_tip'))

  const targetIndex = userApis.findIndex(api => api.id === id)
  if (targetIndex < 0) throw new Error(global.i18n.t('source_update_target_missing'))

  const scriptInfo = matchInfo(result[0])
  const nextInfo = buildOverwrittenApiInfo<LX.UserApi.UserApiInfo>(userApis[targetIndex], scriptInfo)
  // 就地替换：id 不变、列表长度不变，避免“更新一次多一份同名源”
  userApis.splice(targetIndex, 1, nextInfo)
  await saveDataMultiple([
    [userApiPrefix, userApis],
    [`${userApiPrefix}${id}`, script],
  ])
  return nextInfo
}
export const addUserApi = async(script: string): Promise<LX.UserApi.UserApiInfo> => {
  const result = /^\/\*[\S|\s]+?\*\//.exec(script)
  if (!result) throw new Error(global.i18n.t('user_api_add_failed_tip'))

  let scriptInfo = matchInfo(result[0])

  scriptInfo.name ||= `user_api_${new Date().toLocaleString()}`
  const apiInfo: LX.UserApi.UserApiInfo = {
    id: `user_api_${Math.random().toString().substring(2, 5)}_${Date.now()}`,
    ...scriptInfo,
    allowShowUpdateAlert: true,
  }
  userApis.push(apiInfo)
  await saveDataMultiple([
    [userApiPrefix, userApis],
    [`${userApiPrefix}${apiInfo.id}`, script],
  ])
  return apiInfo
}
export const removeUserApi = async(ids: string[]) => {
  if (!userApis) return []
  const _ids: string[] = []
  for (let index = userApis.length - 1; index > -1; index--) {
    if (ids.includes(userApis[index].id)) {
      _ids.push(`${userApiPrefix}${userApis[index].id}`)
      userApis.splice(index, 1)
      // A07-009：这里原本还 ids.splice(index, 1) —— index 是 userApis 的下标，
      // 用它去改入参 ids 既会污染调用方数组，两个数组长度不同时还会删错项。
      // ids 只用于成员判断（ids.includes），不需要同步删除。
    }
  }
  await saveData(userApiPrefix, userApis)
  if (_ids.length) await removeDataMultiple(_ids)
  return [...userApis]
}
export const setUserApiAllowShowUpdateAlert = async(id: string, enable: boolean) => {
  const targetApi = userApis?.find(api => api.id == id)
  if (!targetApi) return
  targetApi.allowShowUpdateAlert = enable
  await saveData(userApiPrefix, userApis)
}
