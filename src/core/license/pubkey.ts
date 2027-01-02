// 授权公钥（ed25519，hex）。私钥只在发布者本机（不随仓库分发）。
// 换钥流程见 docs/LICENSE_SYSTEM.md：重新 keygen → 覆盖本文件 → 重新出包；旧码全部失效。
export const LICENSE_PUBLIC_KEY_HEX = 'd7de00a5cdc3b4023edc2a46aaa4f85bf3b5f15b211698479756bec30dd5885e'

// 吊销清单的远端地址（GitHub raw 静态文件，不是自建服务器）
export const REVOKE_LIST_URL = 'https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json'
// 吊销清单镜像（国内 raw 常被重置；全部签名验签，镜像不可信也不会被采纳）
export const REVOKE_LIST_URLS = [
  REVOKE_LIST_URL,
  'https://cdn.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/revoked.json',
  'https://fastly.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/revoked.json',
  'https://gcore.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/revoked.json',
  'https://gh-proxy.com/https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json',
  'https://ghfast.top/https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json',
] as const

// 升级策略远端地址（签名清单，按版本控制哪些设备可收到 App 升级推送）
export const UPGRADE_LIST_URL = 'https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/upgrades.json'
// 升级策略镜像（与吊销清单同一组镜像，并行拉取后按签名校验 + 最高 seq 采纳）
export const UPGRADE_LIST_URLS = [
  UPGRADE_LIST_URL,
  'https://cdn.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/upgrades.json',
  'https://fastly.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/upgrades.json',
  'https://gcore.jsdelivr.net/gh/luanmuc/mobile-app@master/licensing/upgrades.json',
  'https://gh-proxy.com/https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/upgrades.json',
  'https://ghfast.top/https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/upgrades.json',
] as const

// 授权码前缀
export const LICENSE_PREFIX = 'LXLIC1'

// 吊销清单前缀
export const REVOKE_PREFIX = 'LXREV1'

// 升级策略签名前缀
export const UPGRADE_PREFIX = 'LXUPG1'
