export type ThemeTextPalette = LX.SurfaceTextPalette

/**
 * 20 套定制主题的全局文字色板。
 * 每套颜色取该主题五个界面背景（主界面 / 设置页 / 播放页 / 侧边栏 / 底部播放栏，
 * 按各自真实背景图与默认遮罩参数合成）中位亮度的最小值，并取该主题主色相近色相中
 * 满足中位对比度目标的最亮（最接近原主题色）值；7 个 token 对最暗界面的中位对比度
 * 均 >= 4.9:1，切换主题时全局文字颜色随主题切换，不铺底板、不改背景图与遮罩透明度。
 */
export const THEME_TEXT_PALETTES: Record<string, ThemeTextPalette> = {
  peach_summer: { main: '#533744', label: '#563e49', accent: '#851448', button: '#851448', success: '#0a4f27', warning: '#673904', danger: '#8c0f0f' },
  milk_room: { main: '#3b4159', label: '#494f65', accent: '#2847bd', button: '#2847bd', success: '#0c6933', warning: '#894b06', danger: '#b51414' },
  straw_hat: { main: '#263239', label: '#344148', accent: '#124d6e', button: '#124d6e', success: '#0b562a', warning: '#713e05', danger: '#951010' },
  silver_lace: { main: '#262f39', label: '#343f48', accent: '#164169', button: '#164169', success: '#094823', warning: '#5f3404', danger: '#800e0e' },
  cream_wolf: { main: '#634d42', label: '#625047', accent: '#843f1c', button: '#843f1c', success: '#0c5f2e', warning: '#7d4505', danger: '#a81313' },
  twin_tide: { main: '#533740', label: '#60464e', accent: '#a2224c', button: '#a2224c', success: '#0d6632', warning: '#844906', danger: '#b11414' },
  snow_cat: { main: '#543845', label: '#604652', accent: '#a0225e', button: '#a0225e', success: '#0c6431', warning: '#844906', danger: '#af1313' },
  violet_night: { main: '#24202f', label: '#342f41', accent: '#422097', button: '#422097', success: '#084422', warning: '#5b3204', danger: '#790e0e' },
  sakura_bunny: { main: '#462f3a', label: '#563e49', accent: '#911f54', button: '#911f54', success: '#0c5f2f', warning: '#7b4405', danger: '#a51212' },
  azure_noir: { main: '#2f3f46', label: '#3d4d54', accent: '#165671', button: '#165671', success: '#0c5d2d', warning: '#7a4305', danger: '#a31212' },
  violet_beach: { main: '#3a324b', label: '#484059', accent: '#5a28bd', button: '#5a28bd', success: '#0c5d2e', warning: '#784205', danger: '#a11212' },
  peach_candy: { main: '#5a3c48', label: '#664a55', accent: '#a02255', button: '#a02255', success: '#0d6430', warning: '#824805', danger: '#ac1313' },
  sea_maid: { main: '#242f36', label: '#313e44', accent: '#154965', button: '#154965', success: '#0a5128', warning: '#6b3b05', danger: '#8e1010' },
  night_aqua: { main: '#090c0e', label: '#0e1113', accent: '#051319', button: '#051319', success: '#03140a', warning: '#1b0f01', danger: '#290505' },
  dusk_pink: { main: '#1c1219', label: '#32242f', accent: '#5a134a', button: '#5a134a', success: '#08401f', warning: '#532e03', danger: '#700d0d' },
  pool_silver: { main: '#1e2b2c', label: '#2c3b3d', accent: '#0f474c', button: '#0f474c', success: '#094923', warning: '#603504', danger: '#830f0f' },
  starlight_cat: { main: '#0b0c11', label: '#20212c', accent: '#192274', button: '#192274', success: '#07391c', warning: '#4a2903', danger: '#670b0b' },
  moon_velvet: { main: '#353f50', label: '#434d5d', accent: '#2353a6', button: '#2353a6', success: '#0d6833', warning: '#864b06', danger: '#b31414' },
  twin_pearl: { main: '#493d5c', label: '#574c69', accent: '#6128bd', button: '#6128bd', success: '#0c6732', warning: '#874a06', danger: '#b11414' },
  candy_ribbon: { main: '#513641', label: '#5f454f', accent: '#8f1e4a', button: '#8f1e4a', success: '#0b582b', warning: '#733f05', danger: '#9a1111' },
}

const LIGHT_FALLBACK: ThemeTextPalette = {
  main: '#242424',
  label: '#454545',
  accent: '#0b57d0',
  button: '#0b57d0',
  success: '#0b5c2b',
  warning: '#7a4300',
  danger: '#a31212',
}

const DARK_FALLBACK: ThemeTextPalette = {
  main: '#f7f7f7',
  label: '#dcdcdc',
  accent: '#9ecbff',
  button: '#9ecbff',
  success: '#9be6ad',
  warning: '#ffd58a',
  danger: '#ffb4ab',
}

const BUILTIN_PALETTES: Record<string, ThemeTextPalette> = {
  green: { main: '#22352c', label: '#344a3f', accent: '#146c45', button: '#146c45', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
  china_ink: { main: '#202020', label: '#333333', accent: '#2f2f2f', button: '#2f2f2f', success: '#0b5c2b', warning: '#7a4300', danger: '#a31212' },
}

/**
 * 20 套带图主题五界面真实背景图的中位相对亮度（线性光空间，未叠加 tint 与遮罩），
 * 用于在用户调低任意界面遮罩浓度后按当前实际背景亮度重新计算该界面的文字色板。
 * 数值由离线亮度采样计算得出；改动背景图后需按同样的线性光中位亮度方法重新计算。
 */
export const THEME_SURFACE_RAW_LUMINANCE: Record<string, Partial<Record<'home' | 'settings' | 'play' | 'sidebar' | 'playerbar', number>>> = {
  china_ink: { home: 0.8388 },
  peach_summer: { home: 0.2867, settings: 0.4116, play: 0.6745, sidebar: 0.3056, playerbar: 0.4041 },
  milk_room: { home: 0.4556, settings: 0.491, play: 0.4656, sidebar: 0.971, playerbar: 0.5039 },
  straw_hat: { home: 0.3499, settings: 0.3563, play: 0.5276, sidebar: 0.3927, playerbar: 0.3924 },
  silver_lace: { home: 0.3394, settings: 0.3228, play: 0.1843, sidebar: 0.2444, playerbar: 0.2749 },
  cream_wolf: { home: 0.6942, settings: 0.9911, play: 0.4878, sidebar: 0.5764, playerbar: 0.5598 },
  twin_tide: { home: 0.4811, settings: 0.5215, play: 0.6941, sidebar: 0.6477, playerbar: 0.5056 },
  snow_cat: { home: 0.4343, settings: 0.495, play: 0.4321, sidebar: 0.5887, playerbar: 0.4306 },
  violet_night: { home: 0.1377, settings: 0.1385, play: 0.1883, sidebar: 0.1687, playerbar: 0.1737 },
  sakura_bunny: { home: 0.4215, settings: 0.3789, play: 0.2929, sidebar: 0.5035, playerbar: 0.3379 },
  azure_noir: { home: 0.5603, settings: 0.5279, play: 0.6786, sidebar: 0.5032, playerbar: 0.5139 },
  violet_beach: { home: 0.4739, settings: 0.3996, play: 0.5889, sidebar: 0.6199, playerbar: 0.5715 },
  peach_candy: { home: 0.6203, settings: 0.6115, play: 0.4975, sidebar: 0.6625, playerbar: 0.3973 },
  sea_maid: { home: 0.2999, settings: 0.2987, play: 0.512, sidebar: 0.3434, playerbar: 0.4554 },
  night_aqua: { home: 0.2896, settings: 0.0632, play: 0.1053, sidebar: 0.3014, playerbar: 0.0521 },
  dusk_pink: { home: 0.1992, settings: 0.1531, play: 0.2997, sidebar: 0.3225, playerbar: 0.2585 },
  pool_silver: { home: 0.2337, settings: 0.276, play: 0.238, sidebar: 0.2718, playerbar: 0.1932 },
  starlight_cat: { home: 0.3756, settings: 0.1396, play: 0.1285, sidebar: 0.619, playerbar: 0.1675 },
  moon_velvet: { home: 0.6166, settings: 0.5064, play: 0.5325, sidebar: 0.6609, playerbar: 0.4654 },
  twin_pearl: { home: 0.5682, settings: 0.5952, play: 0.5576, sidebar: 0.6088, playerbar: 0.5878 },
  candy_ribbon: { home: 0.328, settings: 0.5109, play: 0.5957, sidebar: 0.6118, playerbar: 0.5659 },
}

export interface ParsedColor {
  rgb: [number, number, number]
  alpha: number
}

export const parseCssColor = (color: string | undefined): ParsedColor | null => {
  if (!color) return null
  const text = color.trim()
  const rgbMatch = text.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,\s/]\s*([\d.]+))?\s*\)$/i)
  if (rgbMatch) {
    const alpha = rgbMatch[4] == null ? 1 : Number(rgbMatch[4])
    return {
      rgb: [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])],
      alpha: Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1,
    }
  }
  const hexMatch = text.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (hexMatch) {
    const hex = hexMatch[1].length === 3 ? hexMatch[1].split('').map(char => char + char).join('') : hexMatch[1]
    return {
      rgb: [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)],
      alpha: 1,
    }
  }
  return null
}

const srgbChannelToLinear = (value: number) => {
  const channel = Math.max(0, Math.min(255, value)) / 255
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

export const relativeLuminanceFromRgb = (rgb: [number, number, number]) =>
  0.2126 * srgbChannelToLinear(rgb[0]) + 0.7152 * srgbChannelToLinear(rgb[1]) + 0.0722 * srgbChannelToLinear(rgb[2])

export const relativeLuminanceFromColor = (color: string | undefined) => {
  const parsed = parseCssColor(color)
  return parsed ? relativeLuminanceFromRgb(parsed.rgb) : null
}

export const contrastRatio = (luminanceA: number, luminanceB: number) =>
  (Math.max(luminanceA, luminanceB) + 0.05) / (Math.min(luminanceA, luminanceB) + 0.05)

const rgbToHexColor = ([r, g, b]: [number, number, number]) => {
  const toHex = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

/** 默认遮罩下既有色板已满足安全线（审计口径 >=4.6:1）则原样保留，避免无故改变已验收配色 */
const SAFE_CONTRAST = 4.6
const ADJUST_TARGET_CONTRAST = 4.8

const ensureTokenContrast = (color: string, backgroundColorLuminance: number): string => {
  const parsed = parseCssColor(color)
  if (!parsed) return color
  const currentLuminance = relativeLuminanceFromRgb(parsed.rgb)
  if (contrastRatio(currentLuminance, backgroundColorLuminance) >= SAFE_CONTRAST) return color

  const darkContrast = contrastRatio(0, backgroundColorLuminance)
  const lightContrast = contrastRatio(1, backgroundColorLuminance)
  const targetChannel = lightContrast > darkContrast ? 255 : 0
  let chosen = rgbToHexColor([targetChannel, targetChannel, targetChannel])
  for (let step = 2; step <= 50; step += 1) {
    const t = step / 50
    const rgb: [number, number, number] = [
      parsed.rgb[0] + (targetChannel - parsed.rgb[0]) * t,
      parsed.rgb[1] + (targetChannel - parsed.rgb[1]) * t,
      parsed.rgb[2] + (targetChannel - parsed.rgb[2]) * t,
    ]
    if (contrastRatio(relativeLuminanceFromRgb(rgb), backgroundColorLuminance) >= ADJUST_TARGET_CONTRAST) {
      chosen = rgbToHexColor(rgb)
      break
    }
  }
  return chosen
}

/**
 * 按指定界面当前实际背景亮度校正色板：只在原色对背景对比度不足 4.6:1 时
 * 沿原色相向黑/白方向移动最小幅度，保证文字可读且不铺底板、不改背景。
 */
export const resolveThemeTextPalette = (seed: ThemeTextPalette, backgroundColorLuminance: number): ThemeTextPalette => {
  return {
    main: ensureTokenContrast(seed.main, backgroundColorLuminance),
    label: ensureTokenContrast(seed.label, backgroundColorLuminance),
    accent: ensureTokenContrast(seed.accent, backgroundColorLuminance),
    button: ensureTokenContrast(seed.button, backgroundColorLuminance),
    success: ensureTokenContrast(seed.success, backgroundColorLuminance),
    warning: ensureTokenContrast(seed.warning, backgroundColorLuminance),
    danger: ensureTokenContrast(seed.danger, backgroundColorLuminance),
  }
}

export const getThemeTextPalette = (id: string, isDark: boolean, primaryColor?: string): ThemeTextPalette => {
  if (id === 'custom') {
    const palette = { ...(isDark ? DARK_FALLBACK : LIGHT_FALLBACK) }
    const primary = parseCssColor(primaryColor)
    if (primary) {
      const hex = rgbToHexColor(primary.rgb)
      palette.accent = hex
      palette.button = hex
    }
    return palette
  }
  return THEME_TEXT_PALETTES[id] ?? BUILTIN_PALETTES[id] ?? (isDark ? DARK_FALLBACK : LIGHT_FALLBACK)
}
