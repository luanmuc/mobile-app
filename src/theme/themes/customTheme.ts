const DEFAULT_PRIMARY_RGB: [number, number, number] = [77, 175, 124]

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const RGB_Linear_Shade = (percent: number, color: string) => {
  const parts = color.split(',')
  const negative = percent < 0
  const t = negative ? 0 : 255 * percent
  const p = negative ? 1 + percent : 1 - percent
  const r = parts[0][3] == 'a' ? parts[0].slice(5) : parts[0].slice(4)
  const alpha = parts[3]
  return `rgb${alpha ? 'a(' : '('}${Math.round(parseInt(r, 10) * p + t)},${Math.round(parseInt(parts[1], 10) * p + t)},${Math.round(parseInt(parts[2], 10) * p + t)}${alpha ? `,${alpha}` : ')'}`
}

const RGB_Alpha_Shade = (percent: number, color: string) => {
  const parts = color.split(',')
  const negative = percent < 0
  let r = parts[0][3] == 'a' ? parts[0].slice(5) : parts[0].slice(4)
  const g = parseInt(parts[1], 10)
  const b = parseInt(parts[2], 10)
  let alpha: number
  if (parts[3] != null) {
    alpha = parseFloat(parts[3])
    alpha = alpha - (negative ? (1 - alpha) * percent : alpha * percent)
    alpha = negative ? Math.max(0, alpha) : Math.min(1, alpha)
  } else {
    alpha = 1 - percent
    alpha = Math.min(1, alpha)
  }
  r = String(parseInt(r, 10))
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`
}

const createFontDarkColors = (fontColor: string) => {
  const colors: Record<string, string> = { 'c-1000': fontColor }
  let current = fontColor
  for (let index = 1; index < 21; index += 1) {
    current = RGB_Linear_Shade(-0.05, current)
    colors[`c-${String(1000 - 50 * index).padStart(3, '0')}`] = current
  }
  return colors
}

const createFontColors = (fontColor: string | null | undefined, isDark: boolean) => {
  const baseFont = fontColor ?? (isDark ? 'rgb(229, 229, 229)' : 'rgb(33, 33, 33)')
  if (isDark) return createFontDarkColors(baseFont)
  const colors: Record<string, string> = { 'c-1000': baseFont }
  for (let index = 1; index < 21; index += 1) {
    colors[`c-${String(1000 - 50 * index).padStart(3, '0')}`] = RGB_Linear_Shade(0.05 * index, baseFont)
  }
  return colors
}

/**
 * 生成自定义主题的完整配色表，算法与原版 createThemeColors 保持一致。
 */
const createThemeColors = (rgbaColor: string, fontRgbaColor: string, isDark: boolean) => {
  const colors: Record<string, string> = { 'c-primary': rgbaColor }

  let preColor = rgbaColor
  for (let i = 1; i < 11; i += 1) {
    preColor = RGB_Linear_Shade(isDark ? 0.2 : -0.1, preColor)
    colors[`c-primary-dark-${i * 100}`] = preColor
    for (let j = 1; j < 10; j += 1) {
      colors[`c-primary-dark-${i * 100}-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
      colors[`c-primary-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, rgbaColor)
    }
  }
  preColor = rgbaColor
  for (let i = 1; i < 10; i += 1) {
    preColor = RGB_Linear_Shade(isDark ? -0.1 : 0.2, preColor)
    colors[`c-primary-light-${i * 100}`] = preColor
    for (let j = 1; j < 10; j += 1) {
      colors[`c-primary-light-${i * 100}-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
    }
  }
  preColor = RGB_Linear_Shade(isDark ? -0.35 : 1, preColor)
  colors['c-primary-light-1000'] = preColor
  for (let j = 1; j < 10; j += 1) {
    colors[`c-primary-light-1000-alpha-${j * 100}`] = RGB_Alpha_Shade(0.1 * j, preColor)
  }
  colors['c-theme'] = isDark ? colors['c-primary-light-900'] : rgbaColor

  return { ...colors, ...createFontColors(fontRgbaColor, isDark) } as unknown as LX.Theme['config']['themeColors']
}

export type CustomThemePrimary = [number, number, number]

export const defaultPrimaryRgb = (): CustomThemePrimary => [...DEFAULT_PRIMARY_RGB]

export const rgbToCss = ([r, g, b]: CustomThemePrimary) => `rgb(${r}, ${g}, ${b})`

export const rgbToHex = ([r, g, b]: CustomThemePrimary) =>
  `#${[r, g, b].map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`

export const parsePrimaryRgb = (color: string | undefined): CustomThemePrimary => {
  if (!color) return defaultPrimaryRgb()
  const rgbMatch = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (rgbMatch) {
    return [
      clamp(Math.round(Number(rgbMatch[1])), 0, 255),
      clamp(Math.round(Number(rgbMatch[2])), 0, 255),
      clamp(Math.round(Number(rgbMatch[3])), 0, 255),
    ]
  }
  const hexMatch = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (hexMatch) {
    const hex = hexMatch[1].length === 3 ? hexMatch[1].split('').map((char) => char + char).join('') : hexMatch[1]
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
  }
  return defaultPrimaryRgb()
}

export const createCustomTheme = ({
  name,
  primaryRgb,
  isDark,
  bgImage,
}: {
  name: string
  primaryRgb: CustomThemePrimary
  isDark: boolean
  bgImage: string
}): LX.Theme => {
  const primary = rgbToCss(primaryRgb)
  const hasBg = !!bgImage
  const extInfo: Record<string, string> = {
    'c-app-background': isDark ? 'rgba(0, 0, 0, 0)' : 'var(c-primary-light-600-alpha-700)',
    'c-main-background': hasBg
      ? isDark
        ? 'rgba(19, 19, 19, 0.85)'
        : 'rgba(255, 255, 255, 0.85)'
      : isDark
        ? 'rgba(19, 19, 19, 0.95)'
        : 'rgba(255, 255, 255, 1)',
    'bg-image': bgImage,
    'bg-image-position': 'center',
    'bg-image-size': 'cover',
    'c-badge-primary': isDark ? 'var(c-primary-dark-200)' : 'var(c-primary)',
    'c-badge-secondary': isDark ? 'var(c-primary)' : 'var(c-primary-light-100)',
    'c-badge-tertiary': isDark ? 'var(c-primary-dark-300)' : 'var(c-primary-dark-100-alpha-300)',
  }

  const theme = {
    id: 'custom',
    name,
    isCustom: true,
    isDark,
    config: {
      themeColors: createThemeColors(primary, isDark ? 'rgb(255, 255, 255)' : 'rgb(33, 33, 33)', isDark),
      extInfo,
    },
  } as unknown as LX.Theme
  return theme
}
