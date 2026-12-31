import { memo, useCallback, useEffect, useState } from 'react'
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
import settingState from '@/store/setting/state'

type OpacitySettingKey = 'theme.bgOpacity' | 'theme.playerbarBgOpacity' | 'theme.sidebarBgOpacity' | 'theme.playBgOpacity' | 'theme.settingsBgOpacity'

const OpacitySlider = memo(({
  settingKey,
  title,
  defaultValue,
}: {
  settingKey: OpacitySettingKey
  title: string
  defaultValue: number
}) => {
  const opacity = useSettingValue(settingKey) ?? defaultValue
  const theme = useTheme()
  const [sliderValue, setSliderValue] = useState(opacity)
  const [isSliding, setSliding] = useState(false)

  useEffect(() => {
    if (!isSliding) setSliderValue(opacity)
  }, [opacity, isSliding])

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])
  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>(value => {
    setSliderValue(value)
  }, [])
  const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(value => {
    setSliding(false)
    if (opacity == value) return
    switch (settingKey) {
      case 'theme.bgOpacity':
        updateSetting({ 'theme.bgOpacity': value })
        break
      case 'theme.playerbarBgOpacity':
        updateSetting({ 'theme.playerbarBgOpacity': value })
        break
      case 'theme.sidebarBgOpacity':
        updateSetting({ 'theme.sidebarBgOpacity': value })
        break
      case 'theme.playBgOpacity':
        updateSetting({ 'theme.playBgOpacity': value })
        break
      case 'theme.settingsBgOpacity':
        updateSetting({ 'theme.settingsBgOpacity': value })
        break
    }
    const themeId = settingState.setting['theme.id']
    void getTheme().then(theme => {
      // 拖动滑块期间若已切到别的主题，丢弃这次过期应用
      if (settingState.setting['theme.id'] !== themeId) return
      applyTheme(theme)
    }).catch(() => {})
  }, [opacity, settingKey])

  return (
    <SubTitle title={title}>
      <View style={styles.content}>
        <Text style={{ color: theme['settings-accent-font'] }}>{`${isSliding ? sliderValue : opacity}%`}</Text>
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

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()

  return (
    <>
      {
        theme['bg-image']
          ? <OpacitySlider settingKey="theme.bgOpacity" title={t('setting_basic_theme_bg_opacity')} defaultValue={100} />
          : null
      }
      {
        theme['playerbar-bg-image']
          ? <OpacitySlider settingKey="theme.playerbarBgOpacity" title={t('setting_basic_theme_playerbar_bg_opacity')} defaultValue={60} />
          : null
      }
      {
        theme['sidebar-bg-image']
          ? <OpacitySlider settingKey="theme.sidebarBgOpacity" title={t('setting_basic_theme_sidebar_bg_opacity')} defaultValue={40} />
          : null
      }
      {
        theme['play-bg-image']
          ? <OpacitySlider settingKey="theme.playBgOpacity" title={t('setting_basic_theme_play_bg_opacity')} defaultValue={100} />
          : null
      }
      {
        theme['settings-bg-image']
          ? <OpacitySlider settingKey="theme.settingsBgOpacity" title={t('setting_basic_theme_settings_bg_opacity')} defaultValue={100} />
          : null
      }
    </>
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
