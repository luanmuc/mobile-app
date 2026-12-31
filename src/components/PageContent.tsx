// import { useEffect, useState } from 'react'
import { View, type ImageSourcePropType } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import { scaleSizeAbsHR } from '@/utils/pixelRatio'
import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'

interface Props {
  children: React.ReactNode
  /** 可选：覆盖当前页面的主题背景图（如播放页/设置页专属背景），不传则使用主题主背景 */
  bgImage?: ImageSourcePropType
  /** 可选：覆盖当前页面的主罩层颜色（用于按界面独立调节遮罩浓度），不传则使用主题主罩层 */
  bgOverlayColor?: string
}

const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

export default ({ children, bgImage, bgOverlayColor }: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const pic = useBgPic()
  // const [wh, setWH] = useState<{ width: number | string, height: number | string }>({ width: '100%', height: Dimensions.get('screen').height })

  // 固定宽高度 防止弹窗键盘时大小改变导致背景被缩放
  // useEffect(() => {
  //   const onChange = () => {
  //     setWH({ width: '100%', height: '100%' })
  //   }

  //   const changeEvent = Dimensions.addEventListener('change', onChange)
  //   return () => {
  //     changeEvent.remove()
  //   }
  // }, [])
  // const handleLayout = (e: LayoutChangeEvent) => {
  //   // console.log('handleLayout', e.nativeEvent)
  //   // console.log(Dimensions.get('screen'))
  //   setWH({ width: e.nativeEvent.layout.width, height: Dimensions.get('screen').height })
  // }
  // console.log('render page content')

  // 动态背景只在没有专属背景（设置页/播放页会传 bgImage/bgOverlayColor）的主界面生效，
  // 并沿用与普通主题背景相同的 tint + 当前界面遮罩（滑块生效），不再用固定 0.76 浅色罩盖住专属背景。
  const dynamicBgSource = useMemo(() => {
    if (pic == null || bgImage != null || bgOverlayColor != null) return undefined
    return { uri: pic, headers: defaultHeaders }
  }, [bgImage, bgOverlayColor, pic])
  const themeComponent = useMemo(() => (
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <ImageBackground
        style={{ position: 'absolute', left: 0, top: 0, height: windowSize.height, width: windowSize.width, backgroundColor: theme['c-content-background'] }}
        source={dynamicBgSource ?? (bgImage ?? theme['bg-image'])}
        resizeMode="cover"
        blurRadius={dynamicBgSource ? BLUR_RADIUS : undefined}
      >
      </ImageBackground>
      {theme['skin-bg-tint']
        ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, height: windowSize.height, width: windowSize.width, backgroundColor: theme['skin-bg-tint'] }} />
        : null}
      <View style={{ flex: 1, flexDirection: 'column', backgroundColor: bgOverlayColor ?? theme['c-main-background'] }}>
        {children}
      </View>
    </View>
  ), [bgImage, bgOverlayColor, children, theme, windowSize.height, windowSize.width, dynamicBgSource])

  return (
    <>
      <SizeView />
      {themeComponent}
    </>
  )
}
