import { ThemeContext } from './state'
import { useTheme } from './hook'

export const createSurfaceTheme = (theme: LX.ActiveTheme, surface: LX.ThemeSurface): LX.ActiveTheme => {
  const palette = theme['surface-text-palettes']?.[surface]
  if (!palette) return theme
  return {
    ...theme,
    'c-font': palette.main,
    'c-font-label': palette.label,
    'c-primary-font': palette.accent,
    'c-primary-font-hover': palette.accent,
    'c-primary-font-active': palette.accent,
    'c-font-success': palette.success,
    'c-font-warning': palette.warning,
    'c-font-danger': palette.danger,
    'c-button-font': palette.button,
    'c-button-font-selected': palette.button,
    'c-badge-primary': palette.accent,
    'c-badge-secondary': palette.label,
    'c-badge-tertiary': palette.warning,
    ...(surface === 'content'
      ? {
          'settings-font-main': palette.main,
          'settings-font-label': palette.label,
          'settings-accent-font': palette.accent,
          'settings-button-font': palette.button,
          'settings-success-font': palette.success,
          'settings-warning-font': palette.warning,
          'settings-danger-font': palette.danger,
        }
      : {}),
  }
}

/** 界面级文字色板作用域：播放页 / 侧边栏 / 底部播放栏 / 弹窗卡片各自按当前背景使用对应文字色 */
export const useSurfaceTheme = (surface: LX.ThemeSurface): LX.ActiveTheme => {
  const theme = useTheme()
  return createSurfaceTheme(theme, surface)
}

export const SurfaceTextTheme = ({ surface, children }: { surface: LX.ThemeSurface, children: React.ReactNode }) => {
  const surfaceTheme = useSurfaceTheme(surface)
  return <ThemeContext.Provider value={surfaceTheme}>{children}</ThemeContext.Provider>
}
