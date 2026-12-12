// 授权公钥（ed25519，hex）。私钥只在发布者本机（不随仓库分发）。
// 换钥流程见 docs/LICENSE_SYSTEM.md：重新 keygen → 覆盖本文件 → 重新出包；旧码全部失效。
export const LICENSE_PUBLIC_KEY_HEX = 'd7de00a5cdc3b4023edc2a46aaa4f85bf3b5f15b211698479756bec30dd5885e'

// 吊销清单的远端地址（GitHub raw 静态文件，不是自建服务器）
export const REVOKE_LIST_URL = 'https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json'

// 授权码前缀
export const LICENSE_PREFIX = 'LXLIC1'

// 吊销清单前缀
export const REVOKE_PREFIX = 'LXREV1'
