/* eslint-disable @typescript-eslint/no-var-requires */
import { getUserTheme, saveUserTheme } from '@/utils/data'
import themes from '@/theme/themes/themes'
import settingState from '@/store/setting/state'
import themeState from '@/store/theme/state'
import { isUrl } from '@/utils'
import { privateStorageDirectoryPath } from '@/utils/fs'
import { type ImageSourcePropType } from 'react-native'

export const BG_IMAGES = {
  'china_ink.jpg': require('./images/china_ink.jpg') as ImageSourcePropType,
  'theme_peach_summer.jpg': require('./images/theme_peach_summer.jpg') as ImageSourcePropType,
  'theme_milk_room.jpg': require('./images/theme_milk_room.jpg') as ImageSourcePropType,
  'theme_straw_hat.jpg': require('./images/theme_straw_hat.jpg') as ImageSourcePropType,
  'theme_silver_lace.jpg': require('./images/theme_silver_lace.jpg') as ImageSourcePropType,
  'theme_cream_wolf.jpg': require('./images/theme_cream_wolf.jpg') as ImageSourcePropType,
  'theme_twin_tide.jpg': require('./images/theme_twin_tide.jpg') as ImageSourcePropType,
  'theme_snow_cat.jpg': require('./images/theme_snow_cat.jpg') as ImageSourcePropType,
  'theme_violet_night.jpg': require('./images/theme_violet_night.jpg') as ImageSourcePropType,
  'theme_sakura_bunny.jpg': require('./images/theme_sakura_bunny.jpg') as ImageSourcePropType,
  'theme_azure_noir.jpg': require('./images/theme_azure_noir.jpg') as ImageSourcePropType,
  'theme_violet_beach.jpg': require('./images/theme_violet_beach.jpg') as ImageSourcePropType,
  'theme_peach_candy.jpg': require('./images/theme_peach_candy.jpg') as ImageSourcePropType,
  'theme_sea_maid.jpg': require('./images/theme_sea_maid.jpg') as ImageSourcePropType,
  'theme_night_aqua.jpg': require('./images/theme_night_aqua.jpg') as ImageSourcePropType,
  'theme_dusk_pink.jpg': require('./images/theme_dusk_pink.jpg') as ImageSourcePropType,
  'theme_pool_silver.jpg': require('./images/theme_pool_silver.jpg') as ImageSourcePropType,
  'theme_starlight_cat.jpg': require('./images/theme_starlight_cat.jpg') as ImageSourcePropType,
  'theme_moon_velvet.jpg': require('./images/theme_moon_velvet.jpg') as ImageSourcePropType,
  'theme_twin_pearl.jpg': require('./images/theme_twin_pearl.jpg') as ImageSourcePropType,
  'theme_candy_ribbon.jpg': require('./images/theme_candy_ribbon.jpg') as ImageSourcePropType,
} as const

// 主题选择页专用小缩略图：避免一次解码 21 张 1080×1920 全尺寸主图造成内存压力和缩略图空白
export const BG_THUMB_IMAGES: Record<string, ImageSourcePropType> = {
  china_ink: require('./images/china_ink_thumb.jpg') as ImageSourcePropType,
  peach_summer: require('./images/theme_peach_summer_thumb.jpg') as ImageSourcePropType,
  milk_room: require('./images/theme_milk_room_thumb.jpg') as ImageSourcePropType,
  straw_hat: require('./images/theme_straw_hat_thumb.jpg') as ImageSourcePropType,
  silver_lace: require('./images/theme_silver_lace_thumb.jpg') as ImageSourcePropType,
  cream_wolf: require('./images/theme_cream_wolf_thumb.jpg') as ImageSourcePropType,
  twin_tide: require('./images/theme_twin_tide_thumb.jpg') as ImageSourcePropType,
  snow_cat: require('./images/theme_snow_cat_thumb.jpg') as ImageSourcePropType,
  violet_night: require('./images/theme_violet_night_thumb.jpg') as ImageSourcePropType,
  sakura_bunny: require('./images/theme_sakura_bunny_thumb.jpg') as ImageSourcePropType,
  azure_noir: require('./images/theme_azure_noir_thumb.jpg') as ImageSourcePropType,
  violet_beach: require('./images/theme_violet_beach_thumb.jpg') as ImageSourcePropType,
  peach_candy: require('./images/theme_peach_candy_thumb.jpg') as ImageSourcePropType,
  sea_maid: require('./images/theme_sea_maid_thumb.jpg') as ImageSourcePropType,
  night_aqua: require('./images/theme_night_aqua_thumb.jpg') as ImageSourcePropType,
  dusk_pink: require('./images/theme_dusk_pink_thumb.jpg') as ImageSourcePropType,
  pool_silver: require('./images/theme_pool_silver_thumb.jpg') as ImageSourcePropType,
  starlight_cat: require('./images/theme_starlight_cat_thumb.jpg') as ImageSourcePropType,
  moon_velvet: require('./images/theme_moon_velvet_thumb.jpg') as ImageSourcePropType,
  twin_pearl: require('./images/theme_twin_pearl_thumb.jpg') as ImageSourcePropType,
  candy_ribbon: require('./images/theme_candy_ribbon_thumb.jpg') as ImageSourcePropType,
}


export const PLAYERBAR_BG_IMAGES = {
  'theme_peach_summer_playerbar.jpg': require('./images/theme_peach_summer_playerbar.jpg') as ImageSourcePropType,
  'theme_milk_room_playerbar.jpg': require('./images/theme_milk_room_playerbar.jpg') as ImageSourcePropType,
  'theme_straw_hat_playerbar.jpg': require('./images/theme_straw_hat_playerbar.jpg') as ImageSourcePropType,
  'theme_silver_lace_playerbar.jpg': require('./images/theme_silver_lace_playerbar.jpg') as ImageSourcePropType,
  'theme_cream_wolf_playerbar.jpg': require('./images/theme_cream_wolf_playerbar.jpg') as ImageSourcePropType,
  'theme_twin_tide_playerbar.jpg': require('./images/theme_twin_tide_playerbar.jpg') as ImageSourcePropType,
  'theme_snow_cat_playerbar.jpg': require('./images/theme_snow_cat_playerbar.jpg') as ImageSourcePropType,
  'theme_violet_night_playerbar.jpg': require('./images/theme_violet_night_playerbar.jpg') as ImageSourcePropType,
  'theme_sakura_bunny_playerbar.jpg': require('./images/theme_sakura_bunny_playerbar.jpg') as ImageSourcePropType,
  'theme_azure_noir_playerbar.jpg': require('./images/theme_azure_noir_playerbar.jpg') as ImageSourcePropType,
  'theme_violet_beach_playerbar.jpg': require('./images/theme_violet_beach_playerbar.jpg') as ImageSourcePropType,
  'theme_peach_candy_playerbar.jpg': require('./images/theme_peach_candy_playerbar.jpg') as ImageSourcePropType,
  'theme_sea_maid_playerbar.jpg': require('./images/theme_sea_maid_playerbar.jpg') as ImageSourcePropType,
  'theme_night_aqua_playerbar.jpg': require('./images/theme_night_aqua_playerbar.jpg') as ImageSourcePropType,
  'theme_dusk_pink_playerbar.jpg': require('./images/theme_dusk_pink_playerbar.jpg') as ImageSourcePropType,
  'theme_pool_silver_playerbar.jpg': require('./images/theme_pool_silver_playerbar.jpg') as ImageSourcePropType,
  'theme_starlight_cat_playerbar.jpg': require('./images/theme_starlight_cat_playerbar.jpg') as ImageSourcePropType,
  'theme_moon_velvet_playerbar.jpg': require('./images/theme_moon_velvet_playerbar.jpg') as ImageSourcePropType,
  'theme_twin_pearl_playerbar.jpg': require('./images/theme_twin_pearl_playerbar.jpg') as ImageSourcePropType,
  'theme_candy_ribbon_playerbar.jpg': require('./images/theme_candy_ribbon_playerbar.jpg') as ImageSourcePropType,
} as const


export const SURFACE_BG_IMAGES = {
  'theme_peach_summer_sidebar.jpg': require('./images/theme_peach_summer_sidebar.jpg') as ImageSourcePropType,
  'theme_milk_room_sidebar.jpg': require('./images/theme_milk_room_sidebar.jpg') as ImageSourcePropType,
  'theme_straw_hat_sidebar.jpg': require('./images/theme_straw_hat_sidebar.jpg') as ImageSourcePropType,
  'theme_silver_lace_sidebar.jpg': require('./images/theme_silver_lace_sidebar.jpg') as ImageSourcePropType,
  'theme_peach_summer_play.jpg': require('./images/theme_peach_summer_play.jpg') as ImageSourcePropType,
  'theme_milk_room_play.jpg': require('./images/theme_milk_room_play.jpg') as ImageSourcePropType,
  'theme_straw_hat_play.jpg': require('./images/theme_straw_hat_play.jpg') as ImageSourcePropType,
  'theme_silver_lace_play.jpg': require('./images/theme_silver_lace_play.jpg') as ImageSourcePropType,
  'theme_peach_summer_settings.jpg': require('./images/theme_peach_summer_settings.jpg') as ImageSourcePropType,
  'theme_milk_room_settings.jpg': require('./images/theme_milk_room_settings.jpg') as ImageSourcePropType,
  'theme_straw_hat_settings.jpg': require('./images/theme_straw_hat_settings.jpg') as ImageSourcePropType,
  'theme_silver_lace_settings.jpg': require('./images/theme_silver_lace_settings.jpg') as ImageSourcePropType,
  'theme_cream_wolf_sidebar.jpg': require('./images/theme_cream_wolf_sidebar.jpg') as ImageSourcePropType,
  'theme_twin_tide_sidebar.jpg': require('./images/theme_twin_tide_sidebar.jpg') as ImageSourcePropType,
  'theme_snow_cat_sidebar.jpg': require('./images/theme_snow_cat_sidebar.jpg') as ImageSourcePropType,
  'theme_violet_night_sidebar.jpg': require('./images/theme_violet_night_sidebar.jpg') as ImageSourcePropType,
  'theme_sakura_bunny_sidebar.jpg': require('./images/theme_sakura_bunny_sidebar.jpg') as ImageSourcePropType,
  'theme_azure_noir_sidebar.jpg': require('./images/theme_azure_noir_sidebar.jpg') as ImageSourcePropType,
  'theme_violet_beach_sidebar.jpg': require('./images/theme_violet_beach_sidebar.jpg') as ImageSourcePropType,
  'theme_peach_candy_sidebar.jpg': require('./images/theme_peach_candy_sidebar.jpg') as ImageSourcePropType,
  'theme_sea_maid_sidebar.jpg': require('./images/theme_sea_maid_sidebar.jpg') as ImageSourcePropType,
  'theme_night_aqua_sidebar.jpg': require('./images/theme_night_aqua_sidebar.jpg') as ImageSourcePropType,
  'theme_dusk_pink_sidebar.jpg': require('./images/theme_dusk_pink_sidebar.jpg') as ImageSourcePropType,
  'theme_pool_silver_sidebar.jpg': require('./images/theme_pool_silver_sidebar.jpg') as ImageSourcePropType,
  'theme_starlight_cat_sidebar.jpg': require('./images/theme_starlight_cat_sidebar.jpg') as ImageSourcePropType,
  'theme_cream_wolf_play.jpg': require('./images/theme_cream_wolf_play.jpg') as ImageSourcePropType,
  'theme_twin_tide_play.jpg': require('./images/theme_twin_tide_play.jpg') as ImageSourcePropType,
  'theme_snow_cat_play.jpg': require('./images/theme_snow_cat_play.jpg') as ImageSourcePropType,
  'theme_violet_night_play.jpg': require('./images/theme_violet_night_play.jpg') as ImageSourcePropType,
  'theme_sakura_bunny_play.jpg': require('./images/theme_sakura_bunny_play.jpg') as ImageSourcePropType,
  'theme_azure_noir_play.jpg': require('./images/theme_azure_noir_play.jpg') as ImageSourcePropType,
  'theme_violet_beach_play.jpg': require('./images/theme_violet_beach_play.jpg') as ImageSourcePropType,
  'theme_peach_candy_play.jpg': require('./images/theme_peach_candy_play.jpg') as ImageSourcePropType,
  'theme_sea_maid_play.jpg': require('./images/theme_sea_maid_play.jpg') as ImageSourcePropType,
  'theme_night_aqua_play.jpg': require('./images/theme_night_aqua_play.jpg') as ImageSourcePropType,
  'theme_dusk_pink_play.jpg': require('./images/theme_dusk_pink_play.jpg') as ImageSourcePropType,
  'theme_pool_silver_play.jpg': require('./images/theme_pool_silver_play.jpg') as ImageSourcePropType,
  'theme_starlight_cat_play.jpg': require('./images/theme_starlight_cat_play.jpg') as ImageSourcePropType,
  'theme_cream_wolf_settings.jpg': require('./images/theme_cream_wolf_settings.jpg') as ImageSourcePropType,
  'theme_twin_tide_settings.jpg': require('./images/theme_twin_tide_settings.jpg') as ImageSourcePropType,
  'theme_snow_cat_settings.jpg': require('./images/theme_snow_cat_settings.jpg') as ImageSourcePropType,
  'theme_violet_night_settings.jpg': require('./images/theme_violet_night_settings.jpg') as ImageSourcePropType,
  'theme_sakura_bunny_settings.jpg': require('./images/theme_sakura_bunny_settings.jpg') as ImageSourcePropType,
  'theme_azure_noir_settings.jpg': require('./images/theme_azure_noir_settings.jpg') as ImageSourcePropType,
  'theme_violet_beach_settings.jpg': require('./images/theme_violet_beach_settings.jpg') as ImageSourcePropType,
  'theme_peach_candy_settings.jpg': require('./images/theme_peach_candy_settings.jpg') as ImageSourcePropType,
  'theme_sea_maid_settings.jpg': require('./images/theme_sea_maid_settings.jpg') as ImageSourcePropType,
  'theme_night_aqua_settings.jpg': require('./images/theme_night_aqua_settings.jpg') as ImageSourcePropType,
  'theme_dusk_pink_settings.jpg': require('./images/theme_dusk_pink_settings.jpg') as ImageSourcePropType,
  'theme_pool_silver_settings.jpg': require('./images/theme_pool_silver_settings.jpg') as ImageSourcePropType,
  'theme_starlight_cat_settings.jpg': require('./images/theme_starlight_cat_settings.jpg') as ImageSourcePropType,
  'theme_moon_velvet_sidebar.jpg': require('./images/theme_moon_velvet_sidebar.jpg') as ImageSourcePropType,
  'theme_twin_pearl_sidebar.jpg': require('./images/theme_twin_pearl_sidebar.jpg') as ImageSourcePropType,
  'theme_candy_ribbon_sidebar.jpg': require('./images/theme_candy_ribbon_sidebar.jpg') as ImageSourcePropType,
  'theme_moon_velvet_play.jpg': require('./images/theme_moon_velvet_play.jpg') as ImageSourcePropType,
  'theme_twin_pearl_play.jpg': require('./images/theme_twin_pearl_play.jpg') as ImageSourcePropType,
  'theme_candy_ribbon_play.jpg': require('./images/theme_candy_ribbon_play.jpg') as ImageSourcePropType,
  'theme_moon_velvet_settings.jpg': require('./images/theme_moon_velvet_settings.jpg') as ImageSourcePropType,
  'theme_twin_pearl_settings.jpg': require('./images/theme_twin_pearl_settings.jpg') as ImageSourcePropType,
  'theme_candy_ribbon_settings.jpg': require('./images/theme_candy_ribbon_settings.jpg') as ImageSourcePropType,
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

  return {
    id: theme.id,
    name: theme.name,
    isDark: theme.isDark,
    ...theme.config.themeColors,
    ...extInfo,
    'c-font': theme.config.themeColors['c-850'],
    'c-font-label': theme.config.themeColors['c-450'],
    'c-primary-font': theme.config.themeColors['c-primary'],
    'c-primary-font-hover': theme.config.themeColors['c-primary-alpha-300'],
    'c-primary-font-active': theme.config.themeColors['c-primary-dark-100-alpha-200'],
    'c-primary-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-primary-background-hover': theme.config.themeColors['c-primary-light-300-alpha-800'],
    'c-primary-background-active': theme.config.themeColors['c-primary-light-100-alpha-800'],
    'c-primary-input-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-font': theme.config.themeColors['c-primary-alpha-100'],
    'c-button-font-selected': theme.config.themeColors['c-primary-dark-100-alpha-100'],
    'c-button-background': theme.config.themeColors['c-primary-light-400-alpha-700'],
    'c-button-background-selected': theme.config.themeColors['c-primary-alpha-600'],
    'c-button-background-hover': theme.config.themeColors['c-primary-light-300-alpha-600'],
    'c-button-background-active': theme.config.themeColors['c-primary-light-100-alpha-600'],
    'c-list-header-border-bottom': theme.config.themeColors['c-primary-alpha-900'],
    'c-content-background': extInfo['skin-content-background'] ?? theme.config.themeColors['c-primary-light-1000'],
    'c-border-background': theme.config.themeColors['c-primary-light-100-alpha-700'],
    'playerbar-bg-overlay-opacity': playerbarBgOpacity / 100,
    'sidebar-bg-overlay-opacity': sidebarBgOpacity / 100,
    'play-main-background': scaleSurfaceMainBackground(playBgImg, playBgOpacity),
    'settings-main-background': scaleSurfaceMainBackground(settingsBgImg, settingsBgOpacity),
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
