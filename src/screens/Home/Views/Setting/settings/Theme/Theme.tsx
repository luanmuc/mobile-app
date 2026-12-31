import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
  type ImageSourcePropType,
} from 'react-native'
import { applyTheme, setTheme } from '@/core/theme'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { SurfaceTextTheme, useSurfaceTheme } from '@/store/theme/SurfaceTextTheme'
import { isUrl } from '@/utils'
import { extname, existsFile, mkdir, rename, selectFile, unlink } from '@/utils/fs'
import { createStyle, toast } from '@/utils/tools'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import CheckBoxItem from '../../components/CheckBoxItem'
import {
  BG_THUMB_IMAGES,
  CUSTOM_THEME_ID,
  getAllThemes,
  getThemeBgImageSource,
  removeTheme,
  saveTheme,
  themeImagesDirectoryPath,
  type LocalTheme,
} from '@/theme/themes'
import {
  createCustomTheme,
  defaultPrimaryRgb,
  parsePrimaryRgb,
  rgbToCss,
  rgbToHex,
  type CustomThemePrimary,
} from '@/theme/themes/customTheme'
import Text from '@/components/common/Text'
import Input from '@/components/common/Input'
import Slider from '@/components/common/Slider'
import { scaleSizeH } from '@/utils/pixelRatio'
import ImageBackground from '@/components/common/ImageBackground'

const PRESET_COLORS = ['#4DAF7C', '#2196F3', '#FF9800', '#F44336', '#E91E63', '#9C27B0', '#607D8B', '#111827']

const useActive = (id: string) => {
  // 自动主题开启时实际应用的主题可能与手动选择的 theme.id 不同，以当前生效主题为准高亮
  const activeTheme = useTheme()
  const isActive = useMemo(() => activeTheme.id == id, [activeTheme.id, id])
  return isActive
}

const ThemeItem = ({ id, name, color, image, setTheme }: {
  id: string
  name: string
  color: string
  image?: ImageSourcePropType
  setTheme: (id: string) => void
}) => {
  const theme = useTheme()
  const isActive = useActive(id)

  return (
    <TouchableOpacity style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }} activeOpacity={0.5} onPress={() => { setTheme(id) }}>
      <View style={{ ...styles.colorContent, width: scaleSizeH(COLOR_ITEM_HEIGHT), borderColor: isActive ? color : 'transparent' }}>
        {
          image
            ? <ImageBackground style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }}
                imageStyle={{ borderRadius: 4 }}
                resizeMethod="resize"
                source={image} />
            : <View style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }}></View>
        }
      </View>
      <Text style={styles.name} size={12} color={isActive ? theme['settings-accent-font'] : theme['settings-font-main']} numberOfLines={1}>{name}</Text>
    </TouchableOpacity>
  )
}

interface ThemeInfo {
  themes: Readonly<LocalTheme[]>
  userThemes: LX.Theme[]
  dataPath: string
}
const initInfo: ThemeInfo = { themes: [], userThemes: [], dataPath: '' }

const CustomThemeEditor = ({
  visible,
  theme,
  onClose,
  onSaved,
  onDeleted,
}: {
  visible: boolean
  theme?: LX.Theme
  onClose: () => void
  onSaved: () => void
  onDeleted: () => void
}) => {
  const t = useI18n()
  const activeTheme = useSurfaceTheme('content')
  const [name, setName] = useState('')
  const [primaryRgb, setPrimaryRgb] = useState<CustomThemePrimary>(defaultPrimaryRgb)
  const [isDark, setIsDark] = useState(false)
  const [bgImage, setBgImage] = useState('')
  const [pendingBgPath, setPendingBgPath] = useState<string | null>(null)
  const pendingBgPathRef = useRef<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const setPendingPath = useCallback((path: string | null) => {
    pendingBgPathRef.current = path
    setPendingBgPath(path)
  }, [])

  useEffect(() => {
    if (!visible) return
    setName(theme?.name ?? '')
    setPrimaryRgb(parsePrimaryRgb(theme?.config.themeColors['c-primary']))
    setIsDark(theme?.isDark ?? false)
    setBgImage(theme?.config.extInfo['bg-image'] ?? '')
    setPendingPath(null)
  }, [visible, theme, setPendingPath])

  const cleanupPending = useCallback(async() => {
    const path = pendingBgPathRef.current
    if (!path) return
    setPendingPath(null)
    try {
      await unlink(path)
    } catch {}
  }, [setPendingPath])

  const handleCancel = useCallback(() => {
    void cleanupPending()
    onClose()
  }, [cleanupPending, onClose])

  const updateChannel = useCallback((index: number, value: number) => {
    setPrimaryRgb(prev => {
      const next: CustomThemePrimary = [...prev]
      next[index] = Math.min(255, Math.max(0, Math.round(value)))
      return next
    })
  }, [])

  const pickBackground = useCallback(async() => {
    try {
      if (!(await existsFile(themeImagesDirectoryPath))) await mkdir(themeImagesDirectoryPath)
      const file = await selectFile({ mimeTypes: ['image/*'], toPath: themeImagesDirectoryPath })
      if (!file?.data) return
      const ext = extname(file.name) || 'jpg'
      const uniqueName = `custom_bg_${Date.now()}.${ext}`
      let finalPath = file.data
      const renamed = await rename(file.data, uniqueName)
      if (renamed) finalPath = `${themeImagesDirectoryPath}/${uniqueName}`
      const storedName = finalPath.slice(finalPath.lastIndexOf('/') + 1)
      const previousPending = pendingBgPathRef.current
      if (previousPending && previousPending !== finalPath) {
        try {
          await unlink(previousPending)
        } catch {}
      }
      setPendingPath(finalPath)
      setBgImage(storedName)
    } catch {
      toast(t('setting_basic_theme_custom_bg_select_failed'))
    }
  }, [t, setPendingPath])

  const removeBackground = useCallback(() => {
    void cleanupPending()
    setBgImage('')
  }, [cleanupPending])

  const handleSave = useCallback(async() => {
    if (isSaving) return
    setIsSaving(true)
    try {
      const oldBg = theme?.config.extInfo['bg-image'] ?? ''
      const finalName = name.trim() || t('setting_basic_theme_custom')
      const nextTheme = createCustomTheme({
        name: finalName,
        primaryRgb,
        isDark,
        bgImage,
      })
      await saveTheme(nextTheme)
      updateSetting({ 'common.isAutoTheme': false, 'theme.id': CUSTOM_THEME_ID })
      applyTheme(nextTheme)

      if (oldBg && oldBg !== bgImage && !isUrl(oldBg) && !oldBg.startsWith('file://') && !oldBg.startsWith('/')) {
        try {
          await unlink(`${themeImagesDirectoryPath}/${oldBg}`)
        } catch {}
      }
      if (pendingBgPathRef.current && pendingBgPathRef.current !== `${themeImagesDirectoryPath}/${bgImage}`) {
        try {
          await unlink(pendingBgPathRef.current)
        } catch {}
      }
      setPendingPath(null)
      onSaved()
    } catch {
      toast(t('setting_basic_theme_custom_save_failed'))
    } finally {
      setIsSaving(false)
    }
  }, [bgImage, isDark, isSaving, name, onSaved, primaryRgb, setPendingPath, t, theme])

  const handleDelete = useCallback(() => {
    if (!theme || isSaving) return
    Alert.alert(
      t('setting_basic_theme_custom_delete'),
      t('setting_basic_theme_custom_delete_confirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('dl_action_delete'),
          style: 'destructive',
          // RN Alert 不消费返回值，异步回调内部已完整 try/catch；此规则属误报
          // eslint-disable-next-line @typescript-eslint/no-misused-promises
          onPress: async() => {
            setIsSaving(true)
            try {
              const oldBg = theme.config.extInfo['bg-image'] ?? ''
              const wasActive = activeTheme.id === theme.id
              await removeTheme(theme.id)
              if (wasActive) setTheme('green')
              if (oldBg && !isUrl(oldBg) && !oldBg.startsWith('file://') && !oldBg.startsWith('/')) {
                try {
                  await unlink(`${themeImagesDirectoryPath}/${oldBg}`)
                } catch {}
              }
              await cleanupPending()
              onDeleted()
            } catch {
              toast(t('setting_basic_theme_custom_delete_failed'))
            } finally {
              setIsSaving(false)
            }
          },
        },
      ],
    )
  }, [activeTheme.id, cleanupPending, isSaving, onDeleted, t, theme])

  const bgPreview = useMemo(() => {
    if (!bgImage) return undefined
    if (pendingBgPath && bgImage === pendingBgPath.slice(pendingBgPath.lastIndexOf('/') + 1)) {
      return { uri: `file://${pendingBgPath}` }
    }
    return getThemeBgImageSource(bgImage)
  }, [bgImage, pendingBgPath])

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={handleCancel}>
      <View style={styles.modalMask}>
        <View style={{
          ...styles.editorCard,
          borderRadius: Number(activeTheme['skin-card-radius'] ?? 8),
          backgroundColor: activeTheme['c-content-background'],
        }}>
          <Text style={styles.editorTitle} size={16}>{t('setting_basic_theme_custom')}</Text>
          <ScrollView style={styles.editorBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel} size={13}>{t('setting_basic_theme_custom_name')}</Text>
            <Input
              value={name}
              onChangeText={setName}
              maxLength={24}
              placeholder={t('setting_basic_theme_custom')}
              style={{ ...styles.textInput, backgroundColor: activeTheme['c-primary-input-background'], color: activeTheme['c-font'] }}
            />

            <View style={styles.fieldHeader}>
              <Text style={styles.fieldLabel} size={13}>{t('setting_basic_theme_custom_primary')}</Text>
              <Text size={12} color={activeTheme['settings-accent-font']}>{rgbToHex(primaryRgb)}</Text>
            </View>
            <View style={styles.swatchRow}>
              {
                PRESET_COLORS.map(color => {
                  const rgb = parsePrimaryRgb(color)
                  const selected = rgbToHex(rgb) === rgbToHex(primaryRgb)
                  return (
                    <TouchableOpacity
                      key={color}
                      style={{ ...styles.swatch, backgroundColor: color, borderColor: selected ? activeTheme['c-font'] : 'transparent' }}
                      activeOpacity={0.6}
                      onPress={() => { setPrimaryRgb(rgb) }}
                    />
                  )
                })
              }
            </View>
            {
              (['R', 'G', 'B'] as const).map((channel, index) => (
                <View key={channel} style={styles.sliderRow}>
                  <Text style={styles.channelLabel} size={13}>{channel}</Text>
                  <Slider
                    value={primaryRgb[index]}
                    minimumValue={0}
                    maximumValue={255}
                    step={1}
                    onValueChange={(value) => { updateChannel(index, value) }}
                  />
                  <Text style={styles.channelValue} size={12}>{primaryRgb[index]}</Text>
                </View>
              ))
            }

            <CheckBoxItem check={isDark} label={t('setting_basic_theme_custom_dark')} onChange={setIsDark} />

            <Text style={{ ...styles.fieldLabel, ...styles.bgLabel }} size={13}>{t('setting_basic_theme_custom_bg')}</Text>
            <View style={styles.bgRow}>
              <View style={{ ...styles.bgPreview, backgroundColor: rgbToCss(primaryRgb) }}>
                {bgPreview ? <ImageBackground style={styles.bgPreviewImage} imageStyle={{ borderRadius: 4 }} source={bgPreview} /> : null}
              </View>
              <View style={styles.bgInfo}>
                <Text size={12} numberOfLines={1} color={activeTheme['c-font-label']}>
                  {bgImage || t('setting_basic_theme_custom_bg_none')}
                </Text>
                <View style={styles.bgActions}>
                  <Button onPress={() => { void pickBackground() }}>{t('setting_basic_theme_custom_bg_select')}</Button>
                  {bgImage ? <Button onPress={removeBackground}>{t('setting_basic_theme_custom_bg_remove')}</Button> : null}
                </View>
              </View>
            </View>
          </ScrollView>
          <View style={styles.editorActions}>
            {theme ? <Button onPress={handleDelete} disabled={isSaving} style={styles.deleteBtn}>{t('setting_basic_theme_custom_delete')}</Button> : null}
            <Button onPress={handleCancel} disabled={isSaving}>{t('cancel')}</Button>
            <Button onPress={() => { void handleSave() }} disabled={isSaving}>{t('setting_basic_theme_custom_save')}</Button>
          </View>
        </View>
      </View>
    </Modal>
  )
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [themeInfo, setThemeInfo] = useState(initInfo)
  const [editorVisible, setEditorVisible] = useState(false)

  const reloadThemes = useCallback(() => {
    void getAllThemes().then(info => {
      setThemeInfo({ ...info, userThemes: [...info.userThemes] })
    })
  }, [])

  const setThemeId = useCallback((id: string) => {
    // 立即写入设置并切换，不再等下一帧：避免快速点击/掉帧时最后一次选择被丢掉
    setTheme(id)
  }, [])

  useEffect(() => {
    reloadThemes()
  }, [reloadThemes])

  const customTheme = useMemo(() => {
    return themeInfo.userThemes.find(item => item.id === CUSTOM_THEME_ID)
  }, [themeInfo.userThemes])

  return (
    <SubTitle title={t('setting_basic_theme')}>
      <View style={styles.list}>
        {
          themeInfo.themes.map(({ id, config }) => {
            return <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              image={BG_THUMB_IMAGES[id]}
              id={id}
              name={t(`theme_${id}`)}
              setTheme={setThemeId} />
          })
        }
        {
          customTheme ? <ThemeItem
            key={customTheme.id}
            color={customTheme.config.themeColors['c-theme']}
            image={getThemeBgImageSource(customTheme.config.extInfo['bg-image'])}
            id={customTheme.id}
            name={customTheme.name}
            setTheme={setThemeId} /> : null
        }
        <TouchableOpacity style={{
          ...styles.customBtn,
          borderRadius: Number(theme['skin-button-radius'] ?? 4),
          borderColor: theme['settings-accent-font'],
        }} activeOpacity={0.5} onPress={() => { setEditorVisible(true) }}>
          <Text size={12} color={theme['settings-accent-font']} numberOfLines={1}>
            {t(customTheme ? 'setting_basic_theme_custom_edit' : 'setting_basic_theme_custom')}
          </Text>
        </TouchableOpacity>
      </View>
      <SurfaceTextTheme surface="content">
        <CustomThemeEditor
          visible={editorVisible}
          theme={customTheme}
          onClose={() => { setEditorVisible(false) }}
          onSaved={() => {
            setEditorVisible(false)
            reloadThemes()
          }}
          onDeleted={() => {
            setEditorVisible(false)
            reloadThemes()
          }}
        />
      </SurfaceTextTheme>
    </SubTitle>
  )
})

const ITEM_HEIGHT = 62
const COLOR_ITEM_HEIGHT = 36
const IMAGE_HEIGHT = 29
const styles = createStyle({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 5,
    alignItems: 'center',
  },
  item: {
    alignItems: 'center',
  },
  colorContent: {
    height: COLOR_ITEM_HEIGHT,
    borderRadius: 4,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageContent: {
    height: IMAGE_HEIGHT,
    borderRadius: 4,
  },
  name: {
    marginTop: 2,
  },
  customBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 4,
    paddingLeft: 8,
    paddingRight: 8,
    paddingTop: 5,
    paddingBottom: 5,
  },
  modalMask: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  editorCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    borderRadius: 8,
    padding: 16,
  },
  editorTitle: {
    fontWeight: 'bold',
    marginBottom: 10,
  },
  editorBody: {
    flexGrow: 0,
  },
  fieldLabel: {
    marginBottom: 4,
  },
  fieldHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  textInput: {
    borderRadius: 4,
    paddingLeft: 8,
    paddingRight: 8,
    height: 36,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    marginBottom: 6,
  },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  channelLabel: {
    width: 16,
  },
  channelValue: {
    width: 28,
    textAlign: 'right',
  },
  bgLabel: {
    marginTop: 12,
  },
  bgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  bgPreview: {
    width: 86,
    height: 64,
    borderRadius: 4,
    overflow: 'hidden',
  },
  bgPreviewImage: {
    width: '100%',
    height: '100%',
  },
  bgInfo: {
    flex: 1,
    gap: 6,
  },
  bgActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  editorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 12,
    gap: 6,
  },
  deleteBtn: {
    marginRight: 'auto',
  },
})
