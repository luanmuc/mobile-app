import { TouchableOpacity, View, type ViewStyle } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { createStyle } from '@/utils/tools'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'

const BTN_SIZE = 28
const TOUCH_SIZE = 52
const DEFAULT_GROW = 1

const handlePlayPrev = () => {
  void playPrev()
}
const handlePlayNext = () => {
  void playNext()
}

export interface ControlBtnProps {
  /** 按钮高度（同时作为圆角基准，圆角 = 半高 → 完全圆头） */
  size?: number
  /** 播放键单独高度，通常比两侧略高以形成主次 */
  playSize?: number
  /** 上一首/下一首图标尺寸 */
  iconSize?: number
  /** 播放图标尺寸 */
  playIconSize?: number
  /** 上一首/下一首外观：plain 透明（原有）/ filled 品牌色实心 / glass 厚透明玻璃（不描边） */
  variant?: 'plain' | 'filled' | 'glass'
  /** 播放键外观，默认沿用 variant */
  playVariant?: 'plain' | 'filled' | 'glass'
  /** 上一首/下一首的横向权重（flexGrow） */
  grow?: number
  /** 播放键横向权重 */
  playGrow?: number
}

// 实心按钮：不使用半透明叠色（会发灰），统一走接近实色的品牌色 + 白色图标，
// 再压一层 1dp 白色高光边和 elevation，做出实体按键的质感。
const filledButtonStyle = (size: number, grow: number, elevation: number, borderColor: string): ViewStyle => ({
  ...styles.cotrolBtn,
  flexGrow: grow,
  flexShrink: 1,
  flexBasis: 0,
  height: scaleSizeH(size),
  borderRadius: scaleSizeW(size / 2),
  borderWidth: 1,
  borderColor,
  elevation,
})

// 水晶玻璃按钮（方案 4 + 更透明）：玻璃体很薄（两侧 0.14 / 播放键 0.20，不描边、不用实心品牌色），
// 背景图能透过去；靠「顶部两段式高光带 + 左上反光斑 + 投影」做出水晶反光，
// 三个圆形轮廓就由这层玻璃的反光/阴影显出来。
const glassButtonStyle = (size: number, grow: number, bodyOpacity: number): ViewStyle => ({
  ...styles.cotrolBtn,
  flexGrow: grow,
  flexShrink: 1,
  flexBasis: 0,
  height: scaleSizeH(size),
  borderRadius: scaleSizeW(size / 2),
  backgroundColor: `rgba(255, 255, 255, ${bodyOpacity})`,
  overflow: 'hidden',
  elevation: 3,
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.14,
  shadowRadius: 4,
})

const GlassLayers = ({ size, highlightOpacity, midOpacity, specOpacity }: { size: number, highlightOpacity: number, midOpacity: number, specOpacity: number }) => (
  <>
    {/* 顶部高光带：模拟玻璃上表面反光（光学反射，不是描边） */}
    <View pointerEvents='none' style={{
      ...styles.glassHighlight,
      borderTopLeftRadius: scaleSizeW(size / 2),
      borderTopRightRadius: scaleSizeW(size / 2),
      backgroundColor: `rgba(255, 255, 255, ${highlightOpacity})`,
    }} />
    {/* 第二段过渡高光：高光往下渐淡一档，玻璃的反光不会是一条硬边 */}
    <View pointerEvents='none' style={{
      ...styles.glassMid,
      backgroundColor: `rgba(255, 255, 255, ${midOpacity})`,
    }} />
    {/* 左上角反光斑：水晶玻璃的镜面亮点 */}
    <View pointerEvents='none' style={{
      ...styles.glassSpec,
      backgroundColor: `rgba(255, 255, 255, ${specOpacity})`,
    }} />
  </>
)

const PlayPrevBtn = ({ size = TOUCH_SIZE, iconSize = BTN_SIZE, variant = 'plain', grow = DEFAULT_GROW }: ControlBtnProps) => {
  const theme = useTheme()

  if (variant == 'plain') {
    return (
      <TouchableOpacity
        style={{ ...styles.cotrolBtn, width: scaleSizeW(size), height: scaleSizeH(size) }}
        activeOpacity={0.5}
        onPress={handlePlayPrev}
      >
        <Icon name='prevMusic' color={theme['c-button-font']} size={iconSize} />
      </TouchableOpacity>
    )
  }

  if (variant == 'glass') {
    return (
      <TouchableOpacity
        style={glassButtonStyle(size, grow, 0.14)}
        activeOpacity={0.6}
        onPress={handlePlayPrev}
      >
        <GlassLayers size={size} highlightOpacity={0.41} midOpacity={0.24} specOpacity={0.5} />
        <Icon name='prevMusic' color={theme['skin-control-icon-color'] ?? theme['c-primary']} size={iconSize} />
      </TouchableOpacity>
    )
  }

  return (
    <TouchableOpacity
      // c-primary-alpha-100 是 0.90 不透明度的品牌绿，接近实色，压在淡绿胶囊上不会发灰
      style={{
        ...filledButtonStyle(size, grow, 3, theme['skin-control-border-color'] ?? 'rgba(255, 255, 255, 0.28)'),
        backgroundColor: theme['skin-control-background'] ?? theme['c-primary-alpha-100'],
      }}
      activeOpacity={0.6}
      onPress={handlePlayPrev}
    >
      <Icon name='prevMusic' color={theme['skin-control-icon-color'] ?? theme['c-primary-light-1000']} size={iconSize} />
    </TouchableOpacity>
  )
}

const PlayNextBtn = ({ size = TOUCH_SIZE, iconSize = BTN_SIZE, variant = 'plain', grow = DEFAULT_GROW }: ControlBtnProps) => {
  const theme = useTheme()

  if (variant == 'plain') {
    return (
      <TouchableOpacity
        style={{ ...styles.cotrolBtn, width: scaleSizeW(size), height: scaleSizeH(size) }}
        activeOpacity={0.5}
        onPress={handlePlayNext}
      >
        <Icon name='nextMusic' color={theme['c-button-font']} size={iconSize} />
      </TouchableOpacity>
    )
  }

  if (variant == 'glass') {
    return (
      <TouchableOpacity
        style={glassButtonStyle(size, grow, 0.14)}
        activeOpacity={0.6}
        onPress={handlePlayNext}
      >
        <GlassLayers size={size} highlightOpacity={0.41} midOpacity={0.24} specOpacity={0.5} />
        <Icon name='nextMusic' color={theme['skin-control-icon-color'] ?? theme['c-primary']} size={iconSize} />
      </TouchableOpacity>
    )
  }

  return (
    <TouchableOpacity
      style={{
        ...filledButtonStyle(size, grow, 3, theme['skin-control-border-color'] ?? 'rgba(255, 255, 255, 0.28)'),
        backgroundColor: theme['skin-control-background'] ?? theme['c-primary-alpha-100'],
      }}
      activeOpacity={0.6}
      onPress={handlePlayNext}
    >
      <Icon name='nextMusic' color={theme['skin-control-icon-color'] ?? theme['c-primary-light-1000']} size={iconSize} />
    </TouchableOpacity>
  )
}

const TogglePlayBtn = ({
  size = TOUCH_SIZE,
  playSize,
  iconSize = BTN_SIZE,
  playIconSize,
  variant = 'plain',
  playVariant,
  grow = DEFAULT_GROW,
  playGrow,
}: ControlBtnProps) => {
  const isPlay = useIsPlay()
  const theme = useTheme()
  const finalVariant = playVariant ?? variant
  const finalGrow = playGrow ?? grow
  const finalIconSize = playIconSize ?? iconSize
  const finalSize = playSize ?? size

  if (finalVariant == 'plain') {
    return (
      <TouchableOpacity
        style={{ ...styles.cotrolBtn, width: scaleSizeW(finalSize), height: scaleSizeH(finalSize) }}
        activeOpacity={0.5}
        onPress={togglePlay}
      >
        <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-button-font']} size={finalIconSize} />
      </TouchableOpacity>
    )
  }

  if (finalVariant == 'glass') {
    return (
      <TouchableOpacity
        // 播放键玻璃体稍厚一档（0.20 vs 两侧 0.14）、反光更亮，全透明里也能一眼分出主操作
        style={glassButtonStyle(finalSize, finalGrow, 0.20)}
        activeOpacity={0.6}
        onPress={togglePlay}
      >
        <GlassLayers size={finalSize} highlightOpacity={0.47} midOpacity={0.28} specOpacity={0.55} />
        <Icon name={isPlay ? 'pause' : 'play'} color={theme['skin-play-background'] ?? theme['c-primary']} size={finalIconSize} />
      </TouchableOpacity>
    )
  }

  return (
    <TouchableOpacity
      // 播放键用不透明品牌色 + 更高 elevation，比两侧更“实”，主操作一眼可见
      style={{
        ...filledButtonStyle(finalSize, finalGrow, 5, theme['skin-control-border-color'] ?? 'rgba(255, 255, 255, 0.28)'),
        backgroundColor: theme['skin-play-background'] ?? theme['c-primary'],
      }}
      activeOpacity={0.6}
      onPress={togglePlay}
    >
      <Icon name={isPlay ? 'pause' : 'play'} color={theme['skin-play-icon-color'] ?? theme['c-primary-light-1000']} size={finalIconSize} />
    </TouchableOpacity>
  )
}

export default (props: ControlBtnProps = {}) => {
  return (
    <>
      <PlayPrevBtn {...props} />
      <TogglePlayBtn {...props} />
      <PlayNextBtn {...props} />
    </>
  )
}


const styles = createStyle({
  cotrolBtn: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  glassHighlight: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '42%',
  },
  glassMid: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '42%',
    height: '18%',
  },
  glassSpec: {
    position: 'absolute',
    left: '16%',
    top: '13%',
    width: '30%',
    height: '22%',
    borderRadius: 999,
  },
})
