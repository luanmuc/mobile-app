import { memo } from 'react'

import Section from '../../components/Section'
import { useI18n } from '@/lang'
import Theme from './Theme'
import ThemeBgOpacity from './ThemeBgOpacity'
import IsAutoTheme from './IsAutoTheme'
import IsHideBgDark from './IsHideBgDark'
import IsDynamicBg from './IsDynamicBg'
import IsFontShadow from './IsFontShadow'

export default memo(() => {
  const t = useI18n()
  return (
    <Section title={t('setting_theme')}>
      <Theme />
      <ThemeBgOpacity />
      <IsAutoTheme />
      <IsHideBgDark />
      <IsDynamicBg />
      <IsFontShadow />
    </Section>
  )
})
