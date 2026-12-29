import { useEffect } from 'react'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { navigations } from '@/navigation'
import settingState from '@/store/setting/state'
import { useNavActiveId } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'


interface Props {
  componentId: string
}


export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  const navActiveId = useNavActiveId()
  const theme = useTheme()
  // 设置及其子页面（健康、自定义源）使用设置页专属背景
  const isSettingsPage = navActiveId === 'nav_setting' || navActiveId === 'nav_health' || navActiveId === 'nav_source'
  const bgImage = isSettingsPage ? theme['settings-bg-image'] : undefined
  const bgOverlayColor = isSettingsPage ? theme['settings-main-background'] : undefined
  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)
    // eslint-disable-next-line react-hooks/exhaustive-deps

    if (settingState.setting['player.startupPushPlayDetailScreen']) {
      navigations.pushPlayDetailScreen(componentId, true)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <PageContent bgImage={bgImage} bgOverlayColor={bgOverlayColor}>
      {
        isHorizontalMode
          ? <Horizontal />
          : <Vertical />
      }
    </PageContent>
  )
}
