import type { Dispatch, SetStateAction } from 'react'
import { View, ScrollView, TextInput, Modal, Switch } from 'react-native'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import {
  BOOL_CONFIG_DEFAULT,
  BOOL_CONFIG_KEYS,
  CONFIG_UNIT_CONFIG,
  SECRET_CONFIG_KEYS,
  SECRET_MASK,
  configDescKey,
  configLabelKey,
} from '@/core/sourceConfig'
import { styles } from './styles'

interface HealthConfigModalProps {
  visible: boolean
  theme: Record<string, any>
  t: (key: any, params?: any) => string
  tt: (key: string) => string
  error: string
  configData: Record<string, any> | null
  configInputs: Record<string, string>
  setConfigInputs: Dispatch<SetStateAction<Record<string, string>>>
  configBools: Record<string, boolean>
  setConfigBools: Dispatch<SetStateAction<Record<string, boolean>>>
  configErrors: Record<string, string>
  setConfigErrors: Dispatch<SetStateAction<Record<string, string>>>
  configSecrets: Record<string, string>
  setConfigSecrets: Dispatch<SetStateAction<Record<string, string>>>
  secretDirty: Record<string, boolean>
  setSecretDirty: Dispatch<SetStateAction<Record<string, boolean>>>
  configErrorText: (code: string) => string
  onClose: () => void
  onSave: () => void
}

export default function HealthConfigModal(props: HealthConfigModalProps) {
  const {
    visible, theme, t, tt, error, configData, configInputs, setConfigInputs, configBools, setConfigBools,
    configErrors, setConfigErrors, configSecrets, setConfigSecrets, secretDirty, setSecretDirty,
    configErrorText, onClose, onSave,
  } = props
  return (
    <Modal visible={visible} animationType="slide" transparent={true}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme['c-content-background'] }]}>
          <Text size={16} color={theme['c-font']} style={styles.modalTitle}>{t('health_config_title')}</Text>
          {error ? <Text size={11} color={theme['settings-danger-font']}>{error}</Text> : null}
          <ScrollView style={styles.modalScroll}>
            {configData && Object.keys(configData)
              .filter(key => !!CONFIG_UNIT_CONFIG[key])
              .map(key => {
                const unitCfg = CONFIG_UNIT_CONFIG[key]
                const unit = tt(unitCfg.unit)
                const presets = unitCfg.presets
                const currentVal = configInputs[key] ?? ''
                return (
                  <View key={key} style={styles.configBlock}>
                    <Text size={12} color={theme['c-font']} style={styles.configLabel}>{tt(configLabelKey(key)) || key}</Text>
                    {<Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>}
                    <View style={styles.configInputLine}>
                      <TextInput
                        style={[styles.configInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
                        value={currentVal}
                        onChangeText={(text) => {
                          setConfigInputs(prev => ({ ...prev, [key]: text }))
                          setConfigErrors(prev => {
                            if (!prev[key]) return prev
                            const next = { ...prev }
                            delete next[key]
                            return next
                          })
                        }}
                        keyboardType="numeric"
                      />
                      {unit ? <Text size={11} color={theme['c-font-label']} style={styles.configUnit}>{unit}</Text> : null}
                    </View>
                    {configErrors[key] ? <Text size={10} color={theme['settings-danger-font']}>{configErrorText(configErrors[key])}</Text> : null}
                    {/* 预设按钮 */}
                    {presets.length > 0 && (
                      <View style={styles.presetRow}>
                        {presets.map(p => {
                          const isActive = currentVal === String(p)
                          return (
                            <Button
                              key={p}
                              style={styles.presetBtn}
                              onPress={() => { setConfigInputs(prev => ({ ...prev, [key]: String(p) })) }}
                            >
                              <Text size={11} color={isActive ? theme['settings-accent-font'] : theme['settings-font-label']}>{p}{unit}</Text>
                            </Button>
                          )
                        })}
                      </View>
                    )}
                  </View>
                )
              })}
            {configData ? (
              <View style={styles.configSection}>
                <Text size={12} color={theme['c-font']}>{t('health_credentials_title')}</Text>
                <Text size={10} color={theme['c-font-label']}>{t('health_credentials_desc')}</Text>
              </View>
            ) : null}
            {configData && SECRET_CONFIG_KEYS.map(key => {
              const configured = configData[key] === SECRET_MASK
              const markedClear = secretDirty[key] && (configSecrets[key] ?? '') === ''
              return (
                <View key={key} style={styles.configBlock}>
                  <Text size={12} color={theme['c-font']} style={styles.configLabel}>{tt(configLabelKey(key)) || key}</Text>
                  <Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>
                  <TextInput
                    style={[styles.configInput, { borderColor: theme['c-border-background'], color: theme['c-font'] }]}
                    value={configSecrets[key] ?? ''}
                    onChangeText={(text) => {
                      setConfigSecrets(prev => ({ ...prev, [key]: text }))
                      setSecretDirty(prev => ({ ...prev, [key]: true }))
                      setConfigErrors(prev => {
                        if (!prev[key]) return prev
                        const next = { ...prev }
                        delete next[key]
                        return next
                      })
                    }}
                    placeholder={markedClear ? t('health_credentials_clear_placeholder') : configured ? t('health_credentials_set_placeholder') : t('health_credentials_empty_placeholder')}
                    placeholderTextColor={theme['c-font-label']}
                    secureTextEntry={true}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {configured && !markedClear ? (
                    <Button
                      style={styles.presetBtn}
                      onPress={() => {
                        setConfigSecrets(prev => ({ ...prev, [key]: '' }))
                        setSecretDirty(prev => ({ ...prev, [key]: true }))
                        setConfigErrors(prev => {
                          if (!prev[key]) return prev
                          const next = { ...prev }
                          delete next[key]
                          return next
                        })
                      }}
                    >{t('health_credentials_clear')}</Button>
                  ) : null}
                  {configErrors[key] ? <Text size={10} color={theme['settings-danger-font']}>{configErrorText(configErrors[key])}</Text> : null}
                </View>
              )
            })}
            {configData ? (
              <View style={styles.configSection}>
                <Text size={12} color={theme['c-font']}>{t('health_advanced_toggle')}</Text>
                <Text size={10} color={theme['c-font-label']}>{t('health_advanced_warning')}</Text>
              </View>
            ) : null}
            {configData && BOOL_CONFIG_KEYS.filter(key => key in configData).map(key => (
              <View key={key} style={styles.configSwitchRow}>
                <View style={styles.configSwitchText}>
                  <Text size={12} color={theme['c-font']}>{tt(configLabelKey(key)) || key}</Text>
                  {<Text size={10} color={theme['c-font-label']} style={styles.configDesc}>{tt(configDescKey(key))}</Text>}
                  {configErrors[key] ? <Text size={10} color={theme['settings-danger-font']}>{configErrorText(configErrors[key])}</Text> : null}
                </View>
                <Switch
                  value={configBools[key] ?? BOOL_CONFIG_DEFAULT[key]}
                  onValueChange={(v) => {
                    setConfigBools(prev => ({ ...prev, [key]: v }))
                    setConfigErrors(prev => {
                      if (!prev[key]) return prev
                      const next = { ...prev }
                      delete next[key]
                      return next
                    })
                  }}
                />
              </View>
            ))}
          </ScrollView>
          <View style={styles.modalBtnRow}>
            <Button
              onPress={() => {
                // 恢复默认值
                const defaults: Record<string, string> = {}
                for (const [key, cfg] of Object.entries(CONFIG_UNIT_CONFIG)) {
                  if (key in (configData ?? {})) {
                    defaults[key] = String(cfg.default)
                  }
                }
                setConfigInputs(prev => ({ ...prev, ...defaults }))
                setConfigBools(prev => ({ ...prev, ...BOOL_CONFIG_DEFAULT }))
              }}
            >
              {t('health_restore_default')}
            </Button>
            <View style={styles.btnGap} />
            <Button onPress={onClose}>{t('health_cancel')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={onSave}>{t('health_save')}</Button>
          </View>
        </View>
      </View>
    </Modal>
  )
}
