import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'

import registerScreens from './registerScreens'
import { removeComponentId } from '@/core/common'
import { onAppLaunched } from './regLaunchedEvent'
import { logger } from '@/utils/logger'
import { getStatusBarStyle } from './utils'

let unRegisterEvent: ReturnType<ReturnType<typeof Navigation.events>['registerScreenPoppedListener']> | null = null
let unRegisterDidAppear: ReturnType<ReturnType<typeof Navigation.events>['registerComponentDidAppearListener']> | null = null
let unRegisterDidDisappear: ReturnType<ReturnType<typeof Navigation.events>['registerComponentDidDisappearListener']> | null = null
const visibleComponentIds = new Set<string>()
const applyThemeToVisibleScreens = (theme: LX.ActiveTheme) => {
  if (!visibleComponentIds.size) return
  const statusBarStyle: 'light' | 'dark' = getStatusBarStyle(theme.isDark)
  const options = {
    statusBar: {
      style: statusBarStyle,
      backgroundColor: 'transparent',
    },
    navigationBar: {
      backgroundColor: theme['c-content-background'],
    },
    layout: {
      componentBackgroundColor: theme['c-content-background'],
    },
  }
  for (const componentId of visibleComponentIds) {
    try {
      Navigation.mergeOptions(componentId, options)
    } catch {}
  }
}

const init = (callback: () => void | Promise<void>) => {
  // Register all screens on launch
  registerScreens()

  unRegisterEvent?.remove()

  Navigation.setDefaultOptions({
    // animations: {
    //   setRoot: {
    //     waitForRender: true,
    //   },
    // },
  })
  unRegisterEvent = Navigation.events().registerScreenPoppedListener(({ componentId }) => {
    removeComponentId(componentId)
    visibleComponentIds.delete(componentId)
  })
  unRegisterDidAppear?.remove()
  unRegisterDidAppear = Navigation.events().registerComponentDidAppearListener(({ componentId }) => {
    visibleComponentIds.add(componentId)
  })
  unRegisterDidDisappear?.remove()
  unRegisterDidDisappear = Navigation.events().registerComponentDidDisappearListener(({ componentId }) => {
    visibleComponentIds.delete(componentId)
  })
  global.state_event.off('themeUpdated', applyThemeToVisibleScreens)
  global.state_event.on('themeUpdated', applyThemeToVisibleScreens)
  onAppLaunched(() => {
    logger.info('App', 'Register app launched listener')
    void callback()
  })
}

export * from './utils'
export * from './event'
export * from './hooks'

export {
  init,
  screenNames,
  navigations,
}
