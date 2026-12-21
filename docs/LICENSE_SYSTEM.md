# 离线授权（激活码）系统设计

> 目标：让这个定制版**只有拿到授权的人能用**，且授权**可撤销**；不依赖任何服务器。
> 落地版本：`v1.9.4-b5`（2026-12-12 推送构建）；2026-12-21 增补激活码二维码扫码（随下一构建出包，粘贴激活完整保留）。门禁脚本：`scripts/check_license_system.js`（功能，10 项）+ `scripts/check_license_stress.js`（压测，18 项），均进 CI `checks` job。

## 1. 先说边界：这套东西能防谁、不能防谁

| 场景 | 是否挡住 | 说明 |
|---|---|---|
| 把 APK 直接转发给别人装 | ✅ 挡住 | 别人的设备码不同，没有对应激活码 → 无音源、无播放链 |
| 把自己的激活码发给别人 | ✅ 挡住 | 激活码里签了设备码，换设备验签不过 |
| 被撤销授权后继续用 | ✅ 联网时挡住 | 启动拉签名吊销清单，命中即锁；离线时用本地缓存 |
| 改 APK 常量、Hook 掉 `isUnlocked` | ❌ 挡不住 | 客户端校验必然可绕，这是原理级限制 |
| 把音源脚本抠到原版洛雪里用 | ❌ 挡不住 | 门禁在 App 层，脚本本身不做校验（做了也无意义：离线密钥=公开） |
| 换掉 APK 内公钥重新签名 | ❌ 挡不住 | 同上，能做到这步的人已经是逆向工程水平 |

**结论**：这是一道"防转发/防白嫖"的闸，不是 DRM。真正的强约束只能来自服务端，而本项目刻意不建服务器。

## 2. 组成

| 位置 | 作用 | 是否入库 |
|---|---|---|
| `src/core/license/codec.ts` | 编码层：Crockford Base32、base64url、hex、设备码派生与校验位 | ✅ |
| `src/core/license/verify.ts` | 纯逻辑：授权码/吊销清单的验签与解析、seq 回滚判定（Node 侧共用同一份） | ✅ |
| `src/core/license/index.ts` | App 胶水：采集设备指纹、AsyncStorage 落库、拉吊销清单、门禁判定、激活后热加载 | ✅ |
| `src/core/license/pubkey.ts` | 内置公钥 + 吊销清单 URL + 前缀常量 | ✅ |
| `src/navigation/components/LicenseModal.tsx` | 激活/状态页（设备码复制、扫码激活、粘贴激活码、吊销状态） | ✅ |
| `android/.../UtilsModule.java` | 新增 `getAndroidId` / `getAppSignatureSha256` / `scanQrCode`（离线 ZXing 扫码，MainActivity 回传结果） | ✅ |
| `licensing/revoked.json` | 签名后的吊销清单（GitHub raw 静态文件） | ✅ |
| `scripts/license/lx-license.mjs` | 签发工具：keygen / issue（`--qr <png>` 可选生成激活码二维码）/ revoke / publish / verify / list | ✅ |
| `scripts/license/selftest.mjs` | 29 条真密码学自测 | ✅ |
| `scripts/check_license_system.js` | 门禁：真跑签发链路 + `--qr` 二维码 + 静态防回归（10 项） | ✅ |
| `scripts/check_license_stress.js` + `scripts/license/stress-worker.mjs` | 压测：大输入/并发/篡改/fuzz/边界 18 项（S29） | ✅ |
| `~/.lx-license/license.key` | **ed25519 私钥** | ❌ 永不入库（`.gitignore` 已挡） |
| `~/.lx-license/issued.json` | 签发台账（谁/哪台设备/何时） | ❌ 不入库（避免设备码进公开仓库） |

## 3. 设备码

```
material = "lx-license-v1|" + ANDROID_ID + "|" + APK签名证书SHA256 + "|" + 首次安装随机号
deviceCode = Base32Crockford(sha256(material))[:15] + 1位校验位  →  形如 0QGG-HXTZ-ME28-FV9X
```

- **为什么掺签名证书**：同一个 APK 换签名重新打包，设备码会变，防止"把授权文件搬到自己改的包上"。
- **为什么要首次安装随机号**：`ANDROID_ID` 在 8.0+ 已按应用签名隔离，但仍可能被伪造/复用；加一个本地随机尾巴，让设备码不可被离线推算。
- **校验位**：手抄错一位能当场发现（`isValidDeviceCode`），容错抄写：小写、空格、去横线、`O→0`、`I/L→1`、`U→V`。
- **什么时候会变**（换码就得重签）：恢复出厂、刷机、卸载重装（随机号丢失）、换签名安装。
- **并发单飞（R96）**：`getDeviceCode()` / `getInstallId()` 共享进行中的 Promise；启动门禁与授权弹窗并发调用时不会各生成一个安装随机号互相覆盖，失败时清空 Promise 允许重试。

## 4. 激活码

文本形态三段式，整段复制粘贴或扫码填入：

```
LXLIC1.<base64url(payload JSON)>.<base64url(ed25519 签名)>
payload = { v:1, dev:"设备码", exp:0|到期秒, seq:序号, id:"LX-XXXX-1", iat:签发秒, note?:"备注" }
```

- **二维码扫码（2026-12-21 增补）**：二维码内容就是完整的 `LXLIC1.xxx.yyy` 文本，不新增格式、不改签名与验签分支。发布端 `issue --qr <输出.png>` 在输出文本码的同时生成一张 PNG（纠错级别 M、720px）；App 激活页「扫码激活（二维码）」调用离线 ZXing 相机扫码，扫到后去空白→`isLicenseCodeText()` 形态预检→自动填入并走同一个 `activateLicense()`（验签 → 设备码比对 → 过期判定 → 吊销检查）。取消扫码/拒绝相机权限/扫到非激活码二维码都有中文提示；原粘贴输入框与「激活」按钮保持不变。

- 签名对象是**载荷的 base64url 字符串本身**（不是 JSON），避免"重新序列化后字节不一致"这类经典验签坑。
- `exp = 0` 永久；`--days N` 可签临时码；`id` 用于按授权吊销。
- App 侧验签顺序：格式 → 前缀 → ed25519 验签 → 设备码比对 → 过期判定。任一不过直接给出中文原因（激活页会原样显示）。
- **过期状态一致（R96）**：`getLicenseStatus().activated` 与 `isUnlocked()` 共用 `isLicenseExpired()`；运行期跨过 `exp` 边界后状态立即变为未激活，不再出现「状态页显示已激活、实际已锁定」的分裂。

## 5. 吊销（可撤销）

- 清单格式同样三段式：`LXREV1.<base64url(json)>.<base64url(sig)>`，json 为 `{ v, seq, updatedAt, devices:[], licenses:[] }`。
- 托管：`https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json`（静态文件，不是自建服务器）。
- 启动流程：**先按本地缓存判定**（立即出结果）→ 异步拉远端 → 验签 + `seq` 单调（远端 < 本地即拒绝，防回放）→ 更新缓存 → 命中则重新判定并把用户锁回去。
- 离线容错：拉不到/验签失败一律沿用本地缓存，不误伤已激活用户。
- `seq` 必须递增：每次 `revoke`/`publish` 都会 +1 或显式 `--seq`；远端被换成旧版本时 App 会忽略。
- **同 seq 刷新也更新校验时间（R96）**：远端 `seq` 与本地相同但验签通过时，保留本地清单并写入新的 `checkedAt`（`revokeUpdatedAt`），避免授权页「吊销清单最近校验」永远停在首次拉取时间。

## 6. 门禁点（两处，缺一不可）

1. `src/core/init/userApi/index.ts`：未授权时 `setUserApiList([])` 并直接返回 —— **不导入内置源、不加载任何脚本**。
2. `src/core/music/online.ts` 的 `getMusicUrl` 开头：未授权直接抛「未授权」并弹激活页 —— 挡住**原生平台 SDK（kw/kg/tx…）与 URL 缓存**这条绕过路径。

> 只做第 1 处是不够的：内置 SDK 不经过脚本也能取链，等于没锁。这是首版实现时的真实缺口，已由门禁 L8 钉住。

本地文件播放不拦（用户自己的文件，与授权无关）。

## 7. 发布者操作手册

一次准备（只需一次）：

```bash
node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs keygen
# 私钥默认写 ~/.lx-license/license.key（600）；公钥打印出来
# 把公钥填进 src/core/license/pubkey.ts 的 LICENSE_PUBLIC_KEY_HEX，重新出包
```

给用户签一份（用户先把「设置 → 关于 → 本机授权」里的设备码发给你）：

```bash
node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs issue \
  --device 0QGG-HXTZ-ME28-FV9X --note "老张" [--days 30] [--qr activation.png]
# 输出第一行就是整段激活码，直接发给对方；--qr 同时生成二维码图片（内容与文本码完全一致）
# 台账自动写到 ~/.lx-license/issued.json
```

撤销某个人的授权：

```bash
node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs revoke \
  --device 0QGG-HXTZ-ME28-FV9X --reason "转卖"
# 或按授权 id 撤：--id LX-0QGGHXTZ-1
# 写入 licensing/revoked.json（已签名），提交推送后 App 下次启动生效
```

其它：

```bash
... publish      # 按当前台账重签一份清单（可为空，用于首次建立文件）
... list         # 看签过谁
... verify --device <码> --code "<激活码>"   # 本机核对某段码
```

## 8. 换钥 / 全员失效

`keygen --force` 会生成新钥对；把新公钥写进 `pubkey.ts` 并出包后，**所有旧激活码立即失效**（签名的吊销清单也要用新私钥重签一次 `publish`）。这是"最狠的一键重置"，慎用。

## 9. 排障

| 现象 | 原因 / 处理 |
|---|---|
| 「授权码不是发给这台设备的」 | 设备码变了（重装/刷机/换签名）→ 让对方重发设备码，重签 |
| 「验签失败」 | 复制缺字符、混入空格以外的字符、或用了别的密钥签的码 |
| 「已被发布者吊销」 | 命中吊销清单（按设备或按 id） |
| 启动没弹激活页但没声音 | 先看「设置 → 关于 → 本机授权」状态；老版本（< b4）没有授权系统 |
| 吊销后仍能用 | 设备离线且本地缓存还没更新；联网启动一次即生效 |
| 拉不到吊销清单 | 不影响已激活用户（本地缓存兜底）；检查 raw 链接与仓库是否公开 |

## 10. 门禁与测试

- `node scripts/check_license_system.js`：真跑 keygen→issue→verify→revoke（含"改一位即拒"）+ 跑 `selftest.mjs` + 静态核对门禁点/弹窗注册/原生桥/产物/私钥不入仓 + `issue --qr` 真出 PNG 二维码并校验魔数/内容预检/空白归一化 + 扫码原生桥/相机权限/ZXing 依赖/激活页按钮防回归，共 **10 项**（L1~L10），已进 CI `checks` job。
- `node scripts/check_license_stress.js`：**18 项**（LS1~LS18）压力/边界——2000 次验签与 2000 次单字符篡改、200 并发、2000 条吊销清单×1000 次查询、1MB/10MB 垃圾、10 万字符备注、500 组 fuzz、seq 边界、1 万设备码派生、100KB 往返、原型污染、过期矩阵；LS17/LS18 静态钉住 `isRevokedBy` 单遍扫描与 `base32Encode` 不退化 O(n²)。首跑 17/1 的 LS2 是测试自身取位 bug（字母表 +64 绕回原字符），已修。
- `node --experimental-strip-types --no-warnings scripts/license/selftest.mjs`：29 条密码学断言（设备码确定性/校验位/抄写容错、篡改/过期/换钥/跨设备拒收、吊销命中与 seq 回滚、编解码往返、仓库产物验签）。
- 为什么用 `--experimental-strip-types` 直接加载 `.ts`：签发工具与 App 共用 `codec.ts` / `verify.ts`，从根上避免"两套实现漂移"。
