import { memo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import { SettingsTextContext } from '@/store/theme/hook'

/**
 * 设置页文字作用域：不铺底板、不改背景图与遮罩透明度，
 * 仅让作用域内未显式设色的 Text 默认跟随当前主题的设置页主文字色。
 */
export default memo(({ children, style }: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) => {
  return (
    <SettingsTextContext.Provider value={true}>
      <View style={style}>{children}</View>
    </SettingsTextContext.Provider>
  )
})
