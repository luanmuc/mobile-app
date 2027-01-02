import { useCallback, useEffect, useState } from 'react'
import { View, ScrollView, TextInput, TouchableOpacity } from 'react-native'
import { Navigation } from 'react-native-navigation'

import Text from '@/components/common/Text'
import { createStyle, clipboardWriteText, requestStartupPermissions, openAppDetailsPermissionSettings } from '@/utils/tools'
import { scanQrCode } from '@/utils/nativeModules/utils'
import { useTheme } from '@/store/theme/hook'
import ModalContent from './ModalContent'
import {
  activateLicense,
  deactivateLicense,
  getLicenseStatus,
  isLicenseCodeText,
  normalizeLicenseScanText,
  refreshRevocation,
  reloadSources,
  type LicenseStatus,
} from '@/core/license'
import { toLogText } from '@/utils/logger'

// 离线授权激活/状态页。文案只用中文：这是私人定制分支，不追求多语维护成本。
const Content = ({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const errorColor = theme['c-font-danger']
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cameraDenied, setCameraDenied] = useState(false)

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
    clipboardWriteText(`设备码：${status.deviceCode}\n设备名：${status.deviceName}`)
    setMessage('设备码和设备名已复制，发给发布者换激活码')
  }

  const submitCode = async(raw: string) => {
    const text = normalizeLicenseScanText(raw)
    if (!text) {
      setError('先把激活码整段粘进来')
      return
    }
    if (!isLicenseCodeText(text)) {
      setError('激活码格式不对（应为完整的 LXLIC1.xxxxx.yyyyy）')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await activateLicense(text)
      if (!res.ok) {
        setError(res.error ?? '激活失败')
        return
      }
      setCode('')
      setMessage('激活成功，正在加载音源…')
      await reloadSources()
      await reload()
      setTimeout(() => {
        void Navigation.dismissOverlay(componentId)
        setTimeout(() => { void requestStartupPermissions() }, 1100)
      }, 800)
    } catch (e) {
      setError(`激活失败：${toLogText(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleActivate = () => {
    void submitCode(code)
  }

  const handleScan = async() => {
    if (busy) return
    setError('')
    setMessage('')
    setCameraDenied(false)
    setBusy(true)
    let raw = ''
    try {
      raw = await scanQrCode()
    } catch (e) {
      setBusy(false)
      const errCode = (e as { code?: string })?.code
      if (errCode === 'E_SCAN_CANCELLED') {
        setMessage('已取消扫码')
      } else if (errCode === 'E_PERMISSION_DENIED') {
        setCameraDenied(true)
        setError('没有相机权限，无法扫码；可点下方按钮去系统设置授权相机，或直接粘贴激活码')
      } else if (errCode === 'E_UNSUPPORTED') {
        setError('当前平台不支持扫码，请继续粘贴激活码')
      } else {
        setError(`扫码失败：${toLogText(e)}`)
      }
      return
    }
    setBusy(false)
    const text = normalizeLicenseScanText(raw)
    if (!isLicenseCodeText(text)) {
      setError('扫到的不是激活码二维码（内容应以 LXLIC1. 开头）')
      return
    }
    setCode(text)
    await submitCode(text)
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
      <Text style={styles.subtitle} size={12}>离线授权 · 只认这台设备</Text>
      <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
        <View style={{ ...styles.statusCard, backgroundColor: status?.revoked ? 'rgba(230,74,74,0.10)' : theme['c-primary-alpha-900'] }}>
          <View style={styles.statusRow}>
            <View style={{ ...styles.dot, backgroundColor: status == null ? theme['c-font-label'] : status.revoked ? errorColor : status.activated ? theme['c-primary'] : theme['c-font-label'] }} />
            <Text size={14} style={styles.statusText} color={status?.revoked ? errorColor : status?.activated ? theme['c-primary-font'] : theme['c-font']}>
              {status == null
                ? '读取中…'
                : status.revoked
                  ? '已被吊销（发布者撤销了这台设备的授权）'
                  : status.activated
                    ? `已激活 · ${expiresText}`
                    : '未激活（音源不可用）'}
            </Text>
          </View>
          {status?.payload ? <Text size={12} style={styles.statusHint}>授权 ID：{status.payload.id}{status.payload.deviceName ? ` · 设备名：${status.payload.deviceName}` : ''}{status.payload.note ? ` · ${status.payload.note}` : ''}</Text> : null}
        </View>

        <Text style={styles.sectionLabel} size={13}>本机设备码</Text>
        <Text size={12} style={styles.hint}>本机设备名：{status?.deviceName ?? '读取中…'}</Text>
        <View style={{ ...styles.codeBox, borderColor: theme['c-border-background'] }}>
          <Text selectable style={styles.deviceCode} color={theme['c-font']}>
            {status?.deviceCode ?? '…'}
          </Text>
          <TouchableOpacity onPress={handleCopyDevice} style={{ ...styles.copyChip, backgroundColor: theme['c-primary-alpha-900'] }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text size={12} color={theme['c-primary-font']}>复制</Text>
          </TouchableOpacity>
        </View>
        <Text size={12} style={styles.hint}>把这行发给发布者，换回一段只在这台设备有效的激活码。清除软件数据后设备码不变（重新粘贴同一激活码即可，无需重签）；刷机、恢复出厂或换签名安装才会变。</Text>

        <Text style={styles.sectionLabel} size={13}>激活码</Text>
        <TouchableOpacity
          activeOpacity={0.75}
          disabled={busy}
          onPress={() => { void handleScan() }}
          style={{ ...styles.scanBtn, borderColor: theme['c-primary'], backgroundColor: theme['c-primary-alpha-900'], opacity: busy ? 0.6 : 1 }}
        >
          <Text size={14} color={theme['c-primary-font']}>扫码激活（二维码）</Text>
        </TouchableOpacity>
        <Text size={12} style={styles.scanHint}>扫描发布者发来的激活码二维码，自动填入并激活；也可以继续在下方粘贴。</Text>
        <TextInput
          value={code}
          onChangeText={setCode}
          multiline
          numberOfLines={4}
          autoCapitalize="none"
          autoCorrect={false}
          underlineColorAndroid="transparent"
          placeholder="粘贴完整的 LXLIC1.xxxxx.yyyyy"
          placeholderTextColor={theme['c-font-label']}
          style={{
            ...styles.input,
            color: theme['c-font'],
            backgroundColor: theme['c-primary-light-1000'],
            borderColor: theme['c-border-background'],
          }}
        />
        {error ? <View style={styles.errorBanner}><Text size={12} color={errorColor}>{error}</Text></View> : null}
        {cameraDenied ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => { void openAppDetailsPermissionSettings() }}
            style={{ ...styles.cameraSettingsBtn, borderColor: theme['c-primary'], backgroundColor: theme['c-primary-alpha-900'] }}
          >
            <Text size={12} color={theme['c-primary-font']}>去系统设置授权相机</Text>
          </TouchableOpacity>
        ) : null}
        {message ? <View style={{ ...styles.okBanner, backgroundColor: theme['c-primary-alpha-900'] }}><Text size={12} color={theme['c-primary-font']}>{message}</Text></View> : null}
        <View style={styles.btns}>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={busy}
            onPress={handleActivate}
            style={{ ...styles.btn, ...styles.btnPrimary, backgroundColor: theme['c-button-background'], opacity: busy ? 0.6 : 1 }}
          >
            <Text size={15} color={theme['c-button-font']}>{busy ? '激活中…' : '激活'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => { void Navigation.dismissOverlay(componentId) }}
            style={{ ...styles.btn, ...styles.btnGhost, borderColor: theme['c-border-background'] }}
          >
            <Text size={15} color={theme['c-font']}>关闭</Text>
          </TouchableOpacity>
        </View>

        <View style={{ ...styles.footer, borderTopColor: theme['c-primary-alpha-800'] }}>
          <Text size={11} style={styles.footerText}>吊销清单最近校验：{revokeText}</Text>
          {status?.payload
            ? (
                <TouchableOpacity onPress={handleDeactivate} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text size={11} style={styles.footerText}>清除本机授权</Text>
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
    marginBottom: 12,
    paddingLeft: 18,
    paddingRight: 18,
  },
  content: {
    flexGrow: 0,
  },
  title: {
    textAlign: 'center',
    fontWeight: 'bold',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
    opacity: 0.6,
  },
  statusCard: {
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    flexShrink: 1,
    fontWeight: 'bold',
  },
  sectionLabel: {
    fontWeight: 'bold',
    marginBottom: 8,
  },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 6,
  },
  deviceCode: {
    fontSize: 17,
    letterSpacing: 1.2,
    fontWeight: 'bold',
  },
  copyChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginLeft: 8,
  },
  hint: {
    lineHeight: 18,
    opacity: 0.65,
    marginBottom: 14,
  },
  statusHint: {
    lineHeight: 18,
    opacity: 0.65,
    marginTop: 6,
  },
  footerText: {
    lineHeight: 18,
    opacity: 0.65,
    marginBottom: 2,
  },
  scanBtn: {
    height: 42,
    borderWidth: 1,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  scanHint: {
    lineHeight: 18,
    opacity: 0.65,
    marginBottom: 10,
  },
  input: {
    minHeight: 92,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 13,
    textAlignVertical: 'top',
    marginBottom: 10,
  },
  errorBanner: {
    backgroundColor: 'rgba(230,74,74,0.10)',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  cameraSettingsBtn: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  okBanner: {
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  btns: {
    flexDirection: 'row',
    marginBottom: 18,
  },
  btn: {
    flexGrow: 1,
    flexShrink: 1,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    marginRight: 8,
  },
  btnGhost: {
    borderWidth: 1,
  },
  footer: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginBottom: 8,
  },
})

export default LicenseModal
