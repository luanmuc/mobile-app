import type { ImageSourcePropType } from 'react-native'

declare global {
  namespace LX {
    interface ThemeColors {
      'c-000': string
      'c-050': string
      'c-100': string
      'c-150': string
      'c-200': string
      'c-250': string
      'c-300': string
      'c-350': string
      'c-400': string
      'c-450': string
      'c-500': string
      'c-550': string
      'c-600': string
      'c-650': string
      'c-700': string
      'c-750': string
      'c-800': string
      'c-850': string
      'c-900': string
      'c-950': string
      'c-1000': string


      'c-theme': string

      'c-primary': string
      'c-primary-alpha-100': string
      'c-primary-alpha-200': string
      'c-primary-alpha-300': string
      'c-primary-alpha-400': string
      'c-primary-alpha-500': string
      'c-primary-alpha-600': string
      'c-primary-alpha-700': string
      'c-primary-alpha-800': string
      'c-primary-alpha-900': string

      'c-primary-dark-100': string
      'c-primary-dark-100-alpha-100': string
      'c-primary-dark-100-alpha-200': string
      'c-primary-dark-100-alpha-300': string
      'c-primary-dark-100-alpha-400': string
      'c-primary-dark-100-alpha-500': string
      'c-primary-dark-100-alpha-600': string
      'c-primary-dark-100-alpha-700': string
      'c-primary-dark-100-alpha-800': string
      'c-primary-dark-100-alpha-900': string

      'c-primary-dark-200': string
      'c-primary-dark-200-alpha-100': string
      'c-primary-dark-200-alpha-200': string
      'c-primary-dark-200-alpha-300': string
      'c-primary-dark-200-alpha-400': string
      'c-primary-dark-200-alpha-500': string
      'c-primary-dark-200-alpha-600': string
      'c-primary-dark-200-alpha-700': string
      'c-primary-dark-200-alpha-800': string
      'c-primary-dark-200-alpha-900': string

      'c-primary-dark-300': string
      'c-primary-dark-300-alpha-100': string
      'c-primary-dark-300-alpha-200': string
      'c-primary-dark-300-alpha-300': string
      'c-primary-dark-300-alpha-400': string
      'c-primary-dark-300-alpha-500': string
      'c-primary-dark-300-alpha-600': string
      'c-primary-dark-300-alpha-700': string
      'c-primary-dark-300-alpha-800': string
      'c-primary-dark-300-alpha-900': string

      'c-primary-dark-400': string
      'c-primary-dark-400-alpha-100': string
      'c-primary-dark-400-alpha-200': string
      'c-primary-dark-400-alpha-300': string
      'c-primary-dark-400-alpha-400': string
      'c-primary-dark-400-alpha-500': string
      'c-primary-dark-400-alpha-600': string
      'c-primary-dark-400-alpha-700': string
      'c-primary-dark-400-alpha-800': string
      'c-primary-dark-400-alpha-900': string

      'c-primary-dark-500': string
      'c-primary-dark-500-alpha-100': string
      'c-primary-dark-500-alpha-200': string
      'c-primary-dark-500-alpha-300': string
      'c-primary-dark-500-alpha-400': string
      'c-primary-dark-500-alpha-500': string
      'c-primary-dark-500-alpha-600': string
      'c-primary-dark-500-alpha-700': string
      'c-primary-dark-500-alpha-800': string
      'c-primary-dark-500-alpha-900': string

      'c-primary-dark-600': string
      'c-primary-dark-600-alpha-100': string
      'c-primary-dark-600-alpha-200': string
      'c-primary-dark-600-alpha-300': string
      'c-primary-dark-600-alpha-400': string
      'c-primary-dark-600-alpha-500': string
      'c-primary-dark-600-alpha-600': string
      'c-primary-dark-600-alpha-700': string
      'c-primary-dark-600-alpha-800': string
      'c-primary-dark-600-alpha-900': string

      'c-primary-dark-700': string
      'c-primary-dark-700-alpha-100': string
      'c-primary-dark-700-alpha-200': string
      'c-primary-dark-700-alpha-300': string
      'c-primary-dark-700-alpha-400': string
      'c-primary-dark-700-alpha-500': string
      'c-primary-dark-700-alpha-600': string
      'c-primary-dark-700-alpha-700': string
      'c-primary-dark-700-alpha-800': string
      'c-primary-dark-700-alpha-900': string

      'c-primary-dark-800': string
      'c-primary-dark-800-alpha-100': string
      'c-primary-dark-800-alpha-200': string
      'c-primary-dark-800-alpha-300': string
      'c-primary-dark-800-alpha-400': string
      'c-primary-dark-800-alpha-500': string
      'c-primary-dark-800-alpha-600': string
      'c-primary-dark-800-alpha-700': string
      'c-primary-dark-800-alpha-800': string
      'c-primary-dark-800-alpha-900': string

      'c-primary-dark-900': string
      'c-primary-dark-900-alpha-100': string
      'c-primary-dark-900-alpha-200': string
      'c-primary-dark-900-alpha-300': string
      'c-primary-dark-900-alpha-400': string
      'c-primary-dark-900-alpha-500': string
      'c-primary-dark-900-alpha-600': string
      'c-primary-dark-900-alpha-700': string
      'c-primary-dark-900-alpha-800': string
      'c-primary-dark-900-alpha-900': string

      'c-primary-dark-1000': string
      'c-primary-dark-1000-alpha-100': string
      'c-primary-dark-1000-alpha-200': string
      'c-primary-dark-1000-alpha-300': string
      'c-primary-dark-1000-alpha-400': string
      'c-primary-dark-1000-alpha-500': string
      'c-primary-dark-1000-alpha-600': string
      'c-primary-dark-1000-alpha-700': string
      'c-primary-dark-1000-alpha-800': string
      'c-primary-dark-1000-alpha-900': string

      'c-primary-light-100': string
      'c-primary-light-100-alpha-100': string
      'c-primary-light-100-alpha-200': string
      'c-primary-light-100-alpha-300': string
      'c-primary-light-100-alpha-400': string
      'c-primary-light-100-alpha-500': string
      'c-primary-light-100-alpha-600': string
      'c-primary-light-100-alpha-700': string
      'c-primary-light-100-alpha-800': string
      'c-primary-light-100-alpha-900': string

      'c-primary-light-200': string
      'c-primary-light-200-alpha-100': string
      'c-primary-light-200-alpha-200': string
      'c-primary-light-200-alpha-300': string
      'c-primary-light-200-alpha-400': string
      'c-primary-light-200-alpha-500': string
      'c-primary-light-200-alpha-600': string
      'c-primary-light-200-alpha-700': string
      'c-primary-light-200-alpha-800': string
      'c-primary-light-200-alpha-900': string

      'c-primary-light-300': string
      'c-primary-light-300-alpha-100': string
      'c-primary-light-300-alpha-200': string
      'c-primary-light-300-alpha-300': string
      'c-primary-light-300-alpha-400': string
      'c-primary-light-300-alpha-500': string
      'c-primary-light-300-alpha-600': string
      'c-primary-light-300-alpha-700': string
      'c-primary-light-300-alpha-800': string
      'c-primary-light-300-alpha-900': string

      'c-primary-light-400': string
      'c-primary-light-400-alpha-100': string
      'c-primary-light-400-alpha-200': string
      'c-primary-light-400-alpha-300': string
      'c-primary-light-400-alpha-400': string
      'c-primary-light-400-alpha-500': string
      'c-primary-light-400-alpha-600': string
      'c-primary-light-400-alpha-700': string
      'c-primary-light-400-alpha-800': string
      'c-primary-light-400-alpha-900': string

      'c-primary-light-500': string
      'c-primary-light-500-alpha-100': string
      'c-primary-light-500-alpha-200': string
      'c-primary-light-500-alpha-300': string
      'c-primary-light-500-alpha-400': string
      'c-primary-light-500-alpha-500': string
      'c-primary-light-500-alpha-600': string
      'c-primary-light-500-alpha-700': string
      'c-primary-light-500-alpha-800': string
      'c-primary-light-500-alpha-900': string

      'c-primary-light-600': string
      'c-primary-light-600-alpha-100': string
      'c-primary-light-600-alpha-200': string
      'c-primary-light-600-alpha-300': string
      'c-primary-light-600-alpha-400': string
      'c-primary-light-600-alpha-500': string
      'c-primary-light-600-alpha-600': string
      'c-primary-light-600-alpha-700': string
      'c-primary-light-600-alpha-800': string
      'c-primary-light-600-alpha-900': string

      'c-primary-light-700': string
      'c-primary-light-700-alpha-100': string
      'c-primary-light-700-alpha-200': string
      'c-primary-light-700-alpha-300': string
      'c-primary-light-700-alpha-400': string
      'c-primary-light-700-alpha-500': string
      'c-primary-light-700-alpha-600': string
      'c-primary-light-700-alpha-700': string
      'c-primary-light-700-alpha-800': string
      'c-primary-light-700-alpha-900': string

      'c-primary-light-800': string
      'c-primary-light-800-alpha-100': string
      'c-primary-light-800-alpha-200': string
      'c-primary-light-800-alpha-300': string
      'c-primary-light-800-alpha-400': string
      'c-primary-light-800-alpha-500': string
      'c-primary-light-800-alpha-600': string
      'c-primary-light-800-alpha-700': string
      'c-primary-light-800-alpha-800': string
      'c-primary-light-800-alpha-900': string

      'c-primary-light-900': string
      'c-primary-light-900-alpha-100': string
      'c-primary-light-900-alpha-200': string
      'c-primary-light-900-alpha-300': string
      'c-primary-light-900-alpha-400': string
      'c-primary-light-900-alpha-500': string
      'c-primary-light-900-alpha-600': string
      'c-primary-light-900-alpha-700': string
      'c-primary-light-900-alpha-800': string
      'c-primary-light-900-alpha-900': string

      'c-primary-light-1000': string
      'c-primary-light-1000-alpha-100': string
      'c-primary-light-1000-alpha-200': string
      'c-primary-light-1000-alpha-300': string
      'c-primary-light-1000-alpha-400': string
      'c-primary-light-1000-alpha-500': string
      'c-primary-light-1000-alpha-600': string
      'c-primary-light-1000-alpha-700': string
      'c-primary-light-1000-alpha-800': string
      'c-primary-light-1000-alpha-900': string
    }

    interface SurfaceTextPalette {
      main: string
      label: string
      accent: string
      button: string
      success: string
      warning: string
      danger: string
    }

    type ThemeSurface = 'home' | 'settings' | 'play' | 'sidebar' | 'playerbar' | 'content'

    type ActiveTheme = ThemeColors & Omit<Theme['config']['extInfo'], 'bg-image' | 'playerbar-bg-image' | 'sidebar-bg-image' | 'play-bg-image' | 'settings-bg-image'> & Pick<Theme, 'id' | 'name' | 'isDark'> & {
      'c-font': string
      'c-font-label': string
      'c-font-success': string
      'c-font-warning': string
      'c-font-danger': string
      'c-primary-font': string
      'c-primary-font-hover': string
      'c-primary-font-active': string
      'c-primary-background': string
      'c-primary-background-hover': string
      'c-primary-background-active': string
      'c-primary-input-background': string
      'c-button-font': string
      'c-button-font-selected': string
      'c-button-background': string
      'c-button-background-selected': string
      'c-button-background-hover': string
      'c-button-background-active': string
      'c-list-header-border-bottom': string
      'c-content-background': string
      'c-border-background': string
      'playerbar-bg-overlay-opacity': number
      'sidebar-bg-overlay-opacity': number
      'play-main-background': string
      'settings-main-background': string
      'settings-font-main': string
      'settings-font-label': string
      'settings-accent-font': string
      'settings-button-font': string
      'settings-success-font': string
      'settings-warning-font': string
      'settings-danger-font': string
      'surface-text-palettes'?: Partial<Record<ThemeSurface, SurfaceTextPalette>>
      'bg-image'?: ImageSourcePropType
      'playerbar-bg-image'?: ImageSourcePropType
      'sidebar-bg-image'?: ImageSourcePropType
      'play-bg-image'?: ImageSourcePropType
      'settings-bg-image'?: ImageSourcePropType
    }

    interface Theme {
      id: string
      name: string
      isDark: boolean
      isCustom: boolean
      config: {
        themeColors: ThemeColors
        extInfo: {
          'c-app-background': string
          'c-main-background': string
          'bg-image': string
          'bg-image-position': string
          'bg-image-size': string
          'playerbar-bg-image'?: string
          'sidebar-bg-image'?: string
          'play-bg-image'?: string
          'settings-bg-image'?: string

          // 徽章颜色
          'c-badge-primary': string
          'c-badge-secondary': string
          'c-badge-tertiary': string

          // 整套主题皮肤（可选）：不同主题自行定义表面、按钮、图标与背景罩层
          'skin-id'?: string
          'skin-content-background'?: string
          'skin-button-border-color'?: string
          'skin-button-border-width'?: string
          'skin-button-radius'?: string
          'skin-card-radius'?: string
          'skin-card-border-color'?: string
          'skin-icon-scale'?: string
          'skin-icon-opacity'?: string
          'skin-icon-shadow-color'?: string
          'skin-bg-tint'?: string
          'skin-play-background'?: string
          'skin-play-icon-color'?: string
          'skin-control-background'?: string
          'skin-control-icon-color'?: string
          'skin-control-border-color'?: string
          'skin-capsule-background'?: string
        }
      }
    }

    interface ThemeInfo {
      themes: LX.Theme[]
      userThemes: LX.Theme[]
      dataPath: string
    }

    interface ThemeSetting {
      shouldUseDarkColors: boolean
      theme: {
        id: string
        name: string
        isDark: boolean
        colors: Record<string, string>
      }
    }
  }
}
