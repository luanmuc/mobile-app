import { View, TextInput } from 'react-native'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import { styles } from './styles'

export default function HealthDigestBox(props: any) {
  const { digestToken, setDigestTokenValue, digestBusy, digestStatus, saveDigestToken, pushDigestNow, clearDigestToken, t, theme } = props
  return (
        <View style={[styles.digestBox, { borderColor: theme['c-border-background'] }]}>
          <Text size={12} style={{ fontWeight: 'bold' }}>{t('health_digest_title')}</Text>
          <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 4 }}>{t('health_digest_desc')}</Text>
          <TextInput
            value={digestToken}
            onChangeText={setDigestTokenValue}
            placeholder={t('health_digest_placeholder')}
            autoCapitalize={'none'}
            autoCorrect={false}
            secureTextEntry
            placeholderTextColor={theme['settings-font-label']}
            style={[styles.digestInput, { color: theme['settings-font-main'], borderColor: theme['c-border-background'] }]}
          />
          <View style={styles.btnRow}>
            <Button onPress={saveDigestToken} disabled={digestBusy}>{t('health_digest_save')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={pushDigestNow} disabled={digestBusy}>{t('health_digest_now')}</Button>
            <View style={styles.btnGap} />
            <Button onPress={clearDigestToken} disabled={digestBusy}>{t('health_digest_clear')}</Button>
          </View>
          {digestStatus ? <Text size={11} color={theme['settings-font-label']} style={{ marginTop: 6 }}>{digestStatus}</Text> : null}
        </View>
  )
}
