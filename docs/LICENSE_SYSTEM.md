# 离线授权（激活码）系统设计

> 目标：让这个定制版**只有拿到授权的人能用**，且授权**可撤销**；不依赖任何服务器。
> 落地版本：`v1.9.4-b5`（2026-12-12 推送构建）；2026-12-21 增补激活码二维码扫码（随下一构建出包，粘贴激活完整保留）。2027-01-02 R175 增补**升级推送与激活码绑定**（默认全部拒绝，仅默认列表/单版本白名单授权可收到升级）。门禁脚本：`scripts/check_license_system.js`（功能，12 项）+ `scripts/check_license_stress.js`（压测，19 项），均进 CI `checks` job。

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
| `src/core/license/verify.ts` | 纯逻辑：授权码/吊销清单/升级策略的验签与解析、seq 回滚判定、升级授权判定（Node 侧共用同一份） | ✅ |
| `src/core/license/index.ts` | App 胶水：采集设备指纹、AsyncStorage 落库、拉吊销清单、门禁判定、激活后热加载 | ✅ |
| `src/core/license/upgrade.ts` | 升级策略拉取/验签/缓存/seq 防回滚；未激活/已吊销/已过期一律拒绝；供更新检查与下载链路调用 | ✅ |
| `src/core/license/pubkey.ts` | 内置公钥 + 吊销清单/升级策略多镜像 URL 列表（各 6 源）+ 前缀常量 | ✅ |
| `src/core/license/manifestFetch.ts` | 签名清单多源并行拉取：单源 5s 超时、首个有效结果后 600ms 收尾取最高 seq、全失败返回错误明细（R184） | ✅ |
| `src/navigation/components/LicenseModal.tsx` | 激活/状态页（设备码复制、扫码激活、粘贴激活码、吊销状态） | ✅ |
| `android/.../UtilsModule.java` | 新增 `getAndroidId` / `getAppSignatureSha256` / `scanQrCode`（离线 ZXing 扫码，MainActivity 回传结果） | ✅ |
| `licensing/revoked.json` | 签名后的吊销清单（GitHub raw 静态文件） | ✅ |
| `licensing/upgrades.json` | 签名后的升级授权清单（默认拒绝 `defaultAllow=false`，仅默认列表/单版本白名单可收到升级） | ✅ |
| `scripts/license/lx-license.mjs` | 签发工具：keygen / issue（默认同时生成激活码二维码到 `<私钥目录>/qr/<授权ID>.png`；`--qr <png>` 可指定路径，`--no-qr` 可关闭）/ revoke / publish / verify / list / upgrade list|publish|allow|deny|remove | ✅ |
| `scripts/license/selftest.mjs` | 50 条真密码学自测（含稳定设备码、升级策略默认拒绝/默认列表/单版本覆盖/deny 优先、多源拉取回退/篡改拒收/取最高 seq/中止慢源） | ✅ |
| `scripts/check_license_system.js` | 门禁：真跑签发链路 + 默认/`--qr` 二维码 + 升级授权全流程 + 静态防回归（12 项） | ✅ |
| `scripts/check_license_stress.js` + `scripts/license/stress-worker.mjs` | 压测：大输入/并发/篡改/fuzz/边界/大升级策略 19 项（S29） | ✅ |
| 本地工作区 `license-keys/license.key`（`~/.lx-license` 软链指向） | **ed25519 私钥** | ❌ 永不入库（`.gitignore` 已挡） |
| 本地工作区 `license-keys/issued.json` | 签发台账（谁/哪台设备/何时） | ❌ 不入库（避免设备码进公开仓库） |
| 本地工作区 `license-keys/upgrade-state.json` | 升级授权台账（默认列表、单版本覆盖、变更历史）；用于重签 `licensing/upgrades.json` | ❌ 不入库 |

## 3. 设备码

```
R173 起（稳定设备码）：
material = "lx-license-v2|" + ANDROID_ID + "|" + APK签名证书SHA256
deviceCode = Base32Crockford(sha256(material))[:15] + 1位校验位  →  形如 0QGG-HXTZ-ME28-FV9X

旧版（已废弃，不再用于验签）：
material = "lx-license-v1|" + ANDROID_ID + "|" + APK签名证书SHA256 + "|" + 首次安装随机号
```

- **为什么掺签名证书**：同一个 APK 换签名重新打包，设备码会变，防止"把授权文件搬到自己改的包上"。
- **R173 为什么去掉首次安装随机号**：旧版随机号存在 App 本地 `/data`，用户一「清除软件数据」就被删掉，重建后设备码变化，旧激活码全部绑定旧码 → 同一台设备也必须重签。改为只依赖 `ANDROID_ID`（Android 8+ 按「签名证书 + 用户 + 设备」隔离，清数据/同签名重装不变）+ 签名证书 SHA-256 后，**清除软件数据或同签名重装设备码不变**；清数据会同时清掉本地授权记录，所以仍需重新输入激活码，但直接粘贴原来那份就行，**不用重签**。
- **旧版兼容已移除（R174）**：按用户要求「不用管老用户，把之前的授权全部吊销」——新包不再按旧版 `lx-license-v1|…` 随机号设备码验签，旧授权已在 `licensing/revoked.json` 中全部吊销（设备 `0QGG-HXTZ-ME28-FV9X` / `GFZ6-TG4T-VC9D-0DYM`，授权 `LX-0QGGHXTZ-1` / `LX-GFZ6TG4T-2` / `LX-GFZ6TG4T-3`，seq=5），所有用户都需用新的稳定设备码重新授权。
- **原生标识缺失兜底**：`getAndroidId` 或签名 SHA 读取失败时回退带首次安装随机号的 `lx-license-v2-fallback|…` 方案并记日志，避免不同设备被算成同一个码；此时清数据仍会变码。
- **校验位**：手抄错一位能当场发现（`isValidDeviceCode`），容错抄写：小写、空格、去横线、`O→0`、`I/L→1`、`U→V`。
- **什么时候会变**（换码就得重签）：恢复出厂、刷机、换签名安装；清除软件数据、同签名普通重装/覆盖升级不会变。
- **并发单飞（R96/R173）**：`getDeviceIdentity()` / `getDeviceCode()` / `getInstallId()`（仅兜底）共享进行中的 Promise；启动门禁与授权弹窗并发调用时不会各生成一个安装随机号互相覆盖，失败时清空 Promise 允许重试。

## 4. 激活码

文本形态三段式，整段复制粘贴或扫码填入：

```
LXLIC1.<base64url(payload JSON)>.<base64url(ed25519 签名)>
payload = { v:1, dev:"设备码", exp:0|到期秒, seq:序号, id:"LX-XXXX-1", iat:签发秒, deviceName?:"自定义设备名", note?:"备注" }
```

- **二维码扫码（2026-12-21 增补）**：二维码内容就是完整的 `LXLIC1.xxx.yyy` 文本，不新增格式、不改签名与验签分支。发布端 `issue` 默认在输出文本码的同时生成二维码 PNG（纠错级别 M、720px，默认保存 `<私钥目录>/qr/<授权ID>.png`；`--qr <输出.png>` 可指定路径，`--no-qr` 可关闭）；App 激活页「扫码激活（二维码）」调用离线 ZXing 相机扫码，扫到后去空白→`isLicenseCodeText()` 形态预检→自动填入并走同一个 `activateLicense()`（验签 → 设备码比对 → 过期判定 → 吊销检查）。取消扫码/拒绝相机权限/扫到非激活码二维码都有中文提示；原粘贴输入框与「激活」按钮保持不变。

- 签名对象是**载荷的 base64url 字符串本身**（不是 JSON），避免"重新序列化后字节不一致"这类经典验签坑。
- `exp = 0` 永久；`--days N` 可签临时码；`id` 用于按授权吊销（每张激活码唯一）；`deviceName` 为发布端 `issue --name` 自定义设备名，随签名载荷一起验签并写入台账，App 激活页显示；`note` 仍为发布者内部备注。
- **设备名登记（R174）**：App 激活页通过原生 `getDeviceName()` 读取本机系统设备名（厂商 + 型号），与设备码一起展示/复制；发布者用 `issue --name "用户的手机"` 写入授权与 `issued.json` 台账，`list` 显示每条授权的授权 ID / 设备名 / 设备码 / 状态；`revoke --name "用户的手机"` 仅在该设备名命中唯一一条授权时按对应授权 ID 吊销，重名时报错并列出候选 `--id`。
- App 侧验签顺序：格式 → 前缀 → ed25519 验签 → 设备码比对 → 过期判定。任一不过直接给出中文原因（激活页会原样显示）。
- **过期状态一致（R96）**：`getLicenseStatus().activated` 与 `isUnlocked()` 共用 `isLicenseExpired()`；运行期跨过 `exp` 边界后状态立即变为未激活，不再出现「状态页显示已激活、实际已锁定」的分裂。

## 5. 吊销（可撤销）

- 清单格式同样三段式：`LXREV1.<base64url(json)>.<base64url(sig)>`，json 为 `{ v, seq, updatedAt, devices:[], licenses:[] }`。
- 托管：`https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/revoked.json`（静态文件，不是自建服务器）；R184 起同时并行拉取 5 个镜像（jsDelivr cdn/fastly/gcore、gh-proxy.com、ghfast.top），验签后取最高 `seq`，全部失败沿用本地缓存。
- 启动流程：**先按本地缓存判定**（立即出结果）→ 异步拉远端 → 验签 + `seq` 单调（远端 < 本地即拒绝，防回放）→ 更新缓存 → 命中则重新判定并把用户锁回去。
- 离线容错：拉不到/验签失败一律沿用本地缓存，不误伤已激活用户。
- `seq` 必须递增：每次 `revoke`/`publish` 都会 +1 或显式 `--seq`；远端被换成旧版本时 App 会忽略。
- **同 seq 刷新也更新校验时间（R96）**：远端 `seq` 与本地相同但验签通过时，保留本地清单并写入新的 `checkedAt`（`revokeUpdatedAt`），避免授权页「吊销清单最近校验」永远停在首次拉取时间。

## 5b. 升级推送授权（R175，默认全部拒绝）

**目标**：App 升级与激活码绑定，发布者可控制哪些设备收到升级；默认**所有设备都不能自动收到升级**，必须显式加入默认列表才可升级。

- **清单格式**：`LXUPG1.<base64url(json)>.<base64url(ed25519 签名)>`，托管 `https://raw.githubusercontent.com/luanmuc/mobile-app/master/licensing/upgrades.json`（R184 起与吊销清单相同，raw + 5 个镜像并行拉取，验签后取最高 `seq`），App 内置公钥验签；结构与规则以 `src/core/license/verify.ts` 为准：
  ```
  {
    v: 1, seq, updatedAt,
    defaultAllow: false,              // 强制 false；即使私钥签了 true，App 也拒收
    allowLicenses: [...],             // 默认列表：可收到所有版本升级的授权 ID
    allowDevices: [...],              // 默认列表：可收到所有版本升级的设备码
    denyLicenses: [...],              // 全局拒绝授权 ID（最高优先级，所有版本生效）
    denyDevices: [...],               // 全局拒绝设备码
    releases: [                       // 可选：按精确版本覆盖（如 1.9.5-b6）
      { version, allowLicenses, allowDevices, denyLicenses, denyDevices }
    ]
  }
  ```
- **判定优先级**：未激活 / 已吊销 / 已过期 → 拒绝（`not_activated`）；全局 deny → 单版本 deny → （默认列表 allow ∪ 单版本 allow）→ 默认拒绝（`default_deny`）。`defaultAllow` 不能打开，单版本也不能放开“全部设备”；想给某版本加设备必须显式加白名单，想单独屏蔽默认列表里的设备用单版本 deny。
- **App 侧执行**：
  - `refreshUpgradePolicy()` 启动/检查更新时并行拉取多源并验签（`manifestFetch.ts`，单源 5s 超时，首个有效结果后 600ms 收尾取最高 `seq`），`seq` 只增不减（回滚忽略）；全部源失败/验签失败沿用本地已验签缓存；无缓存或清单缺失 → 默认拒绝（fail-closed），并记录来源与失败明细日志。
  - `isUpgradeAllowed(version)` 同时校验激活状态（含吊销/过期）与策略；`checkUpdate()` 在版本比较后判定，未获授权的新版本**不弹更新弹窗**并显示为当前已是最新；`downloadUpdate()` 与 `downloadNewVersion()` 下载前再判一次（防止检查后授权变化/被移出列表），未授权直接拒绝，错误码 `upgrade_not_authorized`。
  - 启动链自动检查更新等待吊销清单刷新完成后再执行，避免推送吊销后仍弹升级。
- **默认列表与单版本管理（发布者本机）**：
  ```bash
  # 允许某个授权收到升级（加入默认列表，所有版本生效）
  node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs upgrade allow --name "老张的手机"
  # 或按授权 ID / 设备码
  ... upgrade allow --id LX-0QGGHXTZ-1
  ... upgrade allow --device ZZZZ-ZZZZ-ZZZZ-ZZZZ
  # 只让某个版本额外允许 / 单独屏蔽某个已获默认授权的设备
  ... upgrade allow --version 1.9.5-b6 --id LX-XXXX
  ... upgrade deny  --version 1.9.5-b6 --name "老张的手机"
  # 移出允许/拒绝列表；查看当前策略（默认策略始终为拒绝）
  ... upgrade remove --id LX-XXXX
  ... upgrade list
  # 修改后按本地 upgrade-state.json 重签 licensing/upgrades.json
  ... upgrade publish
  ```
  - `--name` 通过 `issued.json` 台账唯一匹配授权 ID；重名报错要求改用 `--id`；已吊销/已过期授权禁止加入允许列表。
  - `upgrade` 修改直接递增 `seq` 并写 `licensing/upgrades.json`（本地台账 `license-keys/upgrade-state.json` 记录变更历史）；提交推送清单后 App 下次检查更新生效；`.github/workflows/release.yml` 已把 `licensing/**` 加入 `paths-ignore`，仅改策略/吊销清单不触发 APK 重编。
  - 吊销始终优先于升级白名单：即使设备仍在默认列表，授权被吊销/过期后 App 也一律不允许升级；`upgrade list` 会标注已吊销/已过期。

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

给用户签一份（用户先把「设置 → 关于 → 本机授权」里复制的设备码 + 设备名发给你）：

```bash
node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs issue \
  --device 0QGG-HXTZ-ME28-FV9X --name "老张的手机" --note "老张" [--days 30] [--qr activation.png | --no-qr]
# 输出第一行就是整段激活码，直接发给对方；默认同时在 <私钥目录>/qr/<授权ID>.png 生成二维码图片（内容与文本码完全一致），--qr 可指定路径、--no-qr 关闭
# 台账自动写到 license-keys/issued.json（本地工作区，不进 Git）
# 默认新授权不会收到升级；如需推送升级，追加：upgrade allow --id <授权ID> 或 --name "<设备名>"
```

撤销某个人的授权：

```bash
node --experimental-strip-types --no-warnings scripts/license/lx-license.mjs revoke \
  --device 0QGG-HXTZ-ME28-FV9X --reason "转卖"
# 或按授权码 id 撤：--id LX-0QGGHXTZ-1
# 或按自定义设备名撤：--name "老张的手机"（重名时会提示改用 --id）
# 写入 licensing/revoked.json（已签名），提交推送后 App 下次启动生效
```

升级授权管理（默认全部拒绝，必须加入默认列表才能收到升级）：

```bash
... upgrade allow --id LX-XXXX | --name "设备名" | --device 设备码   # 加入默认列表（所有版本）
... upgrade allow --version 1.9.5-b6 --id LX-XXXX                    # 仅该版本额外允许
... upgrade deny --version 1.9.5-b6 --id LX-XXXX                     # 仅该版本屏蔽（优先于默认列表）
... upgrade remove --id LX-XXXX                                      # 移出允许/拒绝列表
... upgrade list                                                     # 查看默认策略/默认列表/单版本覆盖/已吊销标记
... upgrade publish                                                  # 按本地状态重签 licensing/upgrades.json
```

其它：

```bash
... publish      # 按当前台账重签一份吊销清单（可为空，用于首次建立文件）
... list         # 看签过谁
... verify --device <码> --code "<激活码>"   # 本机核对某段码
```

## 8. 换钥 / 全员失效

`keygen --force` 会生成新钥对；把新公钥写进 `pubkey.ts` 并出包后，**所有旧激活码立即失效**（签名的吊销清单 `publish` 与升级策略 `upgrade publish` 都要用新私钥重签一次）。这是"最狠的一键重置"，慎用。

## 9. 排障

| 现象 | 原因 / 处理 |
|---|---|
| 「授权码不是发给这台设备的」 | 设备码变了（恢复出厂/刷机/换签名），或旧版随机号设备码的旧码（R174 已全部吊销并移除兼容）→ 用新稳定设备码重签；换稳定码后清数据不用再签 |
| 「验签失败」 | 复制缺字符、混入空格以外的字符、或用了别的密钥签的码 |
| 「已被发布者吊销」 | 命中吊销清单（按设备或按 id） |
| 启动没弹激活页但没声音 | 先看「设置 → 关于 → 本机授权」状态；老版本（< b4）没有授权系统 |
| 吊销后仍能用 | 设备离线且本地缓存还没更新；联网启动一次即生效 |
| 拉不到吊销清单 | 全部源（raw 或 5 个镜像）均失败/离线 → 沿用本地缓存，不影响已激活用户；检查手机网络与 raw/镜像可达性 |
| 有新版本但 App 不弹升级 / 提示已是最新 | ① 当前授权不在升级默认列表或该版本白名单（或未激活/已吊销/已过期）→ 发布者 `upgrade list` 核对后 `upgrade allow --name/--id/--device`、`upgrade publish` 并推送 `licensing/upgrades.json`；② 旧版安装包（≤ b11）只请求 raw 单源且无缓存时，国内网络被阻断会按默认拒绝静默不弹 → 先手动安装一次含 R184 多镜像修复的版本（或先手动装到最新 b11 之后的修复包），之后升级弹窗可正常拉取 |
| 想屏蔽默认列表中的某台设备某版本 | `upgrade deny --version <版本> --id/--name/--device`，推送策略即可（deny 优先于默认列表） |

## 10. 门禁与测试

- `node scripts/check_license_system.js`：真跑 keygen→issue（含 `--name` 自定义设备名）→verify→revoke（含按设备/按 `--name` 吊销）+ 跑 `selftest.mjs`（50 条）+ 静态核对门禁点/弹窗注册/原生桥/设备码稳定派生且无旧码兼容/本机设备名读取/产物/私钥不入仓 + `issue` 默认/`--qr` 真出 PNG 二维码（含 `--no-qr` 关闭断言）并校验魔数/内容预检/空白归一化 + 扫码原生桥/相机权限/ZXing 依赖/激活页按钮与清数据提示防回归 + **L11 升级授权 CLI 全流程**（默认拒绝/默认列表/按名或 ID 加白/单版本白名单/单版本与全局 deny 优先级/移出/已吊销拒绝加白）+ **L12 App 更新链路接入静态防回归**（检查/下载双判定、启动等吊销、清单前缀与地址、升级/吊销清单多源镜像拉取），共 **12 项**（L1~L12），已进 CI `checks` job。
- `node scripts/check_license_stress.js`：**19 项**（LS1~LS19）压力/边界——2000 次验签与 2000 次单字符篡改、200 并发、2000 条吊销清单×1000 次查询、1MB/10MB 垃圾、10 万字符备注、500 组 fuzz、seq 边界、1 万设备码派生、100KB 往返、原型污染、过期矩阵；LS17/LS18 静态钉住 `isRevokedBy` 单遍扫描与 `base32Encode` 不退化 O(n²)；**LS19** 大策略（5000 授权 + 5000 设备 + 100 版本覆盖）验签解析/判定性能与 `defaultAllow=true` 强制拒绝。
- `node --experimental-strip-types --no-warnings scripts/license/selftest.mjs`：**50 条**密码学断言（设备码确定性/校验位/抄写容错、R173 稳定码清数据不变/换签名换设备会变/兜底码按安装号区分、篡改/过期/换钥/跨设备拒收、吊销命中与 seq 回滚、升级策略验签/默认拒绝/默认列表/单版本覆盖/deny 优先/defaultAllow=true 拒收、多源拉取主源失败镜像回退/篡改镜像拒收/多合法源取最高 seq/全失败返回 null/中止慢源、编解码往返、仓库产物验签）。
- 为什么用 `--experimental-strip-types` 直接加载 `.ts`：签发工具与 App 共用 `codec.ts` / `verify.ts`，从根上避免"两套实现漂移"。
