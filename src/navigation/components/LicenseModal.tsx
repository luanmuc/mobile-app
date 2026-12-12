import { useCallback, useEffect, useState } from 'react'
import { View, ScrollView, TextInput, TouchableOpacity } from 'react-native'
import { Navigation } from 'react-native-navigation'

import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { createStyle, clipboardWriteText } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import ModalContent from './ModalContent'
import {
  activateLicense,
  deactivateLicense,
  getLicenseStatus,
  refreshRevocation,
  reloadSources,
  type LicenseStatus,
} from '@/core/license'
import { toLogText } from '@/utils/logger'

// 离线授权激活/状态页。文案只用中文：这是私人定制分支，不追求多语维护成本。
const Content = ({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async() => {
    try {
      setStatus(await getLicenseStatus())
    } catch (e) {
      setError(`读取授权状态失败：${toLogText(e)}`)
    }
  }, [])

  useEffect(() => {
    void reload()
    // 打开就顺手拉一次吊销清单（失败不影响本地已激活状态）
    void refreshRevocation().then(async() => { await reload() })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleCopyDevice = () => {
    if (!status) return
    clipboardWriteText(status.deviceCode)
    setMessage('设备码已复制，发给发布者换激活码')
  }

  const handleActivate = async() => {
    if (!code.trim()) {
      setError('先把激活码整段粘进来')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await activateLicense(code)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setCode('')
      setMessage('激活成功，正在加载音源…')
      await reloadSources()
      await reload()
      setTimeout(() => {
        void Navigation.dismissOverlay(componentId)
      }, 800)
    } catch (e) {
      setError(`激活失败：${toLogText(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleDeactivate = async() => {
    setBusy(true)
    try {
      await deactivateLicense()
      await reload()
      setMessage('本机授权已清除（音源要重启 App 后才会断开）')
    } finally {
      setBusy(false)
    }
  }

  const expiresText = (() => {
    if (!status?.payload) return ''
    return status.payload.exp
      ? `有效期至 ${new Date(status.payload.exp * 1000).toLocaleDateString()}`
      : '永久有效'
  })()

  const revokeText = (!status || status.revokeSeq < 0)
    ? '尚未拉取过（离线不影响使用）'
    : `${new Date(status.revokeUpdatedAt).toLocaleString()} · seq ${status.revokeSeq}`

  return (
    <View style={styles.main}>
      <Text style={styles.title} size={18}>授权激活</Text>
      <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
        <View style={styles.block}>
          <Text size={13} style={styles.label}>当前状态</Text>
          <Text style={styles.value} color={status?.activated ? theme['c-primary-font'] : theme['c-button-background']}>
            {status == null
              ? '读取中…'
              : status.revoked
                ? '已被吊销（发布者撤销了这台设备的授权）'
                : status.activated
                  ? `已激活 · ${expiresText}`
                  : '未激活（音源不可用）'}
          </Text>
          {status?.payload ? <Text size={12} style={styles.hint}>授权 ID：{status.payload.id}{status.payload.note ? ` · ${status.payload.note}` : ''}</Text> : null}
        </View>

        <View style={styles.block}>
          <Text size={13} style={styles.label}>本机设备码</Text>
          <Text selectable style={styles.deviceCode} color={theme['c-primary-font']}>
            {status?.deviceCode ?? '…'}
          </Text>
          <Text size={12} style={styles.hint}>把这行发给发布者，换回一段只在这台设备有效的激活码。刷机、恢复出厂或换签名安装都会变。</Text>
          <TouchableOpacity onPress={handleCopyDevice} style={styles.copyBtn}>
            <Text size={13} color={theme['c-primary-font']}>复制设备码</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.block}>
          <Text size={13} style={styles.label}>激活码</Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            multiline
            numberOfLines={4}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="粘贴完整的 LXLIC1.xxxxx.yyyyy"
            placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
            style={{
              ...styles.input,
              color: theme['c-font'],
              backgroundColor: theme['c-primary-light-100-alpha-100'],
            }}
          />
          {error ? <Text size={12} style={styles.error}>{error}</Text> : null}
          {message ? <Text size={12} style={styles.message} color={theme['c-primary-font']}>{message}</Text> : null}
          <View style={styles.btns}>
            <Button disabled={busy} style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }} onPress={handleActivate}>
              <Text color={theme['c-button-font']}>激活</Text>
            </Button>
            <Button style={{ ...styles.btn, backgroundColor: theme['c-primary-light-100-alpha-100'] }} onPress={() => { void Navigation.dismissOverlay(componentId) }}>
              <Text>关闭</Text>
            </Button>
          </View>
        </View>

        <View style={styles.block}>
          <Text size={12} style={styles.hint}>吊销清单最近校验：{revokeText}</Text>
          {status?.payload
            ? (
                <TouchableOpacity onPress={handleDeactivate} style={styles.copyBtn}>
                  <Text size={12} style={styles.hint}>清除本机授权</Text>
                </TouchableOpacity>
              )
            : null}
        </View>
      </ScrollView>
    </View>
  )
}

const LicenseModal = ({ componentId }: { componentId: string }) => (
  <ModalContent>
    <Content componentId={componentId} />
  </ModalContent>
)

const styles = createStyle({
  main: {
    flexShrink: 1,
    marginTop: 15,
    marginBottom: 10,
    paddingLeft: 15,
    paddingRight: 15,
  },
  content: {
    flexGrow: 0,
  },
  title: {
    textAlign: 'center',
    marginBottom: 15,
  },
  block: {
    marginBottom: 16,
  },
  label: {
    marginBottom: 4,
    fontWeight: 'bold',
  },
  value: {
    fontSize: 14,
    marginBottom: 4,
  },
  deviceCode: {
    fontSize: 18,
    letterSpacing: 1,
    marginTop: 2,
    marginBottom: 4,
  },
  hint: {
    lineHeight: 17,
    opacity: 0.75,
  },
  copyBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  input: {
    minHeight: 76,
    borderRadius: 4,
    padding: 8,
    fontSize: 13,
    textAlignVertical: 'top',
    marginTop: 4,
  },
  error: {
    marginTop: 6,
    color: '#e64a4a',
  },
  message: {
    marginTop: 6,
  },
  btns: {
    flexDirection: 'row',
    marginTop: 12,
  },
  btn: {
    flexGrow: 1,
    flexShrink: 1,
    marginLeft: 8,
  },
})

export default LicenseModal
