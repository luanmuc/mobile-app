# 上游依赖生命周期管理（UPSTREAM LIFECYCLE）

> 本仓库依赖多个外部仓库/服务。第三方依赖**必然演化或失效**，本文件用「增/活/衰/替」四阶段管理每个依赖，避免"接了就不管"。
> 框架借鉴 `backend-api` 的接口生命周期管理，实证前提：依赖会死（接口 -403 / IP 封禁 / 上游转向）。

## 一、依赖清单

> **升级依赖必须同时改 `package-lock.json`**：CI 的 `node_modules` 缓存以 lockfile 哈希为 key，只改 `package.json` 会命中旧缓存，编出来的 APK 里仍是旧库（b136/b137 的 dex 与 b135 之前完全相同即是证据）。校验方法：改完先 `npm install --package-lock-only`，确认 lock 无额外改动，再看构建后 dex 是否变化。

| 依赖 | 关系 | 当前版本/引用 | 失效风险 |
|---|---|---|---|
| `lyswhut/lx-music-mobile`（上游原版） | fork 源头 | fork 点 `fb848072`（v1.9.1）；已合并 v1.9.2（`0669d1b6`）、v1.9.3（`94a9dd3c`）、v1.9.4（`c7ea485b`，2026-11-29）与 **v1.9.5（`ab57ea23`，2027-01-01）**；当前底座 **1.9.5**，发布序列 `1.9.5-bN`（自 b1 起，v1.9.4 止于 b71、v1.9.3 止于 b1、v1.9.2 止于 b212） | 中：上游持续开发，新差异从 v1.9.5 起累积 |
| `luanmuc/backend-api`（音源） | CI 构建时拉取 | 每次构建取最新 master | 高：依赖第三方接口（K7） |
| `luanmuc/react-native-track-player`（fork） | 播放器依赖 | commit `ac3a8e9`（2026-12-18：播放器/音频焦点审计 9 项修复——长打断无限复核、stop/切歌复位焦点、USER_PLAY 恢复 duck 音量、用户/程序音量独立桥、缓冲态续播、noisy 活跃路由判定、焦点开关运行时清理与即时接线、docs-audit 跨仓锁定 sha 与红项退出 1；版本 2.1.2-lx.6；v1.9.4-b10 起生效）；此前 `3d5bae3`（2026-11-28：同步上游 `755501df` 音频卸载参数补丁——不再只在开启时设置，关时显式 `AUDIO_OFFLOAD_MODE_DISABLED`，并去掉「必须支持变速/无缝」约束，改善手动开卸载的兼容性；v1.9.3-b1 起生效）；再前 `141dca5`（2026-11-21 代次簿记）；再前 `12049cd…`（2026-11-18：新增音高桥 `setPitch`/`getPitch`（b160）+ 音频会话桥 `getAudioSessionId`（b161，供系统均衡器挂载）；同日前值 `b9ecdab2`：音频焦点恢复改显式状态机 `AudioFocusPolicy` + 28 条断言门禁，修 6 条交叉态缺陷，b158 起生效；前值 `82e4e218` 为 2026-11-16 审计包 B3：queueId 自增 / manager 复用 / 续播条件 / 链路开关恢复 / AGP 对齐；b138 起真正进包，b136/b137 因 lockfile 未同步仍编旧代码；b70：6 项通知栏定制 + 音频焦点幂等/暂停修复 + 音频焦点三开关（主开关 / 自动续播 / 降音量）+ 通知栏状态同步判空（b68 启动崩溃修复）+ 原生空指针全链路加固 + 艺术家行音源/音质拼接 + 播放模式按钮 + PendingIntent 加固 + 模式图标重绘；b75 升到 `eceacb5` 仅追加 `quality`/`subSource` 类型字段；b78 升到 `a0b2a87` 取 2026-11-07 全覆盖审计的修复（焦点续播不覆盖用户暂停、contentIntent 补 `FLAG_IMMUTABLE`、服务加 signature 权限、归口注释补齐） | 中：上游升级需重新应用定制补丁（K5）。焦点定制现集中在 `service/focus/AudioFocusPolicy.java`（纯逻辑、零 Android 依赖），上游升级时优先复用该类 |
| Android `com.journeyapps:zxing-android-embedded` | 离线授权扫码（`UtilsModule.scanQrCode`） | `4.3.0`（`android/app/build.gradle`，纯本地 ZXing 解码，不依赖 GMS） | 低：版本稳定不再活跃；备用可换 ZXing core 自绘扫码页 |
| npm devDependency `qrcode` | 发布端签发 `issue` 默认同时生成二维码 PNG（`--qr` 指定路径、`--no-qr` 关闭） | `^1.5.4`（仅发布者本机脚本 `scripts/license/lx-license.mjs` 动态 import，不进 App 包） | 低：纯 JS 生成 PNG；已同步 `package-lock.json` |
| npm 包 `luanmuc-lx-music-version-info` | 更新检查数据源 | CI 自动发布 | 低：NPM_TOKEN 失效时发布失败 |

## 二、四阶段框架

### 增（引入新依赖）
- **闸门**：新依赖必须有明确用途、最小引入面（能复用内置库就不新增）；
- **记录**：在本文档依赖清单 + `package.json` 中记录精确引用（commit/tag）；
- **默认关**：能力类依赖先默认关闭验证，实测可用再开启（与音源新增流程同思路）。

### 活（监控与升级时机）
- **上游 lyswhut**：关注上游 release/提交；出现与定制点相关的新功能或安全修复 → 评估合并（流程见 [MERGE_GUIDE.md](MERGE_GUIDE.md)）；
- **track-player fork**：上游发版时，先 diff fork 定制补丁（通知栏按钮等），评估冲突面再决定是否跟进；
- **音源仓库**：App 每次构建自动拉取，无需手动升级；观察构建日志的音源版本行确认已更新；
- **npm 版本信息**：发布失败会在 Actions 出现 `::error::`，需更换 `NPM_TOKEN` secret。

### 衰（识别失效信号）
| 信号 | 含义 | 动作 |
|---|---|---|
| 上游长时间无维护 / 定制点被上游大改 | fork 漂移加剧 | 评估"继续分叉" vs "大合并"（决策点） |
| track-player fork 与新版 RN 不兼容 | 升级阻塞 | 评估换回上游版 + 放弃部分定制（通知栏按钮） |
| 音源接口大面积失效 | 依赖第三方 API 的系统性风险 | 按音源仓库生命周期管理处理（其 D 系列缺陷表） |
| npm 发布持续失败 | 更新通道受损 | 检查 token / 换通道（publish/version.json 兜底） |

### 替（替换路线）
- **上游**：无替换（fork 是本质）；"替"= 大合并或放弃跟踪，需用户决策；
- **track-player**：替换回官方版（接受定制项缺失）或 fork 自己维护（成本高）；
- **音源**：音源仓库已内置多子源冗余 + 降级链 + 健康自愈，单点失效不致命；
- **npm 版本信息**：App 端多源并行取最高版本（`utils/version.js`），jsdelivr/version.json 兜底。

## 三、观察与记录

- 每次合并上游 / 升级 fork，在提交说明记录：**依据**（上游 commit/版本）、**验证**（L0-L4 哪几层）、**结论**（合入/放弃/暂缓 + 原因）；
- 决策点（自建服务/大合并/放弃定制）必须由用户拍板，本文件只记录选项与成本；
- 更新本文档时同步更新 [KNOWN_ISSUES.md](./KNOWN_ISSUES.md) 对应条目状态。

## 四、合并记录

| 版本 | 上游基线 | 合入内容（上游提交） | 跳过 | 结论 |
|---|---|---|---|---|
| v1.9.5-b1（2027-01-01 发布） | v1.9.5（`ab57ea23`，v1.9.4 之上 1 个代码修复提交 + 版本号） | 上游 `src/utils/musicSdk/wy/musicSearch.js`：eapi 端点 `/api/search/song/list/page`→`/api/search/song/page`、响应条目取 `baseInfo`（不再读 `baseInfo.simpleSongData`），修复 wy 歌曲搜索为空；保留本仓 A08-012 分页 `limit` 修复；`package.json 1.9.4→1.9.5`；`check_builtin_sdk_contract` wy mock 同步新结构 | 上游 `versionCode`、`publish/*`、`CHANGELOG.md` | 按相邻 tag 增量套用，不整树 merge；CI `53123080616` success · 4m41s |
| v1.9.4-b1（2026-11-30 发布） | v1.9.4（`c7ea485b`，v1.9.3 之上 1 个修复提交） | 仅跟随版本号：`package.json 1.9.3→1.9.4`；上游 `defaultSetting.version 2.1→2.2` 是为阻断其 2.1 迁移块每次启动重跑（#1225 音频卸载被反复置关），本仓迁移链用 `compareVer(version,'X') < 0` 且启动即写回 2.4，不存在该缺陷，**未改代码** | 上游 `versionCode 80→81`（本仓无此字段）、`publish/*`、`CHANGELOG.md` | 版本只跟随，不做无效移植；CI `46339489275` success · 5m8s |
| v1.9.3-b1（2026-11-28 发布） | v1.9.3（`94a9dd3c`，v1.9.2 之上 8 个实质提交） | `LyricPlayer` 毫秒补位；`lrc-file-parser` 2.5.0（`offset`→`globalOffset`，本仓已适配）；kg 子项去重键；wy 歌单 eapi 改造 + `eapiRequest` cookie 参数；`core/music/utils` 去 `as any`（本仓早已去掉）；RNTP fork `3d5bae3`（同步上游 `755501df` 卸载参数补丁） | 上游设置迁移拆分（本仓 v2.3 已覆盖）、`versionCode`、`publish/*` | 按相邻 tag 增量套用，不整树 merge（merge-base 仍是 v1.9.1，整树会重放 v1.9.2）；CI `46126896696` success · 5m1s |
| v1.9.2-b1（2026-11-01） | v1.9.2（`0669d1b6`，fork 点之上 6 个新提交） | kg 歌单修复 `e6be258c`；默认禁用音频卸载 `025d7822` + `b3afb18c`（含 v2.3 迁移）；track-player 依赖 `43a3acd8`（fork 升级 `001e2dd`） | `3b1cb20e` / `0669d1b6`（纯版本号+发布记录，定制版有独立 bN 体系） | 用户拍板方案 A：跟随上游 + bN 底座内重置（1.9.2-b1） |
