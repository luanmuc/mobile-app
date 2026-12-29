import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Slider, { type SliderProps } from '../../components/Slider'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { getTheme } from '@/theme/themes'
import { applyTheme } from '@/core/theme'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const opacity = useSettingValue('theme.bgOpacity') ?? 100
  const theme = useTheme()
  const [sliderValue, setSliderValue] = useState(opacity)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])
  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>(value => {
    setSliderValue(value)
  }, [])
  const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(value => {
    setSliding(false)
    if (opacity == value) return
    updateSetting({ 'theme.bgOpacity': value })
    void getTheme().then(theme => {
      applyTheme(theme)
    }).catch(() => {})
  }, [opacity])

  if (!theme['bg-image']) return null

  return (
    <SubTitle title={t('setting_basic_theme_bg_opacity')}>
      <View style={styles.content}>
        <Text style={{ color: theme['c-primary-font'] }}>{`${isSliding ? sliderValue : opacity}%`}</Text>
        <Slider
          minimumValue={0}
          maximumValue={100}
          onSlidingStart={handleSlidingStart}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          step={5}
          value={isSliding ? sliderValue : opacity}
        />
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  content: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    maxWidth: 320,
  },
})
