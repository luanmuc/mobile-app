/* eslint-disable @typescript-eslint/no-var-requires */
import { getUserTheme, saveUserTheme } from '@/utils/data'
import themes from '@/theme/themes/themes'
import { getThemeTextPalette } from '@/theme/themes/textPalettes'
import settingState from '@/store/setting/state'
import themeState from '@/store/theme/state'
import { isUrl } from '@/utils'
import { privateStorageDirectoryPath } from '@/utils/fs'
import { type ImageSourcePropType } from 'react-native'

export const BG_IMAGES = {
  'china_ink.jpg': require('./images/china_ink.webp') as ImageSourcePropType,
  'theme_peach_summer.jpg': require('./images/theme_peach_summer.webp') as ImageSourcePropType,
  'theme_milk_room.jpg': require('./images/theme_milk_room.webp') as ImageSourcePropType,
  'theme_straw_hat.jpg': require('./images/theme_straw_hat.webp') as ImageSourcePropType,
  'theme_silver_lace.jpg': require('./images/theme_silver_lace.webp') as ImageSourcePropType,
  'theme_cream_wolf.jpg': require('./images/theme_cream_wolf.webp') as ImageSourcePropType,
  'theme_twin_tide.jpg': require('./images/theme_twin_tide.webp') as ImageSourcePropType,
  'theme_snow_cat.jpg': require('./images/theme_snow_cat.webp') as ImageSourcePropType,
  'theme_violet_night.jpg': require('./images/theme_violet_night.webp') as ImageSourcePropType,
  'theme_sakura_bunny.jpg': require('./images/theme_sakura_bunny.webp') as ImageSourcePropType,
  'theme_azure_noir.jpg': require('./images/theme_azure_noir.webp') as ImageSourcePropType,
  'theme_violet_beach.jpg': require('./images/theme_violet_beach.webp') as ImageSourcePropType,
  'theme_peach_candy.jpg': require('./images/theme_peach_candy.webp') as ImageSourcePropType,
  'theme_sea_maid.jpg': require('./images/theme_sea_maid.webp') as ImageSourcePropType,
  'theme_night_aqua.jpg': require('./images/theme_night_aqua.webp') as ImageSourcePropType,
  'theme_dusk_pink.jpg': require('./images/theme_dusk_pink.webp') as ImageSourcePropType,
  'theme_pool_silver.jpg': require('./images/theme_pool_silver.webp') as ImageSourcePropType,
  'theme_starlight_cat.jpg': require('./images/theme_starlight_cat.webp') as ImageSourcePropType,
  'theme_moon_velvet.jpg': require('./images/theme_moon_velvet.webp') as ImageSourcePropType,
  'theme_twin_pearl.jpg': require('./images/theme_twin_pearl.webp') as ImageSourcePropType,
  'theme_candy_ribbon.jpg': require('./images/theme_candy_ribbon.webp') as ImageSourcePropType,
} as const

// 主题选择页专用小缩略图：避免一次解码 21 张 1080×1920 全尺寸主图造成内存压力和缩略图空白
export const BG_THUMB_IMAGES: Record<string, ImageSourcePropType> = {
  china_ink: require('./images/china_ink_thumb.webp') as ImageSourcePropType,
  peach_summer: require('./images/theme_peach_summer_thumb.webp') as ImageSourcePropType,
  milk_room: require('./images/theme_milk_room_thumb.webp') as ImageSourcePropType,
  straw_hat: require('./images/theme_straw_hat_thumb.webp') as ImageSourcePropType,
  silver_lace: require('./images/theme_silver_lace_thumb.webp') as ImageSourcePropType,
  cream_wolf: require('./images/theme_cream_wolf_thumb.webp') as ImageSourcePropType,
  twin_tide: require('./images/theme_twin_tide_thumb.webp') as ImageSourcePropType,
  snow_cat: require('./images/theme_snow_cat_thumb.webp') as ImageSourcePropType,
  violet_night: require('./images/theme_violet_night_thumb.webp') as ImageSourcePropType,
  sakura_bunny: require('./images/theme_sakura_bunny_thumb.webp') as ImageSourcePropType,
  azure_noir: require('./images/theme_azure_noir_thumb.webp') as ImageSourcePropType,
  violet_beach: require('./images/theme_violet_beach_thumb.webp') as ImageSourcePropType,
  peach_candy: require('./images/theme_peach_candy_thumb.webp') as ImageSourcePropType,
  sea_maid: require('./images/theme_sea_maid_thumb.webp') as ImageSourcePropType,
  night_aqua: require('./images/theme_night_aqua_thumb.webp') as ImageSourcePropType,
  dusk_pink: require('./images/theme_dusk_pink_thumb.webp') as ImageSourcePropType,
  pool_silver: require('./images/theme_pool_silver_thumb.webp') as ImageSourcePropType,
  starlight_cat: require('./images/theme_starlight_cat_thumb.webp') as ImageSourcePropType,
  moon_velvet: require('./images/theme_moon_velvet_thumb.webp') as ImageSourcePropType,
  twin_pearl: require('./images/theme_twin_pearl_thumb.webp') as ImageSourcePropType,
  candy_ribbon: require('./images/theme_candy_ribbon_thumb.webp') as ImageSourcePropType,
}


export const PLAYERBAR_BG_IMAGES = {
  'theme_peach_summer_playerbar.jpg': require('./images/theme_peach_summer_playerbar.webp') as ImageSourcePropType,
  'theme_milk_room_playerbar.jpg': require('./images/theme_milk_room_playerbar.webp') as ImageSourcePropType,
  'theme_straw_hat_playerbar.jpg': require('./images/theme_straw_hat_playerbar.webp') as ImageSourcePropType,
  'theme_silver_lace_playerbar.jpg': require('./images/theme_silver_lace_playerbar.webp') as ImageSourcePropType,
  'theme_cream_wolf_playerbar.jpg': require('./images/theme_cream_wolf_playerbar.webp') as ImageSourcePropType,
  'theme_twin_tide_playerbar.jpg': require('./images/theme_twin_tide_playerbar.webp') as ImageSourcePropType,
  'theme_snow_cat_playerbar.jpg': require('./images/theme_snow_cat_playerbar.webp') as ImageSourcePropType,
  'theme_violet_night_playerbar.jpg': require('./images/theme_violet_night_playerbar.webp') as ImageSourcePropType,
  'theme_sakura_bunny_playerbar.jpg': require('./images/theme_sakura_bunny_playerbar.webp') as ImageSourcePropType,
  'theme_azure_noir_playerbar.jpg': require('./images/theme_azure_noir_playerbar.webp') as ImageSourcePropType,
  'theme_violet_beach_playerbar.jpg': require('./images/theme_violet_beach_playerbar.webp') as ImageSourcePropType,
  'theme_peach_candy_playerbar.jpg': require('./images/theme_peach_candy_playerbar.webp') as ImageSourcePropType,
  'theme_sea_maid_playerbar.jpg': require('./images/theme_sea_maid_playerbar.webp') as ImageSourcePropType,
  'theme_night_aqua_playerbar.jpg': require('./images/theme_night_aqua_playerbar.webp') as ImageSourcePropType,
  'theme_dusk_pink_playerbar.jpg': require('./images/theme_dusk_pink_playerbar.webp') as ImageSourcePropType,
  'theme_pool_silver_playerbar.jpg': require('./images/theme_pool_silver_playerbar.webp') as ImageSourcePropType,
  'theme_starlight_cat_playerbar.jpg': require('./images/theme_starlight_cat_playerbar.webp') as ImageSourcePropType,
  'theme_moon_velvet_playerbar.jpg': require('./images/theme_moon_velvet_playerbar.webp') as ImageSourcePropType,
  'theme_twin_pearl_playerbar.jpg': require('./images/theme_twin_pearl_playerbar.webp') as ImageSourcePropType,
  'theme_candy_ribbon_playerbar.jpg': require('./images/theme_candy_ribbon_playerbar.webp') as ImageSourcePropType,
} as const


export const SURFACE_BG_IMAGES = {
  'theme_peach_summer_sidebar.jpg': require('./images/theme_peach_summer_sidebar.webp') as ImageSourcePropType,
  'theme_milk_room_sidebar.jpg': require('./images/theme_milk_room_sidebar.webp') as ImageSourcePropType,
  'theme_straw_hat_sidebar.jpg': require('./images/theme_straw_hat_sidebar.webp') as ImageSourcePropType,
  'theme_silver_lace_sidebar.jpg': require('./images/theme_silver_lace_sidebar.webp') as ImageSourcePropType,
  'theme_peach_summer_play.jpg': require('./images/theme_peach_summer_play.webp') as ImageSourcePropType,
  'theme_milk_room_play.jpg': require('./images/theme_milk_room_play.webp') as ImageSourcePropType,
  'theme_straw_hat_play.jpg': require('./images/theme_straw_hat_play.webp') as ImageSourcePropType,
  'theme_silver_lace_play.jpg': require('./images/theme_silver_lace_play.webp') as ImageSourcePropType,
  'theme_peach_summer_settings.jpg': require('./images/theme_peach_summer_settings.webp') as ImageSourcePropType,
  'theme_milk_room_settings.jpg': require('./images/theme_milk_room_settings.webp') as ImageSourcePropType,
  'theme_straw_hat_settings.jpg': require('./images/theme_straw_hat_settings.webp') as ImageSourcePropType,
  'theme_silver_lace_settings.jpg': require('./images/theme_silver_lace_settings.webp') as ImageSourcePropType,
  'theme_cream_wolf_sidebar.jpg': require('./images/theme_cream_wolf_sidebar.webp') as ImageSourcePropType,
  'theme_twin_tide_sidebar.jpg': require('./images/theme_twin_tide_sidebar.webp') as ImageSourcePropType,
  'theme_snow_cat_sidebar.jpg': require('./images/theme_snow_cat_sidebar.webp') as ImageSourcePropType,
  'theme_violet_night_sidebar.jpg': require('./images/theme_violet_night_sidebar.webp') as ImageSourcePropType,
  'theme_sakura_bunny_sidebar.jpg': require('./images/theme_sakura_bunny_sidebar.webp') as ImageSourcePropType,
  'theme_azure_noir_sidebar.jpg': require('./images/theme_azure_noir_sidebar.webp') as ImageSourcePropType,
  'theme_violet_beach_sidebar.jpg': require('./images/theme_violet_beach_sidebar.webp') as ImageSourcePropType,
  'theme_peach_candy_sidebar.jpg': require('./images/theme_peach_candy_sidebar.webp') as ImageSourcePropType,
  'theme_sea_maid_sidebar.jpg': require('./images/theme_sea_maid_sidebar.webp') as ImageSourcePropType,
  'theme_night_aqua_sidebar.jpg': require('./images/theme_night_aqua_sidebar.webp') as ImageSourcePropType,
  'theme_dusk_pink_sidebar.jpg': require('./images/theme_dusk_pink_sidebar.webp') as ImageSourcePropType,
  'theme_pool_silver_sidebar.jpg': require('./images/theme_pool_silver_sidebar.webp') as ImageSourcePropType,
  'theme_starlight_cat_sidebar.jpg': require('./images/theme_starlight_cat_sidebar.webp') as ImageSourcePropType,
  'theme_cream_wolf_play.jpg': require('./images/theme_cream_wolf_play.webp') as ImageSourcePropType,
  'theme_twin_tide_play.jpg': require('./images/theme_twin_tide_play.webp') as ImageSourcePropType,
  'theme_snow_cat_play.jpg': require('./images/theme_snow_cat_play.webp') as ImageSourcePropType,
  'theme_violet_night_play.jpg': require('./images/theme_violet_night_play.webp') as ImageSourcePropType,
  'theme_sakura_bunny_play.jpg': require('./images/theme_sakura_bunny_play.webp') as ImageSourcePropType,
  'theme_azure_noir_play.jpg': require('./images/theme_azure_noir_play.webp') as ImageSourcePropType,
  'theme_violet_beach_play.jpg': require('./images/theme_violet_beach_play.webp') as ImageSourcePropType,
  'theme_peach_candy_play.jpg': require('./images/theme_peach_candy_play.webp') as ImageSourcePropType,
  'theme_sea_maid_play.jpg': require('./images/theme_sea_maid_play.webp') as ImageSourcePropType,
  'theme_night_aqua_play.jpg': require('./images/theme_night_aqua_play.webp') as ImageSourcePropType,
  'theme_dusk_pink_play.jpg': require('./images/theme_dusk_pink_play.webp') as ImageSourcePropType,
  'theme_pool_silver_play.jpg': require('./images/theme_pool_silver_play.webp') as ImageSourcePropType,
  'theme_starlight_cat_play.jpg': require('./images/theme_starlight_cat_play.webp') as ImageSourcePropType,
  'theme_cream_wolf_settings.jpg': require('./images/theme_cream_wolf_settings.webp') as ImageSourcePropType,
  'theme_twin_tide_settings.jpg': require('./images/theme_twin_tide_settings.webp') as ImageSourcePropType,
  'theme_snow_cat_settings.jpg': require('./images/theme_snow_cat_settings.webp') as ImageSourcePropType,
  'theme_violet_night_settings.jpg': require('./images/theme_violet_night_settings.webp') as ImageSourcePropType,
  'theme_sakura_bunny_settings.jpg': require('./images/theme_sakura_bunny_settings.webp') as ImageSourcePropType,
  'theme_azure_noir_settings.jpg': require('./images/theme_azure_noir_settings.webp') as ImageSourcePropType,
  'theme_violet_beach_settings.jpg': require('./images/theme_violet_beach_settings.webp') as ImageSourcePropType,
  'theme_peach_candy_settings.jpg': require('./images/theme_peach_candy_settings.webp') as ImageSourcePropType,
  'theme_sea_maid_settings.jpg': require('./images/theme_sea_maid_settings.webp') as ImageSourcePropType,
  'theme_night_aqua_settings.jpg': require('./images/theme_night_aqua_settings.webp') as ImageSourcePropType,
  'theme_dusk_pink_settings.jpg': require('./images/theme_dusk_pink_settings.webp') as ImageSourcePropType,
  'theme_pool_silver_settings.jpg': require('./images/theme_pool_silver_settings.webp') as ImageSourcePropType,
  'theme_starlight_cat_settings.jpg': require('./images/theme_starlight_cat_settings.webp') as ImageSourcePropType,
  'theme_moon_velvet_sidebar.jpg': require('./images/theme_moon_velvet_sidebar.webp') as ImageSourcePropType,
  'theme_twin_pearl_sidebar.jpg': require('./images/theme_twin_pearl_sidebar.webp') as ImageSourcePropType,
  'theme_candy_ribbon_sidebar.jpg': require('./images/theme_candy_ribbon_sidebar.webp') as ImageSourcePropType,
  'theme_moon_velvet_play.jpg': require('./images/theme_moon_velvet_play.webp') as ImageSourcePropType,
  'theme_twin_pearl_play.jpg': require('./images/theme_twin_pearl_play.webp') as ImageSourcePropType,
  'theme_candy_ribbon_play.jpg': require('./images/theme_candy_ribbon_play.webp') as ImageSourcePropType,
  'theme_moon_velvet_settings.jpg': require('./images/theme_moon_velvet_settings.webp') as ImageSourcePropType,
  'theme_twin_pearl_settings.jpg': require('./images/theme_twin_pearl_settings.webp') as ImageSourcePropType,
  'theme_candy_ribbon_settings.jpg': require('./images/theme_candy_ribbon_settings.webp') as ImageSourcePropType,
} as const

const getSurfaceBgImage = (fileName?: string): ImageSourcePropType | undefined => {
  if (!fileName) return
  return SURFACE_BG_IMAGES[fileName as keyof typeof SURFACE_BG_IMAGES]
}


export const CUSTOM_THEME_ID = 'custom'
export const themeImagesDirectoryPath = privateStorageDirectoryPath + '/theme_images'

export const getThemeBgImageSource = (bgImage?: string): ImageSourcePropType | undefined => {
  if (!bgImage) return
  if (isUrl(bgImage) || bgImage.startsWith('file://')) return { uri: bgImage }
  if (bgImage.startsWith('/')) return { uri: `file://${bgImage}` }
  const base = privateStorageDirectoryPath.startsWith('file://') ? privateStorageDirectoryPath : `file://${privateStorageDirectoryPath}`
  return { uri: `${base}/theme_images/${bgImage}` }
}

let userThemes: LX.Theme[]
export const initUserThemes = async() => {
  // eslint-disable-next-line require-atomic-updates
  userThemes ??= await getUserTheme()
  return userThemes
}
export const getAllThemes = async() => {
  await initUserThemes()
  return {
    themes,
    userThemes,
    dataPath: privateStorageDirectoryPath + '/theme_images',
  }
}

export const saveTheme = async(theme: LX.Theme) => {
  await initUserThemes()
  const targetTheme = userThemes.find(t => t.id === theme.id)
  if (targetTheme) Object.assign(targetTheme, theme)
  else userThemes.push(theme)
  await saveUserTheme(userThemes)
}

export const removeTheme = async(id: string) => {
  await initUserThemes()
  const index = userThemes.findIndex(t => t.id === id)
  if (index < 0) return
  userThemes.splice(index, 1)
  await saveUserTheme(userThemes)
}

export type LocalTheme = typeof themes[number]
type ColorsKey = keyof LX.Theme['config']['themeColors']
type ExtInfoKey = keyof LX.Theme['config']['extInfo']
const varColorRxp = /^var\((.+)\)$/
const colorRgbaRxp = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/
const scaleColorAlpha = (color: string, factor: number) => {
  const matched = color.match(colorRgbaRxp)
  if (!matched) return color
  const baseAlpha = matched[4] == null ? 1 : Number(matched[4])
  const alpha = Math.min(1, Math.max(0, baseAlpha * factor))
  return `rgba(${Number(matched[1])}, ${Number(matched[2])}, ${Number(matched[3])}, ${Number(alpha.toFixed(3))})`
}
export const buildActiveThemeColors = (theme: LX.Theme): LX.ActiveTheme => {
  const extInfo = { ...theme.config.extInfo }
  let bgImg: ImageSourcePropType | undefined
  if (theme.isCustom) {
    bgImg = getThemeBgImageSource(extInfo['bg-image'])
  } else if (extInfo['bg-image']) {
    if (!theme.isDark || !settingState.setting['theme.hideBgDark']) {
      bgImg = BG_IMAGES[extInfo['bg-image'] as keyof typeof BG_IMAGES]
    }
  }

  let playerBarBgImg: ImageSourcePropType | undefined
  if (extInfo['playerbar-bg-image']) {
    playerBarBgImg = PLAYERBAR_BG_IMAGES[extInfo['playerbar-bg-image'] as keyof typeof PLAYERBAR_BG_IMAGES]
  }

  const sidebarBgImg = getSurfaceBgImage(extInfo['sidebar-bg-image'])
  const playBgImg = getSurfaceBgImage(extInfo['play-bg-image'])
  const settingsBgImg = getSurfaceBgImage(extInfo['settings-bg-image'])

  for (const [k, v] of Object.entries(extInfo) as Array<[ExtInfoKey, LX.Theme['config']['extInfo'][ExtInfoKey]]>) {
    if (typeof v !== 'string' || !v.startsWith('var(')) continue
    extInfo[k] = theme.config.themeColors[v.replace(varColorRxp, '$1') as ColorsKey]
  }

  // 背景遮罩浓度：按界面分别缩放全屏主罩层，卡片/弹窗保持原有不透明度以保证文字可读
  const clampOpacity = (value: unknown, fallback: number) => {
    const num = Number(value ?? fallback)
    return Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : fallback
  }
  const mainBackground = typeof extInfo['c-main-background'] === 'string' ? extInfo['c-main-background'] : ''
  const bgOpacity = clampOpacity(settingState.setting['theme.bgOpacity'], 100)
  if (bgImg && bgOpacity < 100 && mainBackground) {
    extInfo['c-main-background'] = scaleColorAlpha(mainBackground, bgOpacity / 100)
  }
  const playerbarBgOpacity = clampOpacity(settingState.setting['theme.playerbarBgOpacity'], 60)
  const sidebarBgOpacity = clampOpacity(settingState.setting['theme.sidebarBgOpacity'], 40)
  const playBgOpacity = clampOpacity(settingState.setting['theme.playBgOpacity'], 100)
  const settingsBgOpacity = clampOpacity(settingState.setting['theme.settingsBgOpacity'], 100)
  const scaleSurfaceMainBackground = (surfaceBgImg: ImageSourcePropType | undefined, opacity: number) => {
    if (!surfaceBgImg || !mainBackground) return extInfo['c-main-background']
    return scaleColorAlpha(mainBackground, opacity / 100)
  }
  // 不铺底板、不改背景图与遮罩透明度：按当前主题切换全局与设置页共用的文字色板
  const textPalette = getThemeTextPalette(theme.id, theme.isDark)

  return {
    id: theme.id,
    name: theme.name,
    isDark: theme.isDark,
    ...theme.config.themeColors,
    ...extInfo,
    'c-font': textPalette.main,
    'c-font-label': textPalette.label,
    'c-primary-font': textPalette.accent,
    'c-primary-font-hover': textPalette.accent,
    'c-primary-font-active': textPalette.accent,
    'c-font-success': textPalette.success,
    'c-font-warning': textPalette.warning,
    'c-font-danger': textPalette.danger,
    'c-primary-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-primary-background-hover': theme.config.themeColors['c-primary-light-300-alpha-800'],
    'c-primary-background-active': theme.config.themeColors['c-primary-light-100-alpha-800'],
    'c-primary-input-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-font': textPalette.button,
    'c-button-font-selected': textPalette.button,
    'c-button-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-background-selected': theme.config.themeColors['c-primary-alpha-600'],
    'c-button-background-hover': theme.config.themeColors['c-primary-light-300-alpha-600'],
    'c-button-background-active': theme.config.themeColors['c-primary-light-100-alpha-600'],
    'c-badge-primary': textPalette.accent,
    'c-badge-secondary': textPalette.label,
    'c-badge-tertiary': textPalette.warning,
    'c-list-header-border-bottom': theme.config.themeColors['c-primary-alpha-900'],
    'c-content-background': extInfo['skin-content-background'] ?? theme.config.themeColors['c-primary-light-1000'],
    'c-border-background': theme.config.themeColors['c-primary-light-100-alpha-700'],
    'playerbar-bg-overlay-opacity': playerbarBgOpacity / 100,
    'sidebar-bg-overlay-opacity': sidebarBgOpacity / 100,
    'play-main-background': scaleSurfaceMainBackground(playBgImg, playBgOpacity),
    'settings-main-background': scaleSurfaceMainBackground(settingsBgImg, settingsBgOpacity),
    'settings-font-main': textPalette.main,
    'settings-font-label': textPalette.label,
    'settings-accent-font': textPalette.accent,
    'settings-button-font': textPalette.button,
    'settings-success-font': textPalette.success,
    'settings-warning-font': textPalette.warning,
    'settings-danger-font': textPalette.danger,
    'bg-image': bgImg,
    'playerbar-bg-image': playerBarBgImg,
    'sidebar-bg-image': sidebarBgImg,
    'play-bg-image': playBgImg,
    'settings-bg-image': settingsBgImg,
  } as const
}

// const copyTheme = (theme: LX.Theme): LX.Theme => {
//   return {
//     ...theme,
//     config: {
//       ...theme.config,
//       extInfo: { ...theme.config.extInfo },
//       themeColors: { ...theme.config.themeColors },
//     },
//   }
// }
// type IDS = LocalTheme['id']
export const getTheme = async() => {
  // fs.promises.readdir()
  const shouldUseDarkColors = themeState.shouldUseDarkColors
  // let themeId = settingState.setting['theme.id'] == 'auto'
  //   ? shouldUseDarkColors
  //     ? settingState.setting['theme.darkId']
  //     : settingState.setting['theme.lightId']
  //   // : 'china_ink'
  //   : settingState.setting['theme.id']
  let themeId = settingState.setting['common.isAutoTheme'] && shouldUseDarkColors
    ? 'china_ink'
    : settingState.setting['theme.id']
  // themeId = 'naruto'
  // themeId = 'pink'
  // themeId = 'black'
  let theme: LocalTheme | LX.Theme | undefined = themes.find(theme => theme.id == themeId)
  if (!theme) {
    userThemes = await getUserTheme()
    theme = userThemes.find(theme => theme.id == themeId)
    if (!theme) {
      themeId = settingState.setting['common.isAutoTheme'] && shouldUseDarkColors ? 'china_ink' : 'green'
      theme = themes.find(theme => theme.id == themeId) as LX.Theme
    }
  }

  return theme
}
