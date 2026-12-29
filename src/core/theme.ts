import themeActions from '@/store/theme/action'
import { getTheme } from '@/theme/themes'
import { updateSetting } from './common'
import themeState from '@/store/theme/state'
import settingState from '@/store/setting/state'

export const setShouldUseDarkColors = (shouldUseDarkColors: boolean) => {
  themeActions.setShouldUseDarkColors(shouldUseDarkColors)
}

export const applyTheme = (theme: LX.Theme) => {
  themeActions.setTheme(theme)
}

export const setTheme = (id: string) => {
  // 手动选择主题时退出自动深色，否则系统深色下会始终显示 china_ink，切换看似无效
  updateSetting({ 'theme.id': id, 'common.isAutoTheme': false })
  void getTheme().then(theme => {
    // 快速连续切换或自定义主题异步读取时，只应用最后一次选择
    if (settingState.setting['theme.id'] !== id) return
    if (theme.id == themeState.theme.id) return
    applyTheme(theme)
  }).catch(() => {})
}
