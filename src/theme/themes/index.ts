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
} as const


export const PLAYERBAR_BG_IMAGES = {
  'theme_peach_summer_playerbar.jpg': require('./images/theme_peach_summer_playerbar.jpg') as ImageSourcePropType,
  'theme_milk_room_playerbar.jpg': require('./images/theme_milk_room_playerbar.jpg') as ImageSourcePropType,
  'theme_straw_hat_playerbar.jpg': require('./images/theme_straw_hat_playerbar.jpg') as ImageSourcePropType,
  'theme_silver_lace_playerbar.jpg': require('./images/theme_silver_lace_playerbar.jpg') as ImageSourcePropType,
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
