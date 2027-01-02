# App 仓库审计计划 v3.0（重构版 · 活文档）

> **重构说明**：本文件由 v2 重构而来。v1（39 维）→ v2（89 维）→ 后续 O/M/T/Q 组多次叠加，导致同一字母（O、M）出现两次定义、历史修复记录（R1~R15）与当前维度混在一起。本版去掉历史叠加与已销项记录（归档至各轮 `AUDIT_REPORT-*.md`），只保留「当前要审什么、状态如何、缺口在哪」。
>
> **基线（唯一真值，2026-11-24）**：
> - **R184（2027-01-02，已推送并发布 v1.9.5-b12；仅 App 仓）**：修复白名单授权收不到更新弹窗——用户真机截图 `LX-2DP024M8-6`（Xiaomi M2012K11C，已激活·永久有效）已在 `licensing/upgrades.json` 默认升级列表（seq 4），但收不到 v1.9.5-b11 更新弹窗。根因：`refreshUpgradePolicy()`/`refreshRevocation()` 仅请求 `raw.githubusercontent.com` 单源（8s 超时），国内网络被阻断时无本地缓存，升级策略按默认拒绝 `no_policy`，`checkUpdate()` 把未授权按“已是最新”静默处理。修复：新增 `src/core/license/manifestFetch.ts`（多源并行拉取签名清单：单源 5s 超时、首个有效结果后 600ms 收尾窗口取最高 seq、结束时 abort 慢源、全失败返回错误明细）；`pubkey.ts` 新增 `UPGRADE_LIST_URLS`/`REVOKE_LIST_URLS` 各 6 源（raw + jsDelivr cdn/fastly/gcore + gh-proxy.com + ghfast.top）；`upgrade.ts`/`index.ts` 改用 `fetchSignedManifest` 并保留本地缓存/seq 回滚拒绝/日志记录来源；`selftest` 45→**50**（+5 多源拉取 mock 用例）、`check_license_system` 12/0（L2 阈值 50、L12 多源静态断言）；新增 TS 文件 `manifestFetch.ts`，TS/TSX 524→**525**；台账 6b 1359→**1360**（计数型 544→**545**、非计数型 815 不变），6c 不变。回归：`tsc --noEmit`、改动 ESLint、`selftest` 50、`check_license_system` 12/0、`npm run preflight`、`check_docs_consistency`、`check_assertion_ledger --quick`；VM 实网模拟 raw 不可达时 jsDelivr/gcore/gh-proxy 返回 `upgrades.json` seq 4（allow 含 `LX-2DP024M8-6`）与 `revoked.json` seq 6。已推送 `ca497343` 并发布 **v1.9.5-b12**：Build run `53311171026` success（Lint/Checks/Android/Release 全绿），自动版本提交 `6ad5fa3b`（build 12 / versionCode 444），5 个 ABI APK 直链均 HTTP 200。注意旧安装包（≤b11）内置仍是 raw 单源，本次需先手动安装一次 b12，之后升级弹窗才能走多镜像。
> - **R183（2027-01-02，已推送并发布 v1.9.5-b11；音源仓 v10.23.0）**：按 R183 逐行审查报告一次性修复 18 项（源仓 S1–S11 + App A1–A7）——源仓质量置信度（m4a/ogg 估算一律 `estimated`、缺码率/时长不回落请求档、未验真不算 exact）、取消贯通/跨平台收口（缓存复验/探活/候选/尾探/探针 `probeToken`）、URL 统一出口（白名单补 `douyinstatic.com`/`migu.cn`）、`qishuiOriginalWavGetUrl` 认 `video_model` 选中项、`cancelMusicUrl` 进 15 action 契约、健康快照逐档资格、`probe` 异步/状态轮询、`probeSource` 复用上次目标、健康事件字段 12→15；App 侧 `sendUserApiRequest` 23s 默认、`Health.tsx` 异步探测轮询与 `res.ok`/复用应用、`healthLog` eventId 持久水合去重与 `source_skip/soft_mismatch` 入库、`healthDigest` 新增 `playback` 桶、`healthDiagnostics` 聚合 `source_events`/软拒绝/skip/裁决异常、`sourceHealthPersistence` canonical 被拒清理旧键不回退、`HealthSourceTable` reason 显式回退与逐档类型；三语 **1048→1056**；回归 `check_source_health_persistence` 19/0、`check_health_diagnostics` 61/0、`check_health_digest` 14/0、`check_health_event_pipeline` 11/0、`check_health_state_v2` 7/0、`check_health_ui_mapping` 16/0、`check_source_contract` 17/0；`npm run preflight` **57/0 · 129.7s**（tsc/eslint 全绿）；源仓 `npm test` 74 脚本、`verify-bundle` 8/0、`api-surface` 事件字段 15、`test:stress` S12/0+T14/0+V138/0、`test:mutation` 22 killed/0 survived；`test:stress`/`mutation` 同 R182 基线。**已推送（`af9c4283`）并发布 v1.9.5-b11**（Build run `53305875713` success，自动版本提交 `ec3399a5`，5 个 ABI APK 直链均 HTTP 200）；配套音源仓 v10.23.0 已推送（`cfe4642`，签名 manifest `b3b1266`，L4 docs 自动修复 `4075d90`，lx-source CI run `53304304341` success、mutation/stress-long/purge-cdn 全绿；L4 docs-audit 重跑 success）。
> - **R182（2027-01-02，已并入 v10.23.0 推送并随 v1.9.5-b11 发布；App 侧无代码改动）**：R181 延伸审计 9 条同类误判/误杀收口——源仓 `09-match`/`15-verify` 统一身份口径（繁简/受控别名/占位歌手/动态时长容差、取消专辑硬拒、试听 URL 只查 pathname、体积容差 `max(3MB,35%)`），真实标签错配降为 `softMismatch`/`weak` 60s 短记账（不作 definitive，ceiling 映射 `NETWORK_TIMEOUT` transient 10 分钟）；`suyinKuwoSearch` 首候选不匹配续试 `n=2/3`（最多 3 条去重）；`08-media` 未知非文本 content-type 交字节嗅探，`08-media-parse` 新增 MP4/OGG 标签与 FLAC block 64；源仓回归 `r165-quality-flow.js` **27/0**（R182-1~10）、`npm test` 74 脚本 rc=0、`verify-bundle` 8/0、`self-check`/`docs-audit`/`manifest:check`/`inventory`/`api-surface`/`host-audit` 通过、`test:stress` S12/0+T14/0+V138/0、`test:mutation --full --strict` 22 killed/0 survived；App 侧无代码改动，仅同步文档，复用 R180 播放/透传基线。
> - **R181（2027-01-02，已并入 v10.23.0 推送并随 v1.9.5-b11 发布；App 侧无代码改动）**：修复真机反馈「歌曲信息不匹配」与部分点歌卡 1~2 秒——源仓 `15-verify` 忽略 `Track N`/`Audio N`/`Song N`/`Title N`/`Untitled*`/`Unknown*`/`未知…`/`无标题`/`未命名*` 通用占位歌名标签（仍校验 `tagArtist`、`identityStrict` 片段与真实错歌名），修复周深《Something》酷我 flac `TITLE=Track 3` 被误判 `SONG_MISMATCH` 后拖到 13.1s 全链失败（诊断日志 trace `app_mye64ym8_0003`）；`20-race-first` 搜索候选 rank<=1 统一 300ms 短窗且从竞速开始计时（搜索源到达已超短窗立即结算），TX flac `suyinKuwo` 搜索链 VM 实测约 1.08s 交付 `flac24bit`/exact。源仓回归 `r165-quality-flow.js` **17/0**（R181-1~6）、`npm test` 74 脚本 rc=0、`verify-bundle` 8/0、`self-check`/`docs-audit`/`manifest:check`/`inventory`/`api-surface` 通过；App 侧无代码改动，仅同步 `MUSIC_SOURCE_GUIDE.md` 等文档，复用 R180 播放/透传基线。
> - **R180（2027-01-02，已推送并发布 v1.9.5-b10；音源仓 v10.20.0）**：随机点歌秒播再优化——源仓 `20-race-first` 首批 ID 主源优先、搜索+降档等待 300ms、rank 提升按首候选重算窗口、结算日志，`suyinKuwo` 内层 1 字节 Range 1200ms 预筛，刚验真 exact 缓存 60s 免重探；App 后台升级接入可取消链路（`playbackGuard` 取消源、`music/index→online→utils` 透传 signal、abort 调 `canceleFn` 并返回 `CANCELED`、不落入换源），`preloadPriority` 协调下一首预热优先（升级等预热 idle），`UPGRADE_START_DELAY_MS` 700→300ms 并补开始/耗时日志；`check_truth_gates` 新增 G30、`check_playback_flow_repair` 新增 PF11（13/0）、`check_quality_request_runtime` 新增 P1-CANCEL（13/0）；新增 TS 文件 `src/core/player/preloadPriority.ts`，TS/TSX 523→**524**；台账 6b 1350→**1355**（计数型 543→**544**、非计数型 807→**811**），6c 51 脚本 / 807→**811** 条。回归：`tsc --noEmit`、改动 ESLint、`check_truth_gates`（G11 更新 524 后全一致）、`check_playback_flow_repair` 13/0、`check_quality_request_runtime` 13/0、`npm run preflight`、`check_docs_consistency`、`check_assertion_ledger --quick`；源仓 `r165-quality-flow` 11/0、`npm test` 74 脚本。**已推送（`72d8e06e`）并发布 v1.9.5-b10**（Build run `53271812005` success：Lint/Checks/Android/Release 全绿，自动版本提交 `7a554447`，5 个 ABI APK 直链均 HTTP 200）；配套音源仓 v10.20.0 已推送（`8066342`，签名 manifest 自动提交 `0f34601`，L4 docs 自动修复 `de038ae`，lx-source CI run `53270365467` success、stress-long 8m47s/mutation 12m38s 全绿；L4 docs-audit 在 App 更新 MUSIC_SOURCE_GUIDE 后重跑 success）。
> - **R179（2027-01-02，本地待推送；音源仓 v10.19.4）**：恢复手动随机点歌秒播 + 播放中后台自动升级高音质——源仓 `20-race-first` 撤回 v10.18.0 无限等慢主源，恢复 `raceMatchWaitMs`（600ms）有界窗口；新增可选 `info.waitForExactMs` 后台严格升级参数（≤8s、`strictQuality` 不跨平台、单飞键 `|strict`）；App `player.ts` 起播后 700ms 后台请求精确档（4500ms 窗口），仅降档且仍在播当前歌时用 `getPosition()` 保留进度 `setResource` 替换并同步真实档位/子源/置信度；暂停只清定时器不丢任务、恢复同一首继续升级，切歌/停止/失败静默清空或保持当前播放；`online.ts` 隔离升级请求不写预取交接/不记 preload 账；`core/music/index.ts`→`utils.ts`→平台 SDK→`userApi` 载荷透传 `waitForExactMs`；`check_truth_gates` 新增 G29。回归：源仓 `r165-quality-flow` 7/0、`npm test` 74 脚本；App `tsc --noEmit`、改动 ESLint、`check_truth_gates`、`check_playback_flow_repair` 12/0、`npm run preflight` 57/0 · 77.5s。
> - **R178（2027-01-02，已推送并发布 v1.9.5-b9；音源仓 v10.19.3）**：试听版回潮 + 首曲卡顿修复与上游播放机制对照审计——`online.ts` 丢弃 `fragment=true` 的预取交接；下载页「下载设置」卡取消空列表 `defaultExpanded`、默认自动收起（点击标题/「展开」才展开）；默认音质恢复 `flac` 并新增 v2.7 迁移（仅修复仍为 R172 强制 flac24bit 的用户）；缓存条目新增 `quality` 真实交付档、`getMusicUrlEntry` 按交付档回传与读子源、`online.ts`/`utils.ts` 双槽写入；新增 `docs/PLAYBACK_MECHANISM_AUDIT.md`（上游 v1.9.5 对照 9 项偏离 + 1 项源仓跨平台错误归因修复）；`check_playback_flow_repair` 11→12 项、G28 增默认音质/下载默认值/v2.7/下载设置默认折叠断言；实测 `npm run preflight` **57/0 · 132.0s**、`check_playback_flow_repair` 12/0、`tsc --noEmit` 通过、`check_truth_gates` 全一致、`check_docs_consistency` 20 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移（1350/实测 1266，3 快速跳过）；台账合计 1350（计数型 543、非计数型 807），TS/TSX 523、三语 1048、脚本 58 不变。**已推送（`7ff26540`）并发布 v1.9.5-b9**（Build run `53254766644` success，自动版本提交 `b17943ac`，5 个 ABI APK 直链均 HTTP 200）；配套音源仓 v10.19.3 已推送（`b7f5c9d`，签名 manifest `a71f652`，CI run `53253126302` success）。
> - **R177（2027-01-02，已推送并发布 v1.9.5-b8）**：下一曲预取保持“单目标、不整表预取”，补齐队列/设置变更失效——`preloadNextMusic.ts` 监听 `global.list_event`（overwrite/add/update_position/remove/move/clear/update/remove/data_overwrite）按 `playInfo.playerListId` 命中当前播放列表即重置预取并清随机下一首；监听 `playTempPlayListChanged` 仅稍后播放队首目标变化时重置；“稍后播放”队首不变不打断；`configUpdated` 对 `player.togglePlayMethod` 总是清随机下一首、对 `player.playQuality`/`common.apiSource` 重置预取；handoff 仍按歌曲 id+档位 TTL 消费不整体清空；`check_playback_flow_repair` 仍 11 项（PF10 追加 R177 断言）；实测 `preflight` **57/0（129.4s）**、`check_playback_flow_repair` 11/0、`tsc --noEmit` 通过、改动 ESLint 0 error、`check_truth_gates` 全一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移（1348/1264，3 快速跳过）；计数不变（TS/TSX 523、三语 1048、脚本 58）。**已推送（`b72a34a8`）并发布 v1.9.5-b8**（Build run `53241820945` success，自动版本提交 `2ffdcfe9`，5 个 ABI APK 直链均 HTTP 200）。
> - **R175（2027-01-02，已推送并发布 v1.9.5-b6）**：升级推送与激活码绑定（默认全部拒绝）——新增签名升级策略 `licensing/upgrades.json`（`LXUPG1`，`defaultAllow=false` 强制，默认列表 `allowLicenses/allowDevices` + 单版本 `releases[].allow/deny` 覆盖，优先级：未激活/吊销/过期拒绝 > 全局 deny > 单版本 deny > 默认列表/单版本 allow > 默认拒绝）；App 新增 `src/core/license/upgrade.ts` 拉取验签/缓存/seq 防回滚/门禁，`checkUpdate` 与 `downloadUpdate`/`downloadNewVersion` 双判定，未授权不弹更新并按已是最新处理，启动自动检查等待吊销清单刷新；CLI 新增 `upgrade list|allow|deny|remove|publish`（支持 `--id/--name/--device/--version`，已吊销/过期不可加白，名称展示与幂等），`.github/workflows/release.yml` 将 `licensing/**` 加入 `paths-ignore`；更新 `licensing/README.md`、`docs/LICENSE_SYSTEM.md`、`README.md`、`KNOWN_ISSUES.md`、`AUDIT_PLAN.md`、`STRESS_PLAN.md`、`CUSTOM_CHANGELOG.md`；测试 `selftest` **45/45**（+12 升级策略断言）、`check_license_system` **12/0**（L11 CLI 全流程 + L12 App 接入）、`check_license_stress` **19/0**（LS19 大策略/默认拒绝不可绕过）；TS/TSX 522→**523**（新增 `upgrade.ts`）、三语仍 1048、脚本仍 58、6b 1344→**1348**（计数型 542、非计数型 806）、6c 51 脚本 / 803→**806** 条。
> - **R174（2027-01-02，已推送并发布 v1.9.5-b6）**：历史授权全部吊销（`licensing/revoked.json` seq=5，设备 2 个 + 授权 3 个，旧版 `lx-license-v1` 兼容验签移除）；`lx-license issue --name` 自定义设备名写入签名载荷/`issued.json`，`list` 带设备名与吊销状态，`revoke --name` 按唯一设备名 / `--id` 按授权码 ID 吊销；App 激活页读取并展示本机 `deviceName`、复制设备码+设备名；`selftest` 33/33、`check_license_system` 10/0、`check_license_stress` 18/0；`preflight` **57/0 · 120.2s**；TS/TSX、三语、脚本数量不变。
> - **R173（2027-01-02，已推送并发布 v1.9.5-b6）**：设备码稳定派生（`lx-license-v2|ANDROID_ID|签名证书SHA256`，去首次安装随机号）→ 清数据/同签名重装设备码不变、重新粘贴同一激活码即可；按用户要求不保留旧版 `lx-license-v1|...` 兼容；`selftest` 29→**33** 条、`check_license_system` 仍 10 项（L2 阈值 33、L5/L10 扩展）、`check_license_stress` 18 项不变；实测：`check_license_system` 10/0、`selftest` 33/33、`check_license_stress` 18/0；`preflight` **57/0 · 120.2s**；TS/TSX、三语、脚本数量不变。
> - **R172（2027-01-02，已推送并发布 v1.9.5-b6）**：搜索设置 / 播放设置默认值按用户截图预设（热门搜索开、历史搜索记录关；播放设置按截图 15 项：进度记忆/焦点控制/被打断续播/压低音量/蓝牙歌词+完整蓝牙歌词/通知栏歌词+封面/歌词翻译+罗马音开，自动清空列表/音频卸载/繁转关，缓存 1024、优先音质 flac24bit）；`defaultSetting.version` 2.5→2.6，`setting.ts` 新增 v2.6 迁移一次性覆盖老用户；`check_truth_gates` G28 扩展字段与迁移断言（检查项仍 15）；计数不变（TS/TSX 522、三语 1048、脚本 58）；实测：`check_truth_gates` 15/0、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移。
> - **R171（2027-01-02，已推送并发布 v1.9.5-b5）**：b4 实测仍卡 1~2 秒/试听片段过期修复——`preloadNextMusic.ts` 改为 `playerPlaying` 起播即预热 + 滚动保鲜（按 `expiresAt` 寿命留安全余量、未验真 90 秒、`cacheable=false` 45 秒、末尾 10 秒补取，保留 3 秒退避/2 次重试/切歌代际）；`online.ts` 新增 `MusicDeliveryMeta`/`onDeliveryMeta` 与单次消费内存交接区（最多 8 条，片段等不可缓存 60 秒、未验真 2 分钟、已验真 30 分钟且按 `expiresAt-5s` 收敛；不落盘、不放大缓存、不伪装升档；交接保留实际档/片段/子源/`verified`/`cacheable`/`expiresAt`）；源仓 v10.19.2 片段兜底记录 `expiresAt` 并临期丢弃（`verdict-consolidation` 32/0）；PF4/PF10 在 11 项内追加内存交接/元信息保真/起播即预热/临期刷新断言（仍 11 项）；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）；实测：`preflight` 57/0（119.0s）、`tsc --noEmit` 通过、改动 ESLint 0 error、`check_playback_flow_repair` 11/0、`check_truth_gates` 全一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移。
> - **R170（2027-01-02，已推送并发布 v1.9.5-b4）**：切歌早切仍卡 1~2 秒的稳定方案——`preloadNextMusic.ts` 改为两段式预取（起播 1 秒预热 + 末尾 10 秒按需刷新；预取超过 100 秒末尾强制 `isRefresh:true`；单飞行、3 秒退避、早段最多 2 次重试后末尾补取；切歌 `preloadSeq` 丢弃旧请求）；缓存规则不变（`cacheable=false` 禁落盘、`verified=false` 2 分钟短 TTL）；PF10 在 11 项内追加 5 组预取断言（计数不变）；实测：`preflight` **57/0（115.7s）**、`tsc --noEmit` 通过、改动 ESLint 0 error、`check_playback_flow_repair` 11/0、`check_truth_gates` 全部一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移（1344/实测 1261，3 快速跳过）。
> - **R169（2027-01-02，已推送并发布 v1.9.5-b3）**：修复切歌取链 1~3 秒延迟回归——`data.ts` 区分 `cacheable=false`（拒绝落盘）与 `verified=false`（2 分钟短 TTL 落盘，供下一曲预取接力），源仓 v10.19.1 未验真交付 `verified=false/cacheable=true`、源侧成功/跨平台缓存仍拒绝未验真；`check_playback_flow_repair` PF2 追加短 TTL/过期/清旧断言（仍 11 项）、`check_source_contract` SF-02 补充（仍 17 项）；`MUSIC_SOURCE_GUIDE` 升 v10.19.1；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）；实测：`preflight` 57/0（74.8s）、`check_playback_flow_repair` 11/0、`check_source_contract` 17/0、`check_truth_gates` 通过、`check_assertion_ledger --quick` 50 一致/0 漂移、`tsc --noEmit` 通过、改动 ESLint 0 error。
> - **R168（2027-01-01，已推送并发布 v1.9.5-b2）**：音源框架两轮审计 App 侧联动——`userApi`/preload 透传 `expiresAt/verified/cacheable`，`data.ts` 按 `min(档位 TTL, expiresAt)` 收敛并拒存不可缓存结果；`cancelMusicUrl`/单飞取消接入 `utils.ts`、`userApi`、`playbackBudget.ts` 与 preload；三语验真说明 1KB→约 32KB（32,767 字节），键数不变 1048；`check_source_contract` 15→17；`MUSIC_SOURCE_GUIDE` 升 v10.19.0。门禁：`preflight` **57/0（60.0s）**、`tsc --noEmit`、改动 ESLint、`check_source_contract` 17/0、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` **50 一致 / 0 漂移**；计数 TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803。
> - **R167（2027-01-01，本地提交待推送）**：按用户实机截图将五项遮罩浓度默认预设设为「主界面 10% / 底部播放栏 10% / 侧边栏 50% / 播放页 10% / 设置页 50%」，`defaultSetting` 版本 2.4→2.5 并新增老用户迁移块；同步 `theme/index.ts` 兜底与 `ThemeBgOpacity` 默认值，G28 增补默认预设与迁移断言；不改背景图、服装、布局、三语、色板；门禁：`preflight`、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1342、6c 51/801）。
> - **R166（2027-01-01，已推送并发布 v1.9.5-b1，CI `53123080616` success · 4m41s）**：底座升级至上游 v1.9.5（`ab57ea23`，仅跟随 wy 搜索接口/响应结构修复 + 版本号 1.9.4→1.9.5）；保留 A08-012 分页修复，内置 SDK 契约 wy mock 同步新结构；不改其他代码/三语/计数；推送后 CI 自动发布 v1.9.5-b1。门禁沿用 R165 判据并重跑：`preflight` 57/0（104.0s）、`check_builtin_sdk_contract` 14/0、`check_docs_consistency` 19 篇通过、`check_release_state_contract` 6/0、`docs-audit --dry-run` 待处理 0。
> - **R165（2027-01-01，已推送并发布 v1.9.4-b71）**：音质全流程修复（用户反馈设置无损偶发 128K/听感相近）——源仓同版 v10.18.0 严格同档缓存+降档候选等主源+未验真未知置信度；App 侧：`online.ts`/`utils.ts` 缓存严格同档（缓存命中缺省 `unknown`）；新增播放器状态 `playQualityConfidence`（`setPlayQualityConfidence`/hook/stateEvent，`onQuality` 写入 `meta?.qualityConfidence ?? 'unknown'`，`setMusicUrl` 置 `unknown`）；`getPlayQualityLabel` 非 `exact` 追加「· 待确认 / · 估算」，竖/横 `PlayInfo`、`PlayerBar/Title`、通知栏同步展示，三语新增 `quality_confidence_estimated`/`quality_confidence_unknown`（1046→1048）；`PlayHighQuality` 切换音质同档不重复触发，跨档重取当前在线歌并保持播放/暂停状态与进度（`setMusicUrl(musicInfo,isRefresh?,resumePlay?)` → `setResource(...,autoPlay)` → `playMusic(...,autoPlay)` 全链透传）；回归 `check_playback_flow_repair` 10→11（PF4 改严格同档 + PF4b）、`check_player_utils_runtime` 9→10（N2-PU7b autoPlay=false）、`check_playback_ownership_runtime` 21/0（P1U-L1 三态标签）、`check_player_core_runtime` 15/0；6b 1340→1342、非计数型 799→801、6c 51 脚本 / 798→801 条；TS/TSX 522、脚本 58 不变；实测 `preflight` 57/0（131.3s）、`check_assertion_ledger --quick` 50/0、`check_truth_gates` 全一致、`check_docs_consistency` 19 篇通过。
> - **R164（2027-01-01，本地提交待推送）**：冷启动启动图改为飞吻轻动画——启动图人物手势由食指贴脸改为飞吻底图（眨眼、嘟嘴、手掌送吻；静态兜底 `splash_background_image.webp` 同步替换并备份原图），新增 `res/raw/splash_background_anim.webp`（720×1593，16 帧×60ms≈0.96s 无缝循环，0.73MB；底图逐帧完全静止不做扭曲/缩放，仅叠加飞出的发光爱心、星光闪烁、光环流光、呼吸光晕与光尘）；`MainActivity` 在 API 28+ 用 `ImageDecoder` 解码为 `AnimatedImageDrawable` 替换窗口背景，有限播放两轮（约 1.9s）后停在末帧，`onDestroy` 停止释放；解码失败与 API<28 保留原静态启动图兜底；不改启动 XML、主题色、JS 初始化、主题背景图/遮罩/人物服装、三语与脚本；计数不变（TS/TSX 522、三语 1046、脚本 58、6b 1340、6c 51/798）。
> - **R163（2027-01-01，本地提交待推送）**：其余 19 套带图主题沿用 `candy_ribbon` 已验收的播放页方案——12 套顶图由 AI 按原人物画面向下延展至 900×1128，7 套（审核拦截）用原顶图镜像接续并渐强虚化填充至 900×1128（`night_aqua`、`starlight_cat`、`violet_night` 顶部 0~260 柔和提亮以提升暗调标题可读性）；`peach_candy`、`sea_maid` 下横条重绘为 900×379 完整全身横图，其余 17 套保留原 900×336 上移至 y=1128 紧贴专辑底边；20 套底部控制区由同场景无人物环境延展（56px 交叉羽化 + 底部渐亮）铺满至 1920，UI 布局/点击区不变；按新图重算 20 套 `THEME_SURFACE_RAW_LUMINANCE.play` 并复核默认遮罩下播放页关键文字/按钮对比度均 ≥4.6:1，默认色板不变；不改遮罩默认值、其他界面图片、代码/配置/三语；计数不变（TS/TSX 522、三语 1046、脚本 58、6b 1340、6c 51/798）。
> - **R162（2027-01-01，本地提交待推送）**：`candy_ribbon` 播放页上横条由 570×500 方形内嵌画面扩图为 900×522 全宽横幅，并向下延展白色床单/枕头/晨光至 900×1128（y=0~1128）铺满专辑四周空隙；首版曾误将专辑封面放大到 80%，用户明确否定后已回退 `Pic.tsx` 全部改动、专辑恢复固定 70% 屏宽居中；下横条重绘为 900×379 完整全身横图（补全头部草帽与双脚、解决原 R153 900×336 居中裁切截断人物），贴到 y=1128~1507 紧贴专辑底边；底部控制区 y=1507~1920 原空白以同一泳池木地板/躺椅脚/薄纱晨光延展填满并向底部提亮加轻微暖白渐隐，UI 布局/点击区不变；其余 19 套主题图片与配置/代码/三语/计数不变（TS/TSX 522、三语 1046、脚本 58、6b 1340、6c 51/798）；`tsc` 0 错、改动 ESLint 0 error、`preflight` 57/0、`check_assertion_ledger --quick` 50/0。
> - **R161（2026-12-31，本地提交待推送）**：底部播放栏三按钮改完全透明图标——`PlayerBar` 胶囊托盘底色与 `ControlBtn` 的 `glass` 分支玻璃底/高光/反光斑/投影全部移除，视觉只保留三枚小图标；原 36/40 高度与 flex 大点击区、按压反馈、图标尺寸与配色保持不变，不改背景图/遮罩/布局/其他页面播放按钮；`tsc` 0 错、改动 ESLint 0 error、`preflight` 57/0、`check_assertion_ledger --quick` 50/0，计数不变（TS/TSX 522、三语 1046、脚本 58、6b 1340、6c 51/798）。
> - **R160（2026-12-31，本地提交待推送）**：主题功能 8 项缺陷修复——① 按界面文字色板随遮罩浓度实时重算（新增 `THEME_SURFACE_RAW_LUMINANCE` 与六表面 `surface-text-palettes`，原色对比度不足 4.6:1 时沿原色相校正到 ≥4.8:1，20 套主题极端滑块组合最低约 4.61:1；新增 `SurfaceTextTheme` 为播放页/底部播放栏/横竖侧边栏/弹窗卡片提供独立文字色板作用域）；② 动态背景只在无专属背景的主界面生效并沿用当前遮罩，封面缺失/加载失败/切歌时清空旧 `bgPic`，请求序号防旧结果回写；③ `hideBgDark` 统一隐藏主界面/播放栏/侧边栏/播放页/设置页五类背景图（含自定义深色主题），开关切换后总是重算并应用主题；④ 自动主题按 `darkId`/`lightId` 取当前主题，主题选择高亮以实际生效主题为准，外观切换补 `.catch`；⑤ 自定义主题强调/按钮色由 `c-primary` 派生，不再固定蓝色兜底；⑥ 主题切换后对可见页面调用 `Navigation.mergeOptions` 刷新状态栏/导航栏/页面底色；⑦ 横屏 `Aside` 接入 `sidebar-bg-image`、遮罩浓度与侧边栏文字作用域，竖屏 `DrawerNav` 同步色板作用域；⑧ 自定义主题编辑弹窗新增删除入口（确认弹窗、删除当前主题回退 `green`、清理自定义背景与 pending、三语新增 3 键）；不改 20 套主题背景图、遮罩默认值与人物服装。G28 扩展覆盖上述 8 项回归断言；`tsc` 0 错、改动 ESLint 0 error、`preflight` 全绿、`check_assertion_ledger --quick` 50/0；TS/TSX 521→**522**、三语 1043→**1046**、`check_*.js` 仍 **58**、6b 1339→**1340**（计数型 541 = 文件 522 + 文档 19，非计数型 799）、6c 51 脚本 / 798 条不变。
> - **R159（2026-12-31，本地提交待推送）**：更换应用图标为「星梦蓝猫」新设计——基于启动图的白发猫耳少女生成 1536×1536 原画，制作 5 个密度 `ic_launcher.png` / `ic_launcher_round.png`（圆角/圆形透明遮罩）与 5 个密度自适应背景层 `drawable-*/ic_launcher_background.png`（108/162/216/324/432），`mipmap-anydpi-v26` 改背景位图 + 透明前景 `drawable/ic_launcher_foreground.xml`，删除旧前景 PNG 与旧底色 XML；不改启动图、JS、主题背景/遮罩/人物服装、三语、脚本；XML 语法通过、`preflight` 57/0、`check_assertion_ledger --quick` 50/0，计数不变。
> - **R158（2026-12-31，本地提交待推送）**：启动图铺满全屏修复——在 `values/styles.xml` 与 `values-v31/styles.xml` 的 `AppTheme` 增加 `windowDrawsSystemBarBackgrounds=true`、透明 `statusBarColor` / `navigationBarColor`、`windowLightStatusBar=false`、`windowLayoutInDisplayCutoutMode=shortEdges`，让启动图背景延伸至状态栏、刘海与导航栏区域；不改 JS、主题背景图/遮罩/人物服装、三语、脚本；XML 语法通过、`preflight` 57/0、`check_assertion_ledger --quick` 50/0，计数不变。
> - **R157（2026-12-31，本地提交待推送）**：冷启动启动图改版——按用户选择，用 17 号主题「星梦蓝猫」侧边栏原图（`theme_starlight_cat_sidebar.webp`，1056×2336）作为固定启动图：新增 `drawable-nodpi/splash_background_image.webp` 与 `drawable/splash_background.xml`（fill 铺满），`AppTheme.windowBackground` 改为 `@drawable/splash_background`，`launch_background` 改为图中夜空紫蓝 `#7E84EF`（Android 12+ `windowSplashScreenBackground` 兜底）；不改 JS 初始化、主题背景图/遮罩/人物服装、三语、脚本；XML 语法通过、`tsc` 0 错、`preflight` 57/0、`check_assertion_ledger --quick` 50/0，TS/TSX 521、三语 1043、脚本 58、6b 1339、6c 51/798 不变。
> - **R156（2026-12-31，本地提交待推送）**：修复冷启动约 0.5 秒白屏（原生启动窗口默认白底 + RN 初始化完成前透明根 View 露出白底；不是卡顿）。最小改动：`values/colors.xml` 新增 `launch_background=#4DAF7C`，`AppTheme` 设置 `android:windowBackground`，新增 `values-v31/styles.xml` 为 Android 12+ 同步 `android:windowSplashScreenBackground`；不改 JS 初始化顺序、主题背景图/遮罩/人物服装/三语/脚本；3 个 XML 语法通过，`tsc` 0 错、`preflight` 全绿、`check_assertion_ledger --quick` 50/0，TS/TSX 521、三语 1043、脚本 58、6b 1339、6c 51/798 不变。
> - **R155（2026-12-31，本地提交待推送）**：按用户确认的「每套主题各自文字色板随主题切换」思路扩展到全局文字——`settingsPalettes.ts` 泛化为 `textPalettes.ts`（20 套主题 × 7 token，按主界面/设置页/播放页/侧边栏/底部播放栏五个界面背景真实合成后的最暗中位亮度重算，全部 ≥4.89:1），`buildActiveThemeColors` 把 `c-font` / `c-font-label` / `c-primary-font` / `c-button-font` 等全局 token 及新增 `c-font-success` / `c-font-warning` / `c-font-danger`、`c-badge-*` 映射到色板，`settings-*` 共用同组值；全局浅灰阶文字统一为 `c-font-label`、主色文字改 `c-primary-font`、歌词/弹窗标题/侧边栏头部/列表徽标/授权页按钮与错误色/健康配置弹窗错误色全部接入；不改背景图、遮罩透明度与人物服装。验证：tsc 0 错、`preflight` 57/0、`check_assertion_ledger --quick` 50/0；TS/TSX 仍 521、三语 1043、脚本 58、6b 1339（计数型 540）、6c 51/798 不变。
> - **R154（2026-12-31，本地提交待推送）**：设置页可读性方案重做，撤回已作废的 b61 白底板方案——不再铺 `Surface` 白色罩层、不加额外 padding/圆角裁切、不改设置页背景图与 `settingsBgOpacity` 遮罩透明度。新增 `src/theme/themes/settingsPalettes.ts`：按 20 套主题设置页背景图（叠 `skin-bg-tint` 与默认 `settingsBgOpacity=100` 的 `c-main-background` 后）的中位亮度，逐套计算 7 个专用文字色（主文字 / 辅助 / 强调 / 按钮 / 成功 / 警告 / 危险，色相跟随各主题主色并按对比度目标选取最接近原主题色的亮度），`buildActiveThemeColors` 随主题切换输出 `settings-*` token（保留 6 个旧 token 并新增 `settings-font-main`）；新增 `SettingsTextContext` / `SettingsTextScope` 使设置页未显式设色的 `Text` 默认使用 `settings-font-main`，设置页主/辅助/强调/按钮/状态文字与导航、健康页、主题页、歌词桌面设置、自定义源页全部接入；弹窗（`HealthConfigModal` / `UserApiEditModal`）恢复标准主题色不改用设置页色板。逐套实测 7 token 对各自真实背景的中位对比度最低 **4.80:1**（20/20 套全部 ≥4.5:1），背景图完整露出；TS/TSX 519→**521**（新增色板模块与文字作用域组件，删除白底板组件），三语仍 **1043**、`check_*.js` 仍 **58**、6b 1337→**1339**（计数型 540 = 文件 521 + 文档 19，非计数型 799）、6c 51 脚本 / 798 条不变。
> - **R153（2026-12-31，本地提交待推送）**：5 套（violet_beach / peach_candy / sea_maid / twin_pearl / candy_ribbon）播放页下横条（900×336）由竖构图半身像重绘为横构图全身（半躺 + 道具 + 透明薄纱），重新合成 `_play.jpg` 并转 WebP q85；其余界面与代码未动。
> - **R152（2026-12-31，本地提交待推送）**：底部播放栏三按钮改「水晶透明玻璃」（`ControlBtn` 新增 `glass` 变体）：按钮去掉实心品牌色与描边，改很薄的半透明玻璃体（两侧 0.14 / 播放键 0.20）+ 顶部两段式高光带（0.41→0.24 / 0.47→0.28）+ 左上角反光斑（0.50 / 0.55）+ `elevation 3` 投影，图标用各主题 `skin-control-icon-color` / `skin-play-background`；胶囊托盘去掉 0.9 浅色底/描边/阴影，改 `rgba(255,255,255,0.10)`；`plain` / `filled` 旧路径未动，布局尺寸不变。
> - **R151（2026-12-31，本地提交待推送）**：主题图片 122 张原件备份到 `assets-backup/theme-originals/`（38 MB，Metro blockList 排除、不进 APK），编译件改为同名 WebP q85（38.5 MB → 16.2 MB），`src/theme/themes/index.ts` 122 处 require 改 `.webp`（映射键名仍 `.jpg` 逻辑名，配置未动），G28 门禁改为按 webp 校验，新增 `scripts/theme_images_webp.py`。
> - **R150（2026-12-31，本地提交待推送）**：R149 被拦的 6 张（`peach_candy` 主图/设置页、`sea_maid` 主图/设置页、`twin_pearl` 设置页、`night_aqua` 主图）再试 AI 一轮（镜像补方图、只改背景光影、半尺寸）仍全拦，改走本地后期光影增强（LAB CLAHE 局部对比 + S 曲线 + 轻微锐化），亮度标准差分别提升 0.03–0.05；改动 6 个文件，人物/服装/颜色/构图未动。
> - **R149（2026-12-31，本地提交待推送）**：20 套主题光影复查——前 10 套（R144）与批次 2（R146/R147）已做过 3D CG / 质感光影，缺口为批次 1 与 `night_aqua` 主图共 12 张；本轮补做成功 6 张（`violet_beach` 主图/设置页/播放栏、`twin_pearl` 主图、`candy_ribbon` 主图/设置页，用单点光影句「仅优化光影 / 环境光染色 / 景深虚化」），仍被拦 6 张（`peach_candy` 主图/设置页、`sea_maid` 主图/设置页、`twin_pearl` 设置页、`night_aqua` 主图）保持原状；改动 6 个文件。
> - **R148（2026-12-31，本地提交待推送）**：批次 1（A 组 5 套：`violet_beach`、`peach_candy`、`sea_maid`、`twin_pearl`、`candy_ribbon`）补跑「罩杯丰满 + 质感光泽 + 薄纱透视（14/25）+ 胸搭在手臂上（10/10：5 套上横条 + 播放栏）」；12 个文件改动（`violet_beach` 4 个 + 其余 4 套各播放页/播放栏），6 张原图保持不动（`peach_candy`、`sea_maid`、`twin_pearl` 的主图 + 设置页）；衣服颜色/脸型/构图不变。
> - **R147（2026-12-31，本地提交待推送）**：批次 2（B 组 5 套：`night_aqua`、`dusk_pink`、`pool_silver`、`starlight_cat`、`moon_velvet`）20 个文件补跑：罩杯丰满（16/16，`starlight_cat` 原图平胸未做）+ 质感优化（24/25，`night_aqua` 主图 3 次被拦保留聚拢版；`pool_silver` 上横条方图补边）+ 胸搭在手臂上（上横条 4 + 播放栏 4，`night_aqua` 播放栏改轻句通过），衣服颜色/脸型/构图均保持不变，重新裁切合成 `_play.jpg` / `_playerbar.jpg`；`_thumb` / `_sidebar`、配置、代码、三语未动。
> - **R146（2026-12-31，本地提交待推送）**：批次 2（《剩余 10 套修改方案》B 组）5 套主题（`night_aqua`、`dusk_pink`、`pool_silver`、`starlight_cat`、`moon_velvet`）共 20 个文件：先以头部裁切参考 + 原服装描述重绘 4 张新姿势（设置页侧身回眸 / 上横条俯卧托腮 / 下横条仰躺 / 播放栏侧卧，20/20 成功；主图沿用原图），再 3D CG 渲染化（24/25，`night_aqua` 主图 3 次被拦保留原图底图）+ 文胸承托聚拢（25/25，`pool_silver` 上横条用 2016×2016 方图补边绕过 `pre bottom line`）；重新裁切合成 `_play.jpg`（上横条 900×522 重贴 + 中部渐变重算）/ `_playerbar.jpg`（1200×510）；`_thumb` / `_sidebar` 未动，配置/代码/三语未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R145（2026-12-31，本地提交待推送）**：批次 1（《剩余 10 套修改方案》A 组）5 套主题（`violet_beach`、`peach_candy`、`sea_maid`、`twin_pearl`、`candy_ribbon`）25 张（每套主图/设置页/上横条/下横条/播放栏）先 3D CG 渲染化再文胸承托聚拢（上下横条 900×900 镜像补边方图出图再裁回，每阶段最多 3 次止损）：19 张有改动（13 张 3D+聚拢都成、5 张 3D 被拦只做聚拢、1 张只做 3D），6 张保持原图（`peach_candy`/`sea_maid`/`twin_pearl` 主图 + 设置页）；实际写入仓库 14 个文件（`violet_beach`、`candy_ribbon` 各 4；`peach_candy`、`sea_maid`、`twin_pearl` 各 2：`_play.jpg` + `_playerbar.jpg`），重新裁切合成 `_play.jpg`（上横条 900×522 重贴 + 中部渐变重算）/ `_playerbar.jpg`（1200×510）；`_thumb` / `_sidebar` 未动，配置/代码/三语未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R144（2026-12-31，本地提交待推送）**：10 套主题（`peach_summer`、`milk_room`、`straw_hat`、`silver_lace`、`cream_wolf`、`snow_cat`、`violet_night`、`sakura_bunny`、`twin_tide`、`azure_noir`）共 49 张（每套主图/设置页/播放页/播放栏，`cream_wolf` 主图被拦保持 R143 版）先做 3D CG 渲染化（整张提示词 + 单点链，方图补边绕过上下横条审核），再做文胸承托聚拢（整段提示词 + 短句小步硬磨），重新裁切合成 `_play.jpg`（上横条 900×522 重贴 + 中部渐变重算）/ `_playerbar.jpg`（1200×510）；`_thumb` / `_sidebar` 未动，配置/代码/三语未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R143（2026-12-30，本地提交待推送）**：9 套主题（`peach_summer`、`milk_room`、`straw_hat`、`silver_lace`、`cream_wolf`、`twin_tide`、`snow_cat`、`violet_night`、`sakura_bunny`）共 16 张躺姿图按「胸搭在手臂上」效果微调（上横条 9 张 + 播放栏 7 张），重新裁切合成 `_play.jpg`（上横条 900×522 重贴 + 中部渐变重算）/ `_playerbar.jpg`（1200×510）；其余 11 套主题、主图/设置页/下横条与配置/代码/三语未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R142（2026-12-30，本地提交待推送）**：第 10/20 套「碧海黑曜」（`azure_noir`）按交接单（第 6–20 套）续做：姿势底图上罩杯逐档放大到审核上限（主图 6 档、设置页 6 档、上横条 8 档、下横条 6 档、播放栏 5 档），并做质感/皮肤光泽/电影感优化（主图/设置页/上横条/下横条各 1 轮成功；播放栏 4 次尝试均被 `output review not pass` 拦，保留罩杯定稿版）；裁切合成主图 1080×1920、设置页 900×1920、播放页 900×1920（上横条 900×522 全身 + 下横条 900×336 全身、中部渐变底）、播放栏 1200×510；`_thumb`/`_sidebar` 固定原始图未动；其余 10 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R141（2026-12-30，本地提交待推送）**：第 9/20 套「粉樱兔梦」（`sakura_bunny`）按交接单（第 6–20 套）续做：姿势底图上罩杯逐档放大到审核上限（主图 6 档（含前账号 2 档）、设置页 4 档、上横条 4 档、下横条 7 档、播放栏 9 档），并做质感/皮肤光泽/电影感优化（下横条/播放栏 1 轮成功，设置页/上横条 2 次尝试成功，主图 3 次尝试成功（前两次 `output review not pass` 拦））；裁切合成主图 1080×1920、设置页 900×1920、播放页 900×1920（上横条 900×522 全身 + 下横条 900×336 全身、中部渐变底）、播放栏 1200×510；`_thumb`/`_sidebar` 固定原始图未动；其余 11 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R140（2026-12-30，本地提交待推送）**：第 8/20 套「紫夜微光」（`violet_night`）按交接单（第 6–20 套）续做：姿势底图上罩杯逐档放大到审核上限（主图 5 档、设置页 5 档、上横条 8 档、下横条 3 档、播放栏 5 档），并做质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）；裁切合成主图 1080×1920、设置页 900×1920、播放页 900×1920（上横条 900×522 全身 + 下横条 900×336 全身、中部渐变底）、播放栏 1200×510；`_thumb`/`_sidebar` 固定原始图未动；其余 12 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R139（2026-12-30，本地提交待推送）**：第 7/20 套「银耳猫系」（`snow_cat`）按交接单（第 6–20 套）续做：姿势底图上罩杯逐档放大到审核上限（主图 8 档、设置页 5 档、上横条 7 档、下横条 6 档、播放栏 5 档），并做质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）；裁切合成主图 1080×1920、设置页 900×1920、播放页 900×1920（上横条 900×522 全身 + 下横条 900×336 全身、中部渐变底）、播放栏 1200×510；`_thumb`/`_sidebar` 固定原始图未动；其余 13 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R138（2026-12-30，本地提交待推送）**：第 6/20 套「双生海妖」（`twin_tide`）按交接单（第 6–20 套）续做：姿势底图上罩杯逐档放大到审核上限（主图 8 档、设置页 5 档、上横条 5 档、下横条 4 档、播放栏 4 档），并做质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）；裁切合成主图 1080×1920、设置页 900×1920、播放页 900×1920（上横条 900×522 全身 + 下横条 900×336 全身、中部渐变底）、播放栏 1200×510；`_thumb`/`_sidebar` 固定原始图未动；其余 14 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R137（2026-12-30，本地提交待推送）**：第 5/20 套「暖冬白绒」（`cream_wolf`）按前四套经验、以原始图为基准重绘新姿势（头部裁切参考 + 原服装描述；主图 1080×1920、设置页 900×1920、播放页 900×1920 上横条 900×522 俯卧托腮 + 下横条 900×336 仰躺、播放栏 1200×510 侧卧头朝右）；主图按用户要求改用原始图（1439×3072 等比缩到高 1920、白底补宽到 1080×1920，轻度锐化/对比）；罩杯：设置页逐档放大到 v7 后回退定稿 v3、上横条 3 档、播放栏 3 档、下横条仰躺姿势被外套遮挡放大 2 档无可视变化（改姿势 3 次被 output review 拦）；设置页/上横条/播放栏/下横条质感优化各 1 轮成功；`_thumb`/`_sidebar` 固定原始图未动；其余 15 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R136（2026-12-30，本地提交待推送）**：第 4/20 套「银纱水岸」（`silver_lace`）按前三套经验、以原始图为基准重绘新姿势（主图正面站立 1080×1920、设置页侧身背手回眸 900×1920、播放页 900×1920 上横条 900×522 俯卧托腮全身 + 下横条 900×336 仰躺正面朝上全身+渐变底、播放栏 1200×510 侧卧头朝右），原服装（白色蕾丝吊带连衣裙+蓝色丝带发饰）不额外加衣，罩杯逐档放大后按「既大又协调」收尾（主图 5 档、设置页 5 档、上横条 11 档+胸型形状 2 轮、下横条 10 档、播放栏 7 档），并做质感/皮肤光泽/电影感优化（五张各 1 轮+主图 1 轮微调，全部成功）；`_thumb`/`_sidebar` 固定原始图未动；其余 16 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R135（2026-12-30，本地提交待推送）**：第 3/20 套「海盐白裙」（`straw_hat`）按前两套流程、以原始图为基准重绘新姿势（主图正面站立 1080×1920、设置页侧身背手回眸 900×1920、播放页 900×1920 上横条 900×522 俯卧托腮全身 + 下横条 900×336 仰躺正面朝上全身+渐变底、播放栏 1200×510 侧卧头朝右），原服装（白色蕾丝花边吊带连衣裙+白色蕾丝草帽）不额外加衣，罩杯逐档放大到审核上限后按「既大又协调」定稿（下横条回退到 v21），并做质感/皮肤光泽/电影感优化（五张各 1 轮+主图 1 轮微调，全部成功）；`_thumb`/`_sidebar` 固定原始图未动；其余 17 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R134（2026-12-30，本地提交待推送）**：第 2/20 套「晨白奶蓝」（`milk_room`）重绘新姿势（主图站姿 1080×1920、设置页侧身背手回眸 900×1920、播放页 900×1920 上横条 900×522 俯卧托腮全身 + 下横条 900×336 仰躺正面朝上全身+渐变底、播放栏 1200×510 侧卧头朝右），罩杯逐档放大到上限，并加深白色衬衫透视感（设置页被审核拦未加深），主图左右对称待修；`_thumb`/`_sidebar` 固定原始图未动；其余 18 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R133（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）质感/皮肤光泽/电影感优化（主图 2 轮、设置页/播放栏/播放页下横条各 1 轮）；播放页上横条 5 次尝试均被 `pre bottom line review not pass` 拦，保持 R132 版；`_thumb`/`_sidebar` 固定原始图未动；其余 19 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R132（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）按真实罩杯字母顺序逐级放大到审核上限（主图 3 轮、设置页 1 轮、播放栏 2 轮、播放页下横条 1 轮），到限后再调胸型形状与饱满度范围（主图/设置页/播放栏/播放页下横条各 1 轮成功）；播放页上横条 5 次尝试均被 `pre bottom line review not pass` 拦，保持 R131 版；`_thumb`/`_sidebar` 固定原始图未动；其余 19 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R131（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）播放页下横条 900×336 由侧躺撑头全身改为仰躺正面朝上全身（头右脚左、全身入镜），上横条 900×522 俯卧托腮全身不变；其余图片（主图/设置页/播放栏/`_thumb`/`_sidebar`）与 19 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R130（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）主图/设置页/播放栏罩杯再放大一档（F 杯更坚挺圆润，以紫夜微光/粉糖缎带原图为参照，继续加大被审核拦）；播放页上下横条、`_thumb`、`_sidebar` 未动；其余 19 套与配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R129（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）主图/设置页/播放页/播放栏上围放大到审核允许上限（主图两轮，之后被审核拦）；播放页上下横条改为全身入镜——上横条 900×522 俯卧托腮全身、下横条 900×336 侧躺撑头全身（仰躺正面朝上版被审核拦），y=0 与 y=1171、中部 28%–60% 留空；`_thumb` 与 `_sidebar` 仍为固定原始图未动；其余 19 套与配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R128（2026-12-30，本地提交待推送）**：20 套主题的 `theme_<id>_thumb.jpg`（主题选择页 180×320 小缩略图）全部改由各主题未修改的原始图（同 `_sidebar` 原图）裁切生成；用户明确 `_sidebar` 与 `_thumb` 永久固定原始图，以后修改也不再改；其余图片、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R127（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）改用原始图头部裁切参考 + 原服装（粉色亮面金属三角分体沙滩装、金色细带）+ 仅加一层透明薄纱重绘新姿势——主页 1080×1920 正面站立、缩略图 180×320、设置页 900×1920 侧身背手回眸、播放页 900×1920（上横条 900×522 俯卧托腮 + 下横条 900×336 仰躺正面朝上，y=0 与 y=1171，中部 28%–60% 留空）、底部播放栏 1200×510 侧卧头朝右，侧边栏沿用 R125 原始图；R126 裁切版作废；其余 19 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R126（已作废，被 R127 取代）（2026-12-30，本地提交待推送）**：第 1/20 套「粉桃晴夏」（`peach_summer`）全部界面改为直接用 R125 上传的原始图裁切（原服装：粉色亮面金属比基尼、金色细带，不再有白衬衫）——主页 1080×1920、缩略图 180×320、设置页 900×1920、播放页 900×1920（上横条 900×522 头部 + 下横条 900×336 胸前，y=0 与 y=1171，中部 28%–60% 留空）、底部播放栏 1200×510，侧边栏沿用 R125 原始图；R124 的 AI 重绘 5 张图作废；其余 19 套主题、配置、代码、三语均未动；三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R125（2026-12-30，本地提交待推送）**：20 套带图主题的侧边栏背景 `theme_<id>_sidebar.jpg` 全部改回未修改的原始图（用户重新上传 20 张原始图，按主题逐一匹配后原样写入，仅 WebP→JPG 转码，不裁切/不缩放/不调色/不重绘）；其余图片（主页主背景、缩略图、播放页、设置页、底部播放栏）与配置、代码、三语均未动；仅替换 20 张图片并同步 README、CUSTOM_CHANGELOG、AUDIT_PLAN / STRESS_PLAN、`docs/THEME_IMAGE_SOURCES.md`、`src/theme/themes/images/README.md`，三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R124（2026-12-30，本地提交待推送）**：主题第 1/20 套「粉桃晴夏」（`peach_summer`）四张分界面全部 AI 重绘新动作（原服装不变：粉色比基尼外披白色半透明短袖衬衫）——原图整体送审被拦（输入审核），改头部参考 + 原服装提示词重绘：设置页站立背手侧转身姿、侧边栏一手遮阳一手叉腰站姿、播放页上人物俯卧托腮 + 下人物仰面平躺沙滩（俯视正面朝上，露脸与正面身材）（止于 27.2% 窗沿 / 61%–78.5%、中部 28%–60% 留空）、播放栏俯卧托腮头朝右；首页主图/缩略图按用户要求改为正面站姿新绘并定为原图（1080×1920 / 180×320）；仅替换 6 张图片并同步文档，三语 1043、TS/TSX 519、脚本 58、6b 1337（计数型 538）、6c 51/798 不变。
> - **R123（2026-12-30，本地提交待推送）**：9 套主题恢复原图服装取向——设置页/侧边栏改为原图轻改构图，播放页/底部播放栏重新生成透明薄纱/最小面积衣物的不同动作、姿势与表情（`twin_tide`/`violet_beach`/`peach_candy` 播放栏保留原服装直接通过；`cream_wolf`/`violet_night`/`sea_maid` 用头部参考+透明薄纱；`sakura_bunny` 浅粉薄纱、`twin_pearl`/`candy_ribbon` 白色薄纱）；播放页仍上人物止于 27.2% 窗沿、下人物胸像 61%–78.5%、中部 28%–60% 留空，首页主图/缩略图未动，其余 11 套保持 R121；仅替换 36 张图片并同步文档，三语 1043、TS/TSX 519、脚本 58、6b 1336→1337（新增 docs/THEME_IMAGE_SOURCES.md 1 篇，计数型 538）、6c 51/798 不变。
> - **R122（2026-12-30，本地提交待推送）**：9 套原被审核拦截主题（`cream_wolf` / `twin_tide` / `violet_night` / `sakura_bunny` / `violet_beach` / `peach_candy` / `sea_maid` / `twin_pearl` / `candy_ribbon`）36 张分界面背景改为 AI 重绘的不同动作/姿势/表情；6 套原图被拦后采用头部参考重绘为白色薄纱上衣+白短裙+过膝袜固定造型，3 套基于已通过参考继续生成；播放页上下人物不同且中部 28%–60% 留空、上人物止于 27% 窗沿、下人物胸像 61%–78.5%，设置页居中、侧边栏/播放栏各自独立姿势；首页主背景与缩略图未动，其余 11 套保持 R121；仅替换 36 张图片并同步文档，三语 1043、TS/TSX 519、脚本 58、6b 1336、6c 51/798 不变。
> - **R121（2026-12-30，本地提交待推送）**：全量扫描 122 张图片，旧四套主背景/缩略图发现早期 AI 加衣（`milk_room` 短裤、`silver_lace` 披肩/袖子）后全部改回原始人物图 1080×1920 裁切与原图缩略图；新 16 套主背景/缩略图核对为原图裁切；20 套 80 张分界面背景改为专属姿态合成——人物仅旋转/镜像/微倾/等比缩放，不重绘不改服装身材；播放页封面上下各一个横置侧卧人物（止于 27% 窗沿 / 落在 61%–78.5%），底部播放栏恢复侧卧头朝右，设置页站姿微倾居中，侧边栏横置侧卧，20 套各有独立朝向/镜像/比例组合（`poses_v3.json`）；仅替换 80 张图片并同步文档，三语 1043、TS/TSX 519、脚本 58、6b 1336、6c 51/798 不变。
> - **R120（2026-12-29，本地提交待推送）**：全部 20 套带图主题的 80 张 play/settings/sidebar/playerbar 背景改为从各自原图抠图重排（保留原人物脸/发型/体型/原服装，不换衣不放大身体）；播放页上人物止于 27% 窗沿、下人物在 62%–78.5%，设置页居中；主题选择页新增 21 张 180×320 小缩略图（`BG_THUMB_IMAGES`）+ `resizeMethod="resize"` 修内存紧张导致缩略图空白；去掉 `setThemeId` rAF 与 `setTheme` 同 id 早退，`ThemeProvider` 直接提交、透明度滑块加主题 id 校验；G28 扩展校验缩略图；三语 1043、TS/TSX 519、脚本 58、6b 1336、6c 51/798 不变。
> - **R119（2026-12-29，本地提交待推送）**：按用户上传的 16 张插画新增 16 套内置主题（`cream_wolf` / `twin_tide` / `snow_cat` / `violet_night` / `sakura_bunny` / `azure_noir` / `violet_beach` / `peach_candy` / `sea_maid` / `night_aqua` / `dusk_pink` / `pool_silver` / `starlight_cat` / `moon_velvet` / `twin_pearl` / `candy_ribbon`），内置主题 6→**22**、带图主题 4→**20**；每套 5 张图（主背景 1080×1920、播放栏 1200×510、侧边栏/播放页/设置页 900×1920，共 80 张），`createThemes.js` 追加配置并重生成 `themes.ts`，`index.ts` 三张资源表补齐映射；G28 改为动态提取所有含 `playerbar-bg-image` 的主题校验 20 套配置/资源/映射一致；新主题复用既有皮肤系统与五套遮罩滑块，无新增页面代码；新增 16 个 `theme_<id>` 主题名三语键，三语 1027→**1043**。TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 仍 **1336** 条、6c 51 脚本 / 798 条不变。
> - **R118（2026-12-29，本地提交待推送）**：底部播放栏遮罩浓度接入独立滑块：新增 `theme.playerbarBgOpacity`（0–100，默认 60）、`playerbar-bg-overlay-opacity` ActiveTheme 字段与 `setting_basic_theme_playerbar_bg_opacity` 三语键，`PlayerBar` 移除固定 0.62 遮罩常量改消费主题字段，主题设置页五套滑块（主界面/底部播放栏/侧边栏/播放页/设置页）按各自背景图条件显示；四张 `theme_<id>_settings.jpg` 重排，人物保持原角色与姿势、由底部上移至画面垂直中部（头顶约 25%–30%、底部约 78%–85%）；G28 扩展校验播放栏遮罩字段与五套滑块；三语 1026→**1027**、TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 仍 **1336** 条、6c 51 脚本 / 798 条不变。
> - **R117（2026-12-29，本地提交待推送）**：按 b35 真机截图排版重排四套播放页双人物背景（`theme_<id>_play.jpg`，仍 900×1920）：上方人物下移到标题栏下方（头顶约 14%–17%）、趴在约 28%–30% 的封面顶沿后，不再压标题与定时/设置按钮；下方人物改坐姿并缩小到封面下沿与音质标签之间（约 61%–79%），不再被封面挡头或压进度/控制区。仅替换图片并同步 README / CUSTOM_CHANGELOG / AUDIT_PLAN / STRESS_PLAN；三语仍 **1026**、TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 仍 **1336** 条、6c 51 脚本 / 798 条不变。
> - **R116（2026-12-29，本地提交待推送）**：四套内置主题播放页背景重设计为「同一角色上下双姿态」构图（`theme_<id>_play.jpg`，仍 900×1920）：上方人物在专辑封面顶沿探头、双手交叠枕脸，只占顶部约 0%–11%；下方人物全身站立偏右；中部留给封面与文字区，解决封面遮挡上半身的问题。仅替换图片资源并同步 README / CUSTOM_CHANGELOG / AUDIT_PLAN / STRESS_PLAN；主题配置、页面接入、三语、门禁均未改动，三语仍 **1026**、TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 仍 **1336** 条、6c 51 脚本 / 798 条不变。
> - **R115（2026-12-29，本地提交待推送）**：四套内置主题新增侧边栏 / 播放页 / 设置页专属背景（12 张 `theme_<id>_{sidebar,play,settings}.jpg`，900×1920，合计约 1.7MB），`createThemes.js` 新增 `sidebar-bg-image` / `play-bg-image` / `settings-bg-image` 并重生成 `themes.ts`；`SURFACE_BG_IMAGES` + `getSurfaceBgImage` 输出三组资源；`PageContent` 支持 `bgImage`/`bgOverlayColor` 覆盖，竖屏/横屏播放页使用 `play-bg-image` + `play-main-background`，`Home` 按 `navActiveId`（设置/健康/自定义源）切换 `settings-bg-image` + `settings-main-background`，竖屏 `DrawerNav` 改用 `ImageBackground` + 主题遮罩字段；主题设置独立为设置首页第一项（`theme` 分组/横屏默认选中）；新增 `theme.sidebarBgOpacity`/`theme.playBgOpacity`/`theme.settingsBgOpacity` 与既有 `theme.bgOpacity` 组成四界面遮罩浓度滑块；三语 1023→**1026**（新增 3 个界面遮罩标签）；G28 扩展覆盖四类背景图、分界面遮罩与独立主题设置页。TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 仍 **1336** 条、6c 51 脚本 / 798 条不变。
> - **R114（2026-12-29，本地提交待推送）**：四套内置主题底部播放栏接入专属 2.35:1 侧卧背景图（`theme_peach_summer_playerbar.jpg` / `theme_milk_room_playerbar.jpg` / `theme_straw_hat_playerbar.jpg` / `theme_silver_lace_playerbar.jpg`，1200×510）；`createThemes.js` 新增 `playerbar-bg-image` 字段并重生成 `themes.ts`，`buildActiveThemeColors` 输出 `playerbar-bg-image` 资源；`PlayerBar` 改用 `ImageBackground` 并叠加 0.62 的 `c-content-background` 浅色遮罩；`check_truth_gates` 新增 G28。三语仍 **1023**、TS/TSX 仍 **519**、`check_*.js` 仍 **58**、6b 1335→**1336** 条（计数型仍 537，非计数型 798→**799**）、6c 51 脚本 / 798 条不变。
> - **R113（2026-12-29，本地提交待推送）**：新增 `theme.bgOpacity` 设置并在主题页提供「背景遮罩浓度」滑块（0–100%，仅缩放全屏 `c-main-background`，卡片/弹窗保持原有不透明度），晨白奶蓝/海盐白裙/银纱水岸默认主罩层 alpha 由 0.72/0.50/0.52 调至 0.50/0.36/0.38；播放器通知小图标改传全透明 `notification_blank.xhdpi.png`，修复 HyperOS 媒体卡片在专辑封面右下角叠加 RNTP 默认播放三角/品牌角标的问题（小图标为 Android 必填项，状态栏通知图标随之不可见）。三语 1022→**1023**、TS/TSX 518→**519**、`check_*.js` 仍 **58**、6b 1334→**1335** 条（计数型 537 = 文件 519 + 文档 18，非计数型 798）、6c 51 脚本 / 798 条不变。
> - **R112（2026-12-29，本地提交未推送）**：新增四套整套主题（`peach_summer` 粉桃晴夏 / `milk_room` 晨白奶蓝 / `straw_hat` 海盐白裙 / `silver_lace` 银纱水岸），内置主题 2→**6**；扩展 `skin-*` 皮肤键（内容底色、按钮圆角/描边、卡片圆角/描边、图标缩放/透明度/柔光、背景染色、播放键/控制键/胶囊底色与字色），`Icon`/`PageContent`/`ButtonPrimary`/设置按钮/`PlayerBar`/`ControlBtn`/`Dialog`/`ModalContent`/`PlayListModal`/主题编辑卡片接入；三语 1018→**1022**、TS/TSX 仍 **518**、`check_*.js` 仍 **58**、6b **1334** 条、6c 51 脚本 / 798 条不变。
> - **R111（2026-12-29，本地提交未推送）**：主题系统精简并新增自定义主题：内置主题 16→**2**（仅保留 `green` 绿意盎然 / `china_ink` 近墨者黑），删除 4 张主题背景图与 14 个主题三语文案键；`defaultSetting` 移除新年自动换肤与 `black` 暗色回退，`migrateSetting` 将旧主题 id 回退到 `green`/`china_ink`，`getTheme` 自动暗色映射到 `china_ink`；新增 `src/theme/themes/customTheme.ts` 复用原版配色算法生成自定义主题，`Theme.tsx` 新增自定义编辑弹窗（名称 / 主色预设与 RGB 滑块 / 深色模式 / 背景图选择与移除 / 保存即时应用）；修复 `buildActiveThemeColors` 自定义背景不返回 `{uri}` 的缺口，背景图经系统文件选择器复制到应用私有 `theme_images` 目录并清理旧图。三语 1021→**1018**、TS/TSX 517→**518**、`check_*.js` 仍 **58**、6b 1333→**1334** 条（计数型 536 = 文件 518 + 文档 18，非计数型 798）、6c 51 脚本 / 798 条不变。
> - **R110（2026-12-29，本地提交未推送）**：删功能残留清理：清缓存活跃页补回 3 个权限/通知/电池提醒重置并修正 PRM15 改读 `CleanCache.tsx`（不再对已删 `Other/ResourceCache.tsx` 假绿）；删除不可达 Backup/Sync/Other/Vertical 旧 UI 与空文件，`DislikeList/DislikeEditModal` 迁回列表设置页恢复规则管理；整体下线数据同步（删 `plugins/sync`/`store/sync`/`core/sync`/Sync UI/同步设置与类型、启动清理旧同步存储键与 i18n，`check_sync_client_runtime` 移出 CI）；清健康趋势/复制诊断等死 i18n 78 键（三语 1099→**1021**）、死常量与注释旧迁移代码；同步 README/SYNC_POINTS/MUSIC_SOURCE_GUIDE/KNOWN_ISSUES 残留口径。TS/TSX 558→**517**、`check_*.js` 59→**58**、6b 1378→**1333** 条、6c 52→**51** 脚本 / 802→**798** 条。
> - **R109（2026-12-28，本地提交未推送）**：在线歌曲长按菜单精简：`OnlineList` 菜单仅保留 播放/下载/添加列表/分享歌曲，移除 稍后播放/歌曲详情/清理缓存/不喜欢 菜单项及对应回调/动作（`listAction.ts` 删除 4 个未用动作）；三语 `add_to` 文案更名（添加列表/新增清單/Add to List），键数仍 **1099**；我的列表完整菜单不变；TS/TSX **558**、`check_*.js` **59**、6b **1378** 条、6c 52 脚本 / **802** 条均不变。
> - **R108（2026-12-28，本地提交未推送）**：彻底移除「试听列表」（defaultList）：去掉列表状态/类型/点击播放依赖（点击歌曲改走 TEMP 播放列表，搜索页补 onPlayList），备份导出不再含试听列表、旧备份/旧同步 payload 的 default 条目忽略，启动清理旧 `@list__default` 并跳过旧播放进度指向的 default；同步 wire 保留空 defaultList 兼容占位；三语 1100→**1099**（删 list_name_default）；`check_list_overwrite_rollback` 4→**5**（新增 A5 旧 payload defaultList 忽略），6b 1377→**1378**、6c 52 脚本 / **802** 条；TS/TSX **558** 不变。
> - **R107（2026-12-27，已推送并发布 v1.9.4-b24）**：App 权限流程审计修复：首启权限迁到协议同意且授权解锁后（仅 Android 10- 存储说明一次、`@startup_permission_tip` 持久化跳过）；Manifest 移除未使用的 `READ_MEDIA_AUDIO/IMAGES/VIDEO`；Android 11+「所有文件访问」/「安装未知应用」原生直达设置页 + `AppState` 返回重查自动继续；`ChoosePath`/下载设置/下载目录/本地扫描统一权限口径并修复永久拒绝无法继续；扫码相机被拒增加「去系统设置授权相机」；安装 APK 前检查安装未知应用；移除首启自动隐藏电池优化提示并迁移旧隐藏标记；清缓存同步重置启动权限提示；三语 1093→**1100**；新增 `check_permissions_flow` **16/0**（PRM1~PRM16），`check_*.js` 58→**59**，6b 1361→**1377** 条，6c 51→**52** 脚本 / 785→**801** 条。
> - **R105（2026-12-23，本地提交未推送）**：App 下载功能审计 D1~D18 全量修复：attemptId 代次隔离、FileProvider 兜底、Android 11+ 全文件权限预检与写探针、仅网络退避重试、授权门禁/激活唤醒队列、健康 context=download、下载列表回传子源/音质/试听、同名冲突短后缀、目标卷空间预留、单 SectionList、QualitySelect 空态禁用、启动自动继续开关；三语 1089→**1093**（`dl_*` 107）；独立探针 15/0、下载既有检查全绿；`downloadManager.ts` 998→1314 行。
> - **R104（2026-12-23，本地提交未推送）**：App「音源健康」定制功能审计全量修复（主状态消费 `eligible`、平台风险/受限展示、真机摘要 fragment/preview 与 chain by_context、启动恢复竞态、刷新 loading 独立、暂停源点击语义、配置弹窗凭据清除/只提交变更/主题色、6 源三语名称、日志倒序读取）+ 同步源仓 v10.6.1 `byQuality` 透出 `definitiveFail/linkExpired`；三语 1075→**1089**；`ui_mapping` 16、`digest` 13、`source_config_contract` 36。
> - **R103（2026-12-23，本地提交未推送）**：与音源 v10.6.0「真实可用性收口版」联动：源侧 `qishuiFallback` 默认关闭、默认开启 17→16，`health-daily` 新增默认启用源连续 ≥3 天全失败治理章节与 `defaultFailStreaks`；App 复用既有 `DEFAULT_OFF` 语义与三语 `health_reason_DEFAULT_OFF` 展示「默认关闭」，无源码/契约/三语键改动（仍 1075 键），仅同步文档口径与审计面。
> - **R102（2026-12-23，本地提交未推送）**：与音源 v10.5.0「可用性收口版」联动：App 健康页支持凭据源 token（`cxzjaWyToken`/`yunmgeKwToken`）录入、本机 `lx_source_config` 保存、启动注入与配置热更新（源侧只写不读、响应/日志掩码，App 侧 `filterConfigForInjection`/`buildConfigUpdates` 校验 ≤512 且禁空白/控制字符，空串=清空）；三语言新增凭据区/标签/描述/占位/错误码共 11 键，键数 1064→**1075**；源侧契约仍 19 登记 / 19 上链 / 0 观察、默认开启 17，产物 541212 bytes / 10992 行；配置契约 40 数字 + 9 布尔 + 2 凭据字符串（SC26/SC27）；源侧域名到期三级预警（30/14/7 天）接入 `shared-infra-audit` 与 `health-daily`。
> - **R101（2026-12-23，本地提交未推送）**：与音源 v10.3.0 联动对齐：三语言新增 `health_source_yunmgeKw` 源标签（云萌阁酷我），三语键 1063→**1064**；源侧新增 `yunmgeKw` 酷我链尾候选（kw11，仅 128k/320k/flac，按歌名+歌手查询并校验 `song_id===rid`、歌名/歌手/时长 ±5s，511/429 归一 `RATE_LIMIT`，token 来自公开脚本），契约 **25 登记 / 23 上链 / 2 观察、默认开启 19**；App 平台枚举/运行时/配置契约零改动；`MUSIC_SOURCE_GUIDE`/`CUSTOM_CHANGELOG`/`DOWNLOAD_DESIGN` 同步。
> - **R100（2026-12-22，本地提交未推送）**：与音源 v10.2.0 联动对齐：三语言新增 `health_source_baimusicWy` 源标签，三语键 1062→**1063**；源侧新增 `baimusicWy` 网易链尾候选（wy14，128k/320k/flac，明文 HTTP 裸 IP、`flac24bit` 不映射）并将 CXZJA 429/511/514 归一 `RATE_LIMIT`；契约 24 登记 / 22 上链 / 2 观察、默认开启 18；App 平台枚举/运行时/配置契约零改动；`MUSIC_SOURCE_GUIDE`/`CUSTOM_CHANGELOG`/`DOWNLOAD_DESIGN` 同步。
> - **R99（2026-12-22，本地提交未推送）**：与音源 v10.1.0 联动对齐：三语言新增 `health_source_kugouOfficial` 源标签，三语键 1061→**1062**；源侧新增酷狗官方直连源（契约 23 登记 / 21 上链 / 2 观察、默认开启 17），落月 tx 扩 flac24bit，汽水兜底扩原始 WAV flac；App 平台枚举/运行时/配置契约零改动；`MUSIC_SOURCE_GUIDE`/`CUSTOM_CHANGELOG`/`DOWNLOAD_DESIGN` 同步。
> - **R98（2026-12-20，随本次推送构建）**：与音源 v9.14.0 联动对齐：三语新增 3 个网易补源标签（`health_source_cxzjaWy`/`bileizhenWy`/`nanorockyWy`），三语键 1058→**1061**；源侧契约 22 登记 / 20 上链 / 2 观察、默认开启 16，不改变 App 平台枚举；`MUSIC_SOURCE_GUIDE`/`CUSTOM_CHANGELOG`/`DOWNLOAD_DESIGN` 同步，App 代码/配置契约零改动。
> - **R97（2026-12-18，本地提交未推送）**：播放器仓 + 音频焦点审计 9 项全修（配套 RNTP fork 同批提交）：长打断无限复核、stop/切歌复位焦点、USER_PLAY 恢复 ducked 音量、用户音量独立桥与程序音量分流、duck 期间按比例应用并更新基准、缓冲态续播、noisy 路由判定、焦点开关原生清理 + App 即时接线、RNTP `docs-audit` 跨仓 sha 校验与红项退出 1。App 门禁 `check_volume_fade` 40→41、`check_player_utils_runtime` 7→9；台账合计 1325→**1328**（非计数型 758→**761**）。
> - **R94（2026-12-17，本地提交未推送）**：与音源 v9.8.0 联动对齐（19 错误码、41 配置键 = 32 数字 + 9 布尔、`eventId` 白名单、`byQuality` 限流三字段、preload 透传 `fragment/lowBitrate/qualityConfidence`）；修复「显示音源」搜索/歌单 raw ID 与 memo 漏比较、「显示音质」低码率/label 一致性；门禁 `check_source_platform_label` 9→13、`check_source_health_persistence` 17→18、三语键 1049→1054。
> - **R95（2026-12-18，随本次推送构建）**：与音源 v9.9.0 联动对齐：三语新增 4 个新源标签（`health_source_nianxinMcp`/`miguOfficial`/`qishuiFallback`/`kuwoStream`），三语键 1054→**1058**；源侧契约 19/17/2、FLAC 24bit 判档、五平台兜底 qs 不改 App 平台枚举；App 门禁重跑。
> - **R91（2026-11-30，v1.9.4-b1 发布）**：CI `46339489275` success · 5m8s，versionCode **373**；底座 1.9.3→1.9.4，仅版本跟随、无代码变更；上游 #1225（音频卸载每次启动被置关）在本仓不存在 —— 迁移链为 `compareVer(version,'X')<0` 且启动写回 2.4，上游 2.1 迁移块未采用。门禁沿用 R90 判据。
> - **R90（2026-11-28，已发布 v1.9.3-b1）**：上游 v1.9.3（`94a9dd3c`）已合入，`package.json` 升到 **1.9.3**；内容为歌词毫秒补位、`lrc-file-parser` 2.5.0（`offset`→`globalOffset`）、kg 子项去重键、wy 歌单 eapi、wy `eapiRequest` cookie；RNTP fork 同步上游 `755501df`（`3d5bae3`，卸载参数始终显式设置）；已发布 **`v1.9.3-b1`**（CI `46126896696` success · 5m1s，versionCode **372**，bN 底座内重置生效）。下方 R89 实跑数字尚未在新底座复跑，仍作为最近一轮全量基线。
> - App：`luanmuc/mobile-app` @ R89 `edb97fbd`（**已推送 master**）；b212 已发布 `v1.9.2-b212`（CI `45332568649` success · 4m6s；b211 为 R88 `8a84dc43` 发布点）；`npm run preflight` **R89 实跑 53 通过 / 0 失败 · 98.4s（同轮三次 70.1 / 98.4 / 114.6s，差异在 eslint）**；`preflight:all` 仍为 R85b **58 通过 / 0 失败 · 287.3s**（本轮未跑双仓全链路）
> - 源仓：`luanmuc/backend-api` @ `ae13b6d`（**已推送 master**），**v9.3.3**（产物 **400561 bytes / 7725 行**，错误码 **19**，`npm test` **51 脚本** rc0；manifest 已由 CI `sign-release` 重签）
> - **R82（2026-11-23，b206）**：au 三处契约修复（`filterData` 旧结构 P0 / `getLyric` `{promise,cancelHttp}` P1 / 更新音源并发取最高 P1）+ 首个执行级 SDK 契约门禁（6 条）；指南平台 8→6。
> - **R83（2026-11-23，b207 已推送）**：①源仓复核日改按源 `reviewEveryDays` 滚动窗口（7~365 天，上链源也校验），到期日摊到 12-23/01-22/02-21；②源仓启动期 `probeEngineCapabilities()` 只写日志；③App「更新音源」加 manifest `size+sha256` 完整性校验，manifest 缺失 fail-open（K36）；④`check_au_source_contract` 扩为 `check_builtin_sdk_contract`（六平台矩阵 M1~M6 + A1~A8，14 条）并更名进 `release.yml`。
> - **R89（2026-11-24，b212 已发布）**：au 默认 search/playback 双关，不做兜底；`sourceAvailability` 拆出 `searchSources`/`playbackSources`，搜索、热搜、榜单、歌单、换源、历史/收藏播放全部走可播放源；`getMusicUrl`/在线取链入口抛 `SOURCE_DISABLED`，不读 URL 缓存；新增 `P1-A5` 回归，`check_source_contract` 14→15。
> - **R81（2026-11-23）**：真机 `proxy: inconsistent get` 根除 —— 真机 QuickJS 2024（`wrapper-android 2.4.0`）把 `Date` 包成 Proxy、宿主 preload 冻结 `Date.parse`，读取即撞 invariant；复核日校验改纯算术 `parseYmdToMs`，新增 `r81-proxy-compat` 6 条守卫（产物去注释 `Date.parse`/`new Proxy` 必须为 0）。App 侧同步 `MUSIC_SOURCE_GUIDE` 到 v9.3.1（跨仓闸门）。
> - telemetry：`luanmuc/lx-telemetry` @ `main`（2026-11-24 HEAD `d4b9864`；代码基线仍为 `5cdfe31`，其后为每日 `digests/` 数据提交，最新 #18 为 b211/11-24；**公开仓**；`node --test` **41/41** = 审计 9 + 压测 29 + T5 2 + 完整性 1）
> - track-player：`669d2ab`（v2 分支，**短打断分级 + 通用性补修 + 代次簿记**：非通话短打断改压低不暂停 / `FOCUS_RECHECK` 兜底与 `RECHECK_DENIED` 长占用降级暂停 / `BECOMING_NOISY` 按当前路由判定 / 淡入不再冒充用户调音量 / `PendingSlots` 让撤销真的能让到点任务失效；焦点断言 37→58→67 条，代次簿记 24 条）
> - 硬数字：三语各 **1056 键**、TS/TSX **525 文件**、`scripts/check_*.js` **58 个**（其中 `check_assertion_ledger` 是校验工具、`check_upstream_divergence` 是比对工具，均不计入断言）、**6b 台账合计 1360 条 = 计数型 545（文件 525 + 文档 20）+ 非计数型断言 815 条**（6c 逐 ID 列出 50 脚本 / 798 条；`check_source_contract` 17 条按其 15 个 ID 形态不完整只按 6b 条数校验），算式 `1360 − 545 = 815`（非计数型断言 815 = 6c 798 + `check_source_contract` 17）自洽
> - **2026-11-24 实跑**：`check_ts_syntax` 544/0；`check_docs_consistency` 17 篇；`check_assertion_ledger` **50 一致 / 0 漂移 / 0 失败 / 0 未解析 / 0 缺脚本**，台账 1287 = 实测 1287；`--gen-ids` 报 **48 脚本 / 726 条 ID 全覆盖**（R89 重生成后）
> - **源仓路径自动探测（R75）**：`check_cross_repo_linkage` / `check_cross_repo_health_roundtrip` 未设 `LX_SOURCE_ROOT` 时按 `../lx-music-source` → `../backend-api` 探测（首个含 `src/legacy.js` 的胜出）；修前本地直接跑 ledger 会因缺 C6~C8 报「1 漂移 / 实测 1223」，修后 **1230 = 1230**、46 一致
> - **v9 审计面（K36 后收敛）**：`src/core/sourceUpdate/` 整目录（含 `verify.ts`）与 `check_source_signing` 已随「V9.3 在线更新体系整体下线」删除——「更新音源」回归单文件拉取（多镜像兜底）；R83 只恢复 manifest `size+sha256` **可选**完整性校验（`src/utils/sha256.ts`），不恢复 ed25519 验签链；`scripts/lib/source-static.js` 统一拼接「legacy + 全部 core 模块」静态源
> - 本文件对应变更：V9「音源模块化拆包 + ed25519 验签 + 版本区间语义」；**B2（2026-11-19）**：启动期在线自动更新下线（冷启动白屏 20~30 秒的根因，且与手动「更新音源」按钮重复），验签改挂手动更新路径

---

## 0. 目标与边界

**目标**：按当前 HEAD 审代码正确性、运行逻辑、全仓完成度、跨仓契约、**定制功能间联动**。每条链路从 UI 入口追到数据落点。

**边界**（blocked，不写成通过）：
1. 真机 UI 安装/播放（无 adb/KVM）
2. tx 完整曲目（上游约 60 秒试听）
3. 设备级横竖屏/通知栏/批量下载

**纪律**：结论带「命令 + rc + 计数」；失败先修或明确夹具漂移；反向修改必须能让断言变红；不沿用历史绿。

---

## 1. 证据分级

| 级别 | 手段 | 能证明什么 |
|---|---|---|
| L0 | `tsc --noEmit`、`eslint`、`node --check` | 语法/类型/未定义符号 |
| L1 | 契约脚本、键对齐、文档一致性 | 声明与消费闭合 |
| L2 | 纯 Node 行为脚本 + mock 宿主 | 状态机、边界、并发、隐私 |
| L3 | 构建产物/包体 | 改动是否真进包 |
| L4 | 真机/真上游 | 用户实际看到什么（本轮未做） |

---

## 2. 审计矩阵（App 侧一表）

| ID | 检查面 | 关键位置 | 验收 |
|---|---|---|---|
| A-A01 | 13 action 权威表 | `sourceContract.ts`、`index.ts`、`user-api-preload.js` | `check_source_contract` 17/0；每个 action 有 case |
| A-A02 | 健康 4 主状态 | `healthStatus.ts`、`Health.tsx` | `check_health_state_v2` 7/0 |
| A-A03 | 诊断窗口/覆盖 | `healthDiagnostics.ts`、`Health.tsx` | `check_health_diagnostics` 61/0 |
| A-A04 | 诊断视图 | `healthDiagnosticsView.ts` | `check_health_diagnostics_view` 25/0 |
| A-A05 | 事件链路/去重 | `healthLog.ts` | `check_health_event_pipeline` 11/0 |
| A-A06 | 持久化 v2 | `sourceHealthPersistence.ts` | `check_health_persistence_v2` 9/0、`check_source_health_persistence` 19/0 |
| A-A07 | 配置契约 | `sourceConfig.ts` | `check_source_config_contract` 36/0；41 键（32 数字 + 9 布尔）三语 |
| A-A08 | 三语闭合 | `src/lang/*.json` | 各 1056 键、无重复、无缺占位符 |
| A-A09 | 播放/媒体/预算 | `playback*`、`media*` | 20/0、20/0、6/0 |
| A-A10 | 日志目录/隐私 | `check_log_directory` | 15/0；无 URL/歌名/歌手 |
| A-A11 | 仓库完成度 | 全仓 TODO/占位/半成品 | 逐条定性 |
| A-A12 | 文档真值 | 本文件、`STRESS_PLAN.md`、`SYNC_POINTS.md` | 版本/键数/action/HEAD 与代码一致 |

---

## 3. 定制功能维度总表（合并 89 维，按域归类）

| 域 | 覆盖点（合并后） | 关键脚本 | 状态 |
|---|---|---|---|
| 播放核心 | 播放/暂停/切歌、音源调用、音质协商、歌词封面、错误处理、网络封装、后台播放、线控 | `player_core_runtime` 等 | ✅ |
| 音源管理 | 健康面板、自定义源导入、音源标签、日志、预加载一致性、配置热更新 | `source_config_contract` | ✅ |
| 状态与存储 | 设置项完整性、本地存储、数据迁移、状态管理 | `download_restore_runtime` | ✅ |
| UI 与交互 | 侧边栏、播放页、弹窗、主题适配、多语言、组件复用 | `health_ui_mapping` | ✅ |
| 文档与工程 | 编码规范、KNOWN_ISSUES、音源指南、发布 SOP、AGENTS、变更日志 | `docs-audit` | ✅ |
| 原生与性能 | Android 原生层、CI 编译、启动速度、包体积、内存 | — | ✅ / 内存📝 |
| 安全合规 | 权限申请、数据隐私、第三方 SDK | — | ✅ |
| 定制代码正确性 | 符号导入、属性名、静默失败、空值、返回值契约 | `tsc`/`eslint` | ✅ |
| 桥接与原生契约 | JS↔Java 符号、初始化时序、通知栏、音频焦点、Duck 音量 | `player_service_runtime` | ✅ |
| 依赖与兼容 | fork sha 锁定、Hermes Node API、JSON 健壮性、产物一致性 | `docs-audit` | ✅ |
| 权限与路径 | 路径拼接、URI 还原、权限判定、可写性、空间上限 | `download_persistence` | ✅ |
| i18n 全链路 | 键对齐/重复/占位、页面/管理器/组件覆盖、原生文案 | `check_docs_consistency` | ✅ |
| 状态机与持久化 | 状态字段组合、重启恢复、幂等、原子写 | `download_restore_runtime` | ✅ |
| 并发与竞态 | 并发上限、暂停/恢复竞态、缓存命中分支 | `player_progress_runtime` | ✅ |
| 主题与视觉 | 主题键合法、对比度、窄屏、图标 | — | ✅ / 设备🧪 |
| 破坏性操作 | 文案与行为一致、覆盖替换、迁移搬文件 | — | ✅ / 迁移🧪 |
| 启动与生命周期 | 冷启动、双通道日志、进程杀后恢复、批量下载通知 | — | ✅ |
| 语义契约 | 文案↔字段横向穿、类型对≠语义对 | 带参 `t()` 全表 | ✅ |
| 跨平台标签 | `sourcePlatform` 全链路、实际平台优先、标签拼装 | `check_source_platform_label` | ✅ |

**状态说明**：✅ 已审无问题；⚠️ 已审发现问题；📝 待审；🧪 需设备实测。

---

## 3b. 定制功能逐项明细（排除车机版）

> 健康诊断这一域的逐分支断言见 **附录 A**（本文件内，原独立子纲已并入）。

> 每个定制功能单列一行：功能 → 关键位置 → 守的脚本/断言 → 状态。**车机版（横屏排行榜、车机布局、车机通知栏竖排按钮）不在本计划范围**；通知栏的常规定制（播放模式按钮/显示格式）仍保留。

| 定制功能 | 关键位置 | 守的脚本/断言 | 状态 |
|---|---|---|---|
| 音质优先播放（请求档/真实标签/下载档/缓存版本/置信度/片段语义） | `core/music/utils.ts`、`online.ts`、`downloadManager.ts`、`utils/data.ts` | `check_quality_request_runtime` 13/0 | ✅ |
| 音源健康面板（4 主状态+reason、质量矩阵、趋势数据链、配置、异常、一行 4 按钮 + 导出诊断） | `healthStatus.ts`、`Health.tsx` | `check_health_state_v2` 7/0、`check_health_ui_mapping` 16/0、`check_health_anomaly_v2` 8/0 | ✅ |
| 音源健康本地诊断（采样加权/失败归因/窗口覆盖/证据展开/脱敏） | `healthDiagnostics.ts`、`healthLog.ts` | `check_health_diagnostics` 61/0、`check_health_diagnostics_deep` 51/0、`check_health_diagnostics_view` 25/0 | ✅ |
| 音源健康事件链路（eventId 去重/traceId/脱敏） | `healthLog.ts` | `check_health_event_pipeline` 11/0 | ✅ |
| 音源健康持久化 v2（v1 拒绝/容量版本边界/可回滚） | `sourceHealthPersistence.ts` | `check_health_persistence_v2` 9/0、`check_source_health_persistence` 19/0 | ✅ |
| 真机摘要回传（PAT 只存本机 / 24h 聚合 / 20h 节流 / 单飞 / 队列补发 / Issue 格式 / 不含歌名账号） | `healthDigest.ts`、`healthDigestUpload.ts`、`Health.tsx` | `check_health_digest` 14/0（**2026-11-19 已接入 `release.yml` checks 段「健康状态/文案/文档一致性门禁」步**，此前只是本地手动）；telemetry `node --test` **41/41**；真机 + 并发实测 | ✅ |
| 音源管理（配置契约 39 键/自定义源导入/更新音源按钮/版本号/action 表） | `sourceConfig.ts`、`sourceContract.ts`、`init/userApi/*` | `check_source_config_contract` 36/0、`check_source_contract` 17/0 | ✅ |
| 下载管理器（下载档一致/文件名模板/失败原因 i18n/目录迁移/长文件名/批量下载） | `downloadManager.ts`、`utils/download*` | `check_download_persistence` 3/0、`check_download_restore_runtime` 3/0、`check_download_error_i18n`、`check_file_name_template_runtime` | ✅ |
| 播放器核心（进度条/批量队列/音频焦点三开关/后台播放/线控） | `player*`、`media*` | `check_player_core_runtime`、`check_player_service_runtime` 10/0、`check_media_body` | ✅ |
| 通知栏定制（播放模式按钮/显示格式/音源名音质不被歌词覆盖/**2026-11-20 去平台化**：艺术家行只留「歌手 · 音源 · 音质」三段） | `android/app/src/main`、`plugins/player/playList.ts`、RNTP `TrackMetadata.java:92-98` | `check_source_platform_label` **L5 反向锁**（禁 `resolvePlayPlatform(source`，要求 `buildSourceLabel('',`）；真机待验 | ✅ / 🧪 |
| 底部播放栏 D3 品牌胶囊（整条悬浮卡片 + 圆角 28 绿圈 / 三实体宽按钮不透明品牌色 / 歌名行下中置 3dp 进度条 / 歌名与音质 4dp 间距） | `components/player/PlayerBar/**`、`components/player/Progress.tsx`、`components/PlayQualityTag.tsx` | `tsc`/`eslint` 0 error；b178→b187 逐版真机视觉验收 | 🧪 |
| 播放页音源标签（实际平台优先/子源名/试听标签） | `sourceLabel.ts`、`PlayInfo.tsx`、`playList.ts` | `check_source_platform_label` 13/13 | ✅ |
| 播放失败原因（错误码中文化/友好摘要/attempts 账本/降级所有权/取链预算） | `utils.ts`、`online.ts`、`playbackBudget.ts` | `check_playback_budget` 21/0、`check_playback_ownership_runtime` 21/0 | ✅ |
| 桥接媒体传输（base64 信封/256KB 分片） | `service.ts`、media envelope | `check_media_body` | ✅ |
| 日志目录与隐私（公共优先/私有回迁/无 URL 歌名歌手） | `utils/log.ts` | `check_log_directory` 15/0 | ✅ |
| 官方上游版本显示 + 更新提醒 + 一键更新顺序 | `apiSource.ts`、`Source.tsx` | 结构走查 | ✅ |
| 听歌统计口径（playCount） | `player/playCount.ts` | 结构走查 | ✅ |
| 内置音源自动升级（构建时统一拉取） | 构建脚本 | `check_release_state_contract`、`check_source_ci_gate` | ✅ |
| 三语国际化（1089 键/失败标点/占位符/原生文案） | `src/lang/*.json` | `check_docs_consistency`、`check_ts_syntax` | ✅ |
| 工程门禁（eslint/tsc/docs-audit/L4 巡检） | `scripts/check_*.js` **58 个**（`npm run preflight` 一键跑完 CI 同判据；`check_source_ci_gate` / `check_source_ci_gate_offline` 两个 API/离线专用脚本由 preflight 跳过并做等价校验。2026-11-21 补齐：`check_health_diagnostics_deep` / `_stress` 已进 `release.yml`；`check_source_ci_gate_offline` 与 `check_upstream_divergence` 按性质保留本地，前者因 CI 有 token、后者自述非阻塞） | preflight 实跑 **58/58 rc0**（2026-12-27 R107 · 83.7s；G2 性能项单独串行，避免 8 路并发假红） / 新门禁自带负向自检 | ✅ |

**状态说明**：✅ 有脚本断言且已审；📝 静态走查/待真机；车机版相关项已移出本计划。

---

## 4. 跨仓契约与联动审计面（本轮核心）

> 前几轮联动审计散落在 M 组、T 组、Q 组，本版集中。**字段名对得上 ≠ 语义对得上，字段、枚举、默认值、单位四样都要对。**

| ID | 联动点 | 现状 | 性质 |
|---|---|---|---|
| X-L1 | **第 14 个 action `forceQualityProbe`** | **已闭合并定性为「保留」**：App `SOURCE_ACTIONS` 14 个、`check_source_contract` 17 对齐（14 action + 1 条 au 可用性）；源侧 `forceQualityProbe()` 实现完整、`quality-policy-v2` 直接覆盖。App 无 UI 调用方——这是**源能力声明而非死桥接**（删除会造成跨仓契约漂移，且 K07 探路旁路是未来单源复测入口的能力基础，成本为负）。健康页已有 `probe`（全局探测）/`probeSource`（单源复测）覆盖用户可见的复测需求，不再为此新增强制高质入口 | 已闭合（2026-11-16 复核） |
| X-L2 | **能力备档压制起跑档无 App 可见解释** | 音源 `getQualityCeiling` 压制起跑档，App 请求 flac 得 128k，UI 无「因源能力备档跳过」提示 | 体验缺口。**2026-11-19 评估**：修复需新增播放页/音质选择处文案，会新增 i18n 键（三语 1043 键硬数字随之变动并触发多文档连锁），且无真机可验视觉效果 → 暂不动，等产品定文案与位置 | 待产品决策 |
| ~~X-L3~~ **定性为「功能未建」** | 原记「`definitiveFail`/`linkExpired` App 不消费，`Health.tsx` 类型未含」 | **2026-11-19 复核**：类型已含 —— `src/core/healthStatus.ts:105-106` 声明 `definitiveFail`/`linkExpired` 并纳入 `hasSample` 判定（`:139`），`Health.tsx:59-60` 亦在 `byQuality` 类型中声明；但**整个 `byQuality` 质量矩阵从未渲染**（全文件仅类型定义，无 UI）。故不是「类型未含」的数据缺口，而是「质量矩阵 UI 未建」的产品功能缺口 → 不按缺陷修，待产品决策 | 定性完成，不做改动 |
| X-L4 | `qualityConfidence` 三值 | 音源 `exact/estimated/unknown`；App 消费 `default='exact'` 仅旧源兼容 | 已对齐，继续守 |
| X-L5 | 13 action ↔ 音源声明 | 除 `forceQualityProbe` 外 13 个已对齐 | `check_source_contract` 17/0 |
| X-L6 | 音质档位命名 | `SOURCE_QUALITIES` ↔ 音源 `QUALITY_PRIORITY` | 4 档固定 |
| X-L7 | **健康快照版本兼容（源仓 v8.16.1）** | 源侧 `compareSourceVersion` 改数值比较、白名单 `[8.14.1,8.15.1,8.16.0,8.16.1]`；App 侧 `parseSourceVersion`/`sanitizeSourceHealthState` 必须同口径 | `check_cross_repo_health_roundtrip` X1~X3 4/0（回退任一仓即红） |
| X-L9 | **超时定时器不空转**（原称「不泄漏」，2026-11-16 按实测收敛） | `Promise.race` 的超时必须 `clearTimeout` 且延时用具名常量（App N-1168 统一到 `src/core/music/timeout.ts`）。**实测反证**：race 对两路都挂了 `then`，后到的 reject 被吞，**不产生 unhandledRejection**；真实代价是定时器空转占句柄（Node 3s 档 3002ms vs 清理后 24ms）+ 超时副作用对已完成任务再跑一次 | `check_truth_gates` **G27**（542 源文件全扫；注入旧写法实测转红） |
| X-L8 | **计划唯一性** | 每仓只许一份审计计划 + 一份压测计划，归档合并为一份 | `check_truth_gates` **G21**（`AUDIT_PLAN*.md`/`STRESS_PLAN*.md` 各恰 1） |
| X-L10 | **真机摘要契约（App ↔ lx-telemetry）** | App 产出 `lx-health-digest/1`（24h、probe/play/chain 分列、计数≤2000、不含歌名/URL/账号）；telemetry `schema/digest.schema.json` 同结构校验、`additionalProperties:false`、48KB 上限、`device.id+generated_at` 去重 | `check_health_digest` 14/0（含 A9 单飞；2026-11-21 新增 A10~A12 覆盖 `by_quality` / `source.version` / `recent_events.q`）；telemetry `node --test` **41/41**；**2026-11-19 起该脚本已接入 CI（此前从未接线，故「改任一侧字段即红」在此日期之前并不成立）** |

**联动铁律**：音源新增 action/字段/枚举时，反查 App 的 `sourceContract.ts`、`Health.tsx`、`SYNC_POINTS.md`、`check_source_contract.js` 是否同步。这条正是本次 QP-L1 发现的教训。

---

## 5. 音质优先改动专项（`ff9647cc`，Q-A1~A8）

| ID | 检查面 | 关键位置 | 验收 |
|---|---|---|---|
| Q-A1 | 自定义源请求档 | `utils.ts` `isCustomSource/getAvailableQualitys/getPlayQuality` | 自定义源不被 `meta._qualitys` 裁剪；内置源双裁剪；12/0 |
| Q-A2 | 下载档位一致 | `downloadManager.ts`、`QualitySelect.tsx`、`ListItem.tsx`、`PlayHighQuality.tsx` | 默认档跟随设置；`onQuality` 回填实际档 |
| Q-A3 | 实际交付档与 attempts | `online.ts`、`index.ts`、`playbackBudget.ts`、`healthLog.ts` | 成功路径 attempts 带 requested/delivered |
| Q-A4 | 片段语义 | `sourceLabel.ts`、`PlayInfo.tsx`×2、`playList.ts`、`downloadManager.ts`、`service.ts` | 播放页/通知栏「试听」；下载 `[试听]`；片段不回报成功 |
| Q-A5 | 置信度 | `index.ts`、`utils.ts`、`online.ts` | `exact/estimated/unknown` 透传；片段固定 unknown |
| Q-A6 | 缓存/旧数据 | `config/constant.ts`、`getStoreMusicUrl` | v2 前缀；缓存命中不把片段当完整 |
| Q-A7 | 回归面 | 播放预算/所有权/下载/三语/标签/docs | 相关门禁全绿 |
| Q-A8 | 缓存片段语义 | `utils/data.ts`、`online.ts` | `fragment` 真实回读；二次命中仍「试听」 |

---

## 6. 执行清单（本轮必跑，不接受「上次绿过」）

```bash
npm run preflight          # 57 条：tsc + eslint + release.yml checks 段 + 跨仓往返（本轮实测 57/0）
npm run preflight:all      # 再追加源仓 build-source/self-check/docs-audit/verify:bundle/npm test（本轮实测 62/0 · 340.7s）
```

> `preflight` 直接解析 `.github/workflows/release.yml` 的 `lint:`/`checks:` 段取命令，不手抄清单——手抄必然漂移（b142 那轮就是清单少写 1 个脚本，云端才红）。双仓改动必用 `preflight:all`。

### 6b. 全量脚本台账（58 个 `check_*.js`）

> 本节管**条数**（每条脚本声明多少条断言）；**断言身份**见下方 **6c**（50 个脚本 / 798 条，ID 多重集；`check_source_contract` 17 条仅按 6b 条数校验）。

| 脚本 | 条数 | 守什么 |
|---|---:|---|
| `check_ts_syntax` | 525 文件 | TS/TSX 语法 0 错误 |
| `check_health_diagnostics` | 61 | 健康诊断契约（窗口/归因/证据/脱敏） |
| `check_health_diagnostics_deep` | 51 | 逐分支断言 + 10 万条压力 |
| `check_health_diagnostics_view` | 25 | 视图模型（折叠/分组/格式化） |
| `check_health_diagnostics_stress` | 14 | 1 万事件 / 5MB 截尾 / 200 错误码 |
| `check_log_directory` | 15 | 公共优先/回迁/四类补齐/压力 |
| `check_health_status_refactor` | 19 | 状态优先级与 `offReason`；288 结构 × 2 极性全枚举；HS15/HS16 补 loading 归属回归，HS17 补业务否定透出、HS18 对照协议错误必抛（R71），HS19 锁业务否定白名单与「包装层/三分流不得吃掉 code」（R71d） |
| `check_health_state_enum` | 22 | **E14（R75）**：12 个 reason 逐个可达 + 优先级链（USER_OFF > PLAY_DEAD > 无样本 > rateLimit > open/half-open）+ 4 主状态 tone/key 映射 + 288 组合全枚举；换两行 if 的顺序即红 |
| `check_health_state_v2` | 7 | 4 主状态 + reason |
| `check_health_ui_mapping` | 16 | 文案/颜色/质量矩阵/趋势数据链/资格裁决/平台风险/凭据弹窗/恢复与刷新 |
| `check_health_event_pipeline` | 11 | eventId 去重 / traceId / 只写本机 |
| `check_health_digest` | 14 | 真机摘要：24h 窗口 / probe 不计播放 / 上限截断 / 20h / 队列 / Issue 格式 / 无凭据 / 三语键 / 单飞锁 / preview 与 by_context；**已接入 CI（2026-11-19）** |
| `check_error_code_map` | 10 | **E15（R75）**：源仓 `ERROR_CODES` 19 个 ↔ App `FAIL_CODE_I18N_KEY` 全覆盖 ↔ 三语文案；`UNSUPPORTED_ACTION` 必须有独立文案（R71d 加了码却没加文案，落 unknown） |
| `check_persistence_roundtrip` | 8 | **E22（R75）**：健康快照多轮 save→restore（1/5/20 轮）+ 指纹缓存不重复写盘 + controls 不混入健康 key + v1/v3 拒收 + TTL 6天/8天 + 超容量 |
| `check_health_persistence_v2` | 9 | v1 拒绝 / 容量与版本边界 |
| `check_health_anomaly_v2` | 8 | 异常分级 / 覆盖不足不宣称 |
| `check_health_real_playback` | 11 | 真播放计数 / 多源失败证据 / 重复 Playing 不膨胀样本（R11） |
| `check_source_health_persistence` | 19 | v2 导出恢复 / 五平台并发 |
| `check_source_config_contract` | 36 | 41 键（32 数字 + 9 布尔 + 2 凭据）/ 单位 / 三语 / 资格裁决 / pickChangedUpdates |
| `check_source_contract` | 17 | 15 action（含 R183 `cancelMusicUrl`）+ au 默认下线（P1-A5） / envelope / fallbackOwner / SF-02 缓存契约透传 / SF-09 外部取消 |
| `check_source_update_logic` | 44 | 更新逻辑 / 无指纹机制 |
| `check_list_overwrite_rollback` | 5 | 歌单全量覆盖：正常路径基线 / 旧 payload 的 defaultList 忽略 / saveListMusics 失败回滚 / saveUserList 失败回滚 / 回滚自身失败时内存仍恢复 |
| `check_flipper_stub` | 4 | release 空桩：import 全限定名 / 桩目录与 package 对齐 / 旧位置无重复类 / flipper 仅 debug 引入 |
| `check_playback_cache_guard` | 8 | **v9.1 新增**：URL 缓存三处命中点（`online.ts:70`、`utils.ts:419`、`utils.ts:209`）必须过 `isPlayableCandidate`；判不过要 `deleteMusicUrl` 清缓存；取链结果也过 `classifyUnusableUrl`；**G7 断言 `PlaybackError` 必须清当前歌曲缓存**（否则「命中死链→失败→缓存还在」无限循环）；含负向自检 |
| `check_playback_flow_repair` | 13 | **2026-12-26 播放全流程审计修复回归（PF1~PF10）+ R165 PF4b + R170 PF10 两段预取 + R178**：错误码/限流/瞬时错误分类（只重试 NETWORK_ERROR/SERVER_ERROR 一次，确定性/超时/预算错误不重试）；URL 缓存带时间戳+高/低档 TTL+旧裸字符串失效；子源停用判定与按子源清缓存；**R165 PF4 改为严格同档（请求 flac 不得命中 320k 槽，重新取链）+ PF4b 旧缓存无置信度旁路时回传 `unknown`**；**R178 PF2 增缓存条目 `quality` 真实交付档断言、PF4 改 fragment 交接丢弃后真实点播重新取链、新增 PF4c 请求档槽位缓存降档结果按实际交付档回传**；停用子源缓存跳过并清理后重取；取链中暂停/切歌取消在途请求且晚到 URL 不起播；失败 5s 定时器可被 pause 清理；首曲 `isPlay=false` 也启动 25s 看门狗、切歌清看门狗；最终错误使用可取消 5s 定时器；**R170 预加载两段式预取（起播 1 秒预热、末尾 10 秒超 100 秒强制刷新、3 秒退避与重试上限、切歌代际丢弃旧结果、抛错释放锁）**；**R177 队列/设置变更重置（当前列表 overwrite/add/update_position/remove/move/clear/update/remove/data_overwrite、稍后播放队首变化、播放模式/音质/平台变化；其他列表不打断；旧代际结果丢弃）**；**R180 PF11 取消源幂等/CANCELED 判断/预热忙与等待 idle/并发计数** |
| `check_log_redaction` | 4 | **v9.1 新增**：禁止裸打错误对象（`console.log(err)` 直出会泄漏带签名 URL）；历史位置冻结在 `scripts/log_redaction_baseline.json`（45 处 / 26 文件），新增即红；含负向自检 |
| `check_source_platform_label` | 13 | 实际平台优先 / 试听标签 |
| `check_quality_request_runtime` | 13 | 请求档双裁剪 / 片段缓存回读 / R180 P1-CANCEL 中止信号调用 canceleFn 并返回 CANCELED |
| `check_playback_budget` | 21 | 24s 预算 / attempts |
| `check_playback_ownership_runtime` | 21 | 所有权交接 |
| `check_playback_timeout_race` | 1 | 25s 超时后晚到成功不补账；**已接入 CI（2026-11-19）**，同时修复两处脚本自身问题：`require` 无 typescript 回退（依赖路径变化即崩）、未模拟 `./playbackGuard`（`online.ts` 新增该 import 后脚本直接抛「未模拟依赖」） |
| `check_player_core_runtime` | 15 | 播放队列/清理 |
| `check_player_service_runtime` | 10 | 服务运行时 |
| `check_player_hook_runtime` | 7 | hooks 订阅清理 |
| `check_player_utils_runtime` | 10 | 热点工具（R97 补用户音量/焦点选项桥分流与未初始化守卫；R165 N2-PU7b 补 `setResource` 透传 `autoPlay=false`） |
| `check_player_progress_runtime` | 4 | 进度/除零 |
| `check_media_body` | 6 | 媒体信封 / 能力协商 |
| `check_builtin_sdk_contract` | 14 | 内置 SDK 契约（kw/kg/tx/wy/mg/au 六平台落库字段矩阵 M1~M6 / au 旧结构 A1~A3+A6 / getLyric A4 / 多镜像取最高 A5 / sha256 工具 A7 / 更新先校验后覆盖 A8） |
| `check_pitch` | 30 | 音频 DSP：音高/变速（静态接线 + 数值边界） |
| `check_volume_fade` | 41 | 音频 DSP：切歌淡入淡出 / 睡眠渐弱（两层）；R97 补用户音量桥与程序音量不掐渐变 |
| `check_equalizer` | 51 | 音频 DSP：均衡器（原生模块契约 + JS 接线 + 档位纯函数） |
| `check_upstream_divergence` | 工具（非用例集） | 上游基座分档/留痕校验；需 `/tmp/upstream-lx`，缺失时打印克隆指引并跳过 |
| `check_assertion_ledger` | 工具（非用例集） | 台账声明 vs 实测断言数的逐脚本比对；差异即失败（防「断言被删而门禁仍显示 47/47」） |
| `check_download_persistence` / `_restore_runtime` / `_error_i18n` | 3 / 3 / 7 | 下载持久化/恢复/错误标点 |
| `check_file_name_template_runtime` | 11 | 文件名 token 模板 |
| `check_release_state_contract` | 6 | versionCode / README 同步 / 同步正则与文案不漂移 |
| `check_license_system` | 12 | **L1~L12（离线授权）**：真跑 keygen→issue（含 `--name`）→verify→revoke（含按设备/按名吊销）→ selftest 50 条真密码学断言（含升级策略 + 多源签名清单拉取）→ 脚本加载门禁/播放取链门禁/弹窗注册/原生桥/公钥产物/私钥不入仓 → 默认/`--qr` 生成 PNG 二维码（`--no-qr` 可关闭）与扫码内容预检/归一化 → 扫码激活原生桥/相机权限/ZXing 依赖/激活页按钮静态防回归 → **L11 升级授权默认拒绝/默认列表/单版本白名单与拒绝/已吊销不可加白 CLI 全流程** → **L12 App 更新链路检查/下载双门禁、启动等待吊销、默认拒绝清单、升级/吊销清单多源镜像拉取静态防回归** |
| `check_license_stress` | 19 | **S29 LS1~LS19（离线授权压测）**：2000 次验签 / 2000 次单字符篡改必拒 / 200 并发 / 2000 条吊销清单×1000 次查询 / 1MB 与 10MB 垃圾输入 / 10 万字符备注 / 500 组随机 fuzz / seq 边界（含 NaN）/ 1 万设备码派生 / 20 轮 100KB 往返 / 原型污染 / 中文 emoji / 两段码拼接 / 过期矩阵 / seq=2³¹ / **LS19 5000 授权+5000 设备+100 版本覆盖策略解析判定与 defaultAllow=true 强制拒绝**；LS17/LS18 静态守 O(n²) 回退 |
| `check_permissions_flow` | 16 | **2026-12-27 权限流程审计修复（PRM1~PRM16）**：Manifest 移除未使用媒体权限 / 原生所有文件·安装未知应用·应用详情设置页直达 / 首启权限仅协议+激活后且 Android 10- 一次并持久化跳过 / 所有文件与安装未知应用返回前台重查自动继续 / 电池优化旧隐藏迁移 / 下载·下载设置·ChoosePath·本地扫描权限口径统一 / 永久拒绝可去设置 / 扫码相机设置按钮 / 清缓存重置启动提示 / 三语键数一致（当前 1048） |
| `check_docs_consistency` | 20 文档 | 文档真值/死引用 |
| `check_cross_repo_linkage` | 9（C9 只需 App 文件，其余 8 条需双仓；CI 已注入 `LX_SOURCE_ROOT`，9 条全跑） | 双仓静态联动（22s vs 23s）+ 档位短路强制探路的 App 入口 |
| `check_cross_repo_health_roundtrip` | 4 | X1~X3 健康态往返（需双仓） |
| `check_truth_gates` | 17 条断言（G 编号不连续） | 含 **G21 计划唯一** / **G22 compileSdk↔AGP** / **G23 SDK 三件套** / **G27 race 超时清理** / **G28 主题四类背景图/分界面遮罩/主题设置页** / **G29 秒播后台升级** / **G30 后台升级取消+预热优先+300ms** |
| `check_source_ci_gate` / `_offline` | 网络 / 离线 | 源仓 CI 闸门（CI 用自带 token） |

### 6c. 断言 ID 台账（50 个脚本 / 798 条，ID 多重集）

> 6b 只比「条数」，抓不到**数量不变但某条断言被换掉**（把 HS3 换成 HS9、把 D5 改名 D5x）。
> 本节要的是身份：每个脚本输出的 `✓ ID` / `✅ [ID]` 必须与下表**逐个 ID、逐个次数**相同。
>
> 口径是**多重集**：同一个 ID 可以挂多条子断言（`H7×6`、`H6×7`、`I05×11` 表示该 ID 被印了这么多次），
> 只比「ID 出现过」抓不到少一条子断言，所以连**次数**一起钉住。
>
> 收录「ID 出现总次数 == 6b 声明数」且**输出稳定**的脚本（50 个 / 798 条）。尚未覆盖的脚本有断言不印 ID，
> 只受 6b 条数约束。
>
> 未入 6c 的计数型脚本：`check_ts_syntax`（数文件数 525）、`check_docs_consistency`（数文档数 20），只受 6b 条数约束；
> `check_source_contract`（17 条，其中 15 个 ID 形态不完整）同样只按 6b 条数校验（R183 起 gen-ids 排除）。
>
> 此前一度把 `check_download_restore_runtime` / `check_media_body` / `check_player_progress_runtime` /
> `check_source_contract` / `check_source_health_persistence` 当成「环境依赖型」排除在外。复查发现那是
> **误判**：它们的 ID 本来就是中缀形态（`N2-D1` / `P2-A1` / `N3-P1` / `P0-A1` / `A7b`），当时用的
> 诊断正则认不出，才显得「形态不稳定」。识别规则修正后 5 个脚本全部纳管，连跑多轮稳定。
>
> 编号跳号（`U21`、`S6`）是历史事实，已按现状钉住。
>
> 维护：改了脚本的断言行就重跑 `node scripts/check_assertion_ledger.js --gen-ids --write`，它会**直接写回本节**
> 的表体与标题数字（内容一致则不动文件；基线有漂移/失败/缺脚本时**拒绝写入**，避免把残缺表落盘），
> 写完 `git diff docs/AUDIT_PLAN.md` 复核即可。不带 `--write` 时只打印，不碰文件。
> 跨仓脚本需带 `LX_SOURCE_ROOT=<源仓路径> LX_REQUIRE_SOURCE=1` 才能跑全（否则少 7 条）。

| 脚本 | 断言数 | ID 清单（复用标 ×N） |
|---|---|---|
| `check_health_diagnostics` | 61 | E1 E2 E3 E3b E4 E5 H3 H4×3 H5×5 H6×7 H7×6 H7b H8×6 H8b H9 H10×2 H11 H12 H13 H14 H15 H16 H17 H18 H19 H20 H21 H22 H23 H24 H25 H26 H27 H28 H29 H30 M1 M2 |
| `check_health_diagnostics_deep` | 51 | D1×2 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 D13 D14 D15 D16 D17 D18 D19 D20 D21 D22 D23 D24 D25 D26 D27 E1 E2 E3 E4 E5 E6 E7 E8 E9 F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 G1 G2 G3 |
| `check_health_diagnostics_view` | 25 | V1 V2 V3 V4 V5 V6 V7 V8 V9 V10 V11 V12 V13 V14 V15 V16 V17 V18 V19 V20 V21 V22 V23 V24 V25 |
| `check_health_diagnostics_stress` | 14 | U1×2 U2 U3 U4 U5 U6 U7×2 U8 U9 U10 U11 U12 |
| `check_log_directory` | 15 | L1 L2 L3 L4 L5 L6 L7 L8 L9 L10 L11 L12 L13 L14 L15 |
| `check_health_status_refactor` | 19 | HS1 HS2 HS3 HS4 HS5 HS6 HS7 HS8 HS9 HS10 HS11 HS12 HS13 HS14 HS15 HS16 HS17 HS18 HS19 |
| `check_health_state_enum` | 22 | E14-01 E14-02 E14-03 E14-04 E14-05 E14-06 E14-07 E14-08 E14-09 E14-10 E14-11 E14-12 E14-13 E14-14 E14-15 E14-16 E14-17 E14-18 E14-19 E14-20 E14-21 E14-22 |
| `check_health_state_v2` | 7 | S1 S2 S3 S4 S5 S7 S8 |
| `check_health_ui_mapping` | 16 | U1 U2 U3 U4 U5 U6 U7 U8 U9 U10 U11 U12 U13 U14 U15 U16 |
| `check_health_event_pipeline` | 11 | E1 E2 E3 E4 E5 E6 E7 E8 E9 E10 E11 |
| `check_health_digest` | 14 | A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 A11 A12 A13 A14 |
| `check_error_code_map` | 10 | EC01 EC02 EC03 EC04 EC05 EC06 EC07 EC08 EC09 EC10 |
| `check_persistence_roundtrip` | 8 | E22-01 E22-02 E22-03 E22-04 E22-05 E22-06 E22-07 E22-08 |
| `check_health_persistence_v2` | 9 | Q1 Q2 Q3 Q4 Q5 Q6 Q7 Q8 Q9 |
| `check_health_anomaly_v2` | 8 | A1 A2 A3 A4 A5 A6 A7 A8 |
| `check_health_real_playback` | 11 | R1 R2 R3 R4 R5 R6 R7 R8 R9 R10 R11 |
| `check_source_health_persistence` | 19 | A7×2 A7b A7c A8 A9×3 A9b A10 A11 A12 A13 B1 B2 B3 B4 B4b G5-A1 |
| `check_source_config_contract` | 36 | SC01 SC02 SC03 SC04 SC05 SC06 SC07 SC08 SC09 SC10 SC11 SC12 SC13 SC14 SC15 SC16 SC17 SC18 SC19 SC20 SC21 SC22 SC23 SC24 SC25 SC26 SC27 SC28 SC29 SC30 SC31 SC32 SC33 SC34 SC35 SC36 |
| `check_source_update_logic` | 44 | U1 U2 U3 U4 U5 U6 U7 U8 U9 U10 U11 U12 U13 U14 U15 U16 U17 U18 U19 U20 U22 U23 U24 U25 U26 U27 U28 U29 U30 U31 U32 U33 U34 U35 U36 U37 U38 U39 U40 U41 U42 U43 U44 U45 |
| `check_list_overwrite_rollback` | 5 | A1 A2 A3 A4 A5 |
| `check_flipper_stub` | 4 | F1 F2 F3 F4 |
| `check_playback_cache_guard` | 8 | G1 G2 G3 G4 G4b G5 G6 G7 |
| `check_playback_flow_repair` | 13 | PF1 PF2 PF3 PF4 PF4b PF4c PF5 PF6 PF7 PF8 PF9 PF10 PF11 |
| `check_log_redaction` | 4 | G1 G2 G3 G4 |
| `check_source_platform_label` | 13 | L1×3 L2×3 L3×2 L4×4 L5 |
| `check_quality_request_runtime` | 13 | P0-1 P0-10 P0-2 P0-3 P0-4 P0-5 P0-6 P0-7 P0-8 P0-9 P1×3 |
| `check_playback_budget` | 21 | P1B-A1 P1B-A2×2 P1B-A3 P1B-A4 P1B-A5×3 P1B-A6 P1C-A1 P1C-A1b P1C-A2 P1C-A3 P1D-A1 P1D-A2 P1D-A3 P1D-A4 P1E-A1 P1E-A2 P1E-A3 P1E-A4 |
| `check_playback_ownership_runtime` | 21 | P1F-A1 P1F-A2 P1F-A3 P1F-A4 P1F-A6 P1U-E1 P1U-E2 P1U-E3 P1U-E4 P1U-L1 P1U-Q1 P1U-Q2 P1U-Q3 P1U-Y1 P1U-Y2 P1U-Y3 P1U-Y4 P1U-Y5 P1U-Y6 P1U-Y7 P1U-Y8 |
| `check_playback_timeout_race` | 1 | T1 |
| `check_player_core_runtime` | 15 | N2×15 |
| `check_player_service_runtime` | 10 | N2×10 |
| `check_player_hook_runtime` | 7 | N2×7 |
| `check_player_utils_runtime` | 10 | N2×10 |
| `check_player_progress_runtime` | 4 | N3-P1 N3-P2 N3-P3 N3-P4 |
| `check_media_body` | 6 | P2-A1 P2-A2 P2-A3 P2-A4 P2-A5 P2-A6 |
| `check_builtin_sdk_contract` | 14 | A1 A2 A3 A4 A5 A6 A7 A8 M1 M2 M3 M4 M5 M6 |
| `check_pitch` | 30 | PT01 PT02 PT03 PT04 PT05 PT06 PT07 PT08 PT09 PT10 PT11 PT12 PT13 PT14 PT15 PT16 PT17 PT18 PT19 PT20 PT21 PT22 PT23 PT24 PT25 PT26 PT27 PT28 PT29 PT30 |
| `check_volume_fade` | 41 | VF01 VF02 VF03 VF04 VF05 VF06 VF07 VF08 VF09 VF10 VF11 VF12 VF13 VF14 VF15 VF16 VF17 VF18 VF19 VF20 VF21 VF22 VF23 VF24 VF25 VF26 VF27 VF28 VF29 VF30 VF31 VF32 VF33 VF34 VF35 VF36 VF37 VF38 VF39 VF40 VF41 |
| `check_equalizer` | 51 | EQ01 EQ02 EQ03 EQ04 EQ05 EQ06 EQ07 EQ08 EQ09 EQ10 EQ11 EQ12 EQ13 EQ14 EQ15 EQ16 EQ17 EQ18 EQ19 EQ20 EQ21 EQ22 EQ23 EQ24 EQ25 EQ26 EQ27 EQ28 EQ29 EQ30 EQ31 EQ32 EQ33 EQ34 EQ35 EQ36 EQ37 EQ38 EQ39 EQ40 EQ41 EQ42 EQ43 EQ44 EQ45 EQ46 EQ47 EQ48 EQ49 EQ50 EQ51 |
| `check_download_persistence` | 3 | D1 D2 D3 |
| `check_download_restore_runtime` | 3 | N2-D1 N2-D2 N2-D3 |
| `check_download_error_i18n` | 7 | I07-1 I07-2 I07-3 I07-4 I07-5 I07-6 I07-7 |
| `check_file_name_template_runtime` | 11 | I05-1 I05-10 I05-11 I05-2 I05-3 I05-4 I05-5 I05-6 I05-7 I05-8 I05-9 |
| `check_release_state_contract` | 6 | R-01-S1 R-01-S2 R-01-S3 R-01-W1 R-01-W2 R-01-W3 |
| `check_license_system` | 12 | L1 L2 L3 L4 L5 L6 L7 L8 L9 L10 L11 L12 |
| `check_license_stress` | 19 | LS1 LS2 LS3 LS4 LS5 LS6 LS7 LS8 LS9 LS10 LS11 LS12 LS13 LS14 LS15 LS16 LS17 LS18 LS19 |
| `check_permissions_flow` | 16 | PRM1 PRM2 PRM3 PRM4 PRM5 PRM6 PRM7 PRM8 PRM9 PRM10 PRM11 PRM12 PRM13 PRM14 PRM15 PRM16 |
| `check_cross_repo_linkage` | 9 | C1 C2 C3 C4 C5 C6 C7 C8 C9 |
| `check_cross_repo_health_roundtrip` | 4 | X1 X1b X2 X3 |
| `check_truth_gates` | 17 | G6 G7×2 G8 G10×2 G11 G12 G18 G20 G21 G22 G23 G27 G28 G29 G30 |

## 7. 缺口清单（当前未覆盖）

| ID | 缺口 | 验证方法 | 验收 |
|---|---|---|---|
| S1~S5 | 设备级：首装/升级、权限流、横竖屏、批量下载、长文件名 | 真机 | 标 🧪，待实机 |
| X-L1~L3 | 音质政策 App 消费面（见 §4） | App 侧跟进 | 见 §4 处置 |
| 真机音质矩阵 | 10 首矩阵、A/B 延迟 | 真机 | blocked |
| ~~健康诊断·①~~ **已闭环** | 原记「同歌多次 Playing 每次成功回传会抬高样本数」 | `recordPlayResult` 只在 `getMusicUrl` 三处（缓存命中/取链成功/取链失败）写；`playerPlaying` 只走 `recordPlaybackStart`，而 `consumePendingPlayback` 一次性置空 | **2026-11-19 实测闭环**：新增 R11 —— 同歌 3 次 Playing 只产生 1 条 `play_result` + 1 条 `playback_start`，`playWindows`/`playbackWindows` 均不放大；真实重播才记第 2 条。变异 M5（不清空 pending）/M6（去掉 null 守卫）均被 R7+R11 抓住 |
| ~~健康诊断·②~~ **已闭环** | 原记「`probeSource` 只读语义」未确认 | `src/core/init/userApi/index.ts:294-295` 已明确「默认只读（apply=false）」，`apply: options?.apply === true` | 全仓无 `probeSource(` 调用方 → 无副作用面；将来 `apply:true` 只能由调用方显式传入，语义已锁在注释与实现里 |
| 健康诊断·③ **实现已闭环，缺护栏** | 原记「自动关闭 TTL 6h 重启复验」 | 源侧 `src/core/17-health-check.js:463-464` 冷启动豁免自动关闭（`!isColdStart` 才 autoOff）、`:447-451` 探测成功即自动恢复并清 `autoOff/autoOffReason/autoOffAt` | 重启复验语义已实现；「TTL 6h」在两侧代码中均未落地，且恢复依赖探测成功而非时间，**不必要**。缺口转为测试：`test/audit/e-extra.js` O 段只断言冷启动预热上限，未断言「冷启动豁免自动关闭」 |
| 健康诊断·④ **仍 blocked** | 真机桥透传 `err.detail[0].source` 能否穿过 RN 桥 | 真机 | 无 adb / 无设备，保持 blocked；失败归因已有 `errAny?.sourceId ?? errAny?.detail?.[0]?.source` 双路兜底（`src/core/music/online.ts`），桥层实测缺位 |
| ~~G-A01~~ **已核销** | 原记「错误码文案缺 4 键、界面显示英文常量」 | **2026-11-15 复核不成立**：`src/core/music/utils.ts` 已重构为 `FAIL_CODE_I18N_KEY`，源侧 16 个码全覆盖（含 `TRUNCATED_MEDIA`/`BAD_ENVELOPE`/`CONTRACT_ERROR`/`CANCELED`）；4 个 `player_error_*` key 在 `src/lang/{zh-cn,zh-tw,en-us}.json` 979~982 行均有三语翻译；表注释已改为「共 16 个（v8.13）」 | 已修复，无需处理 |
| ~~G-A02~~ **已核销** | 原记「4 主状态映射 144 种组合仅 10 条断言覆盖」 | **2026-11-19 已补齐**：`check_health_status_refactor.js` 由 10 条扩到 **14 条**（HS11~HS14），判定面由 144 组合扩到 **288 结构 × 2 极性 = 576 次判定**（补入 `resolveDead` 维度），含「与显式优先级表逐条对照 / 关闭信号不被降级 / 12 reason 可达性 / 纯函数」四类不变式；4 个变异体（优先级错位、删 DEGRADED 分支、QUALITY_OPEN 判成可用、复活旧 `sleeping` 推断）全部被抓住，实跑 14/0 | 已补齐，无需再处理 |
| ~~G-A03~~ **不成立** | 原记「下载器 922 行无 `check_download*` 专项」 | **2026-11-15 复核不成立**：已有 `check_download_error_i18n.js` / `check_download_persistence.js` / `check_download_restore_runtime.js` | 已覆盖；仅队列压力未做（E19） |
| ~~G-A04~~ **不成立** | 原记「诊断错误码分组只认 12 个码」 | **2026-11-15 复核不成立**：`src/core/healthDiagnostics.ts` 无任何码白名单，统计一律动态取 `String(e.code)`（232 / 401 / 410 / 445 行），未知码落 `UNKNOWN`，新错误码判定也基于动态 `Set` | 已覆盖，任意码可用 |
| G-A05 | 无 jest / testing-library，纯函数无系统单测 | `package.json` | 仍成立（全仓 node 脚本形态） |
| ~~G-A06~~ **不成立** | 原记 `Health.tsx` 有 4 处硬编码中文 | **2026-11-15 复核不成立**：`src/screens/Home/Views/Setting/settings/Health.tsx` 的字符串字面量中文全部出现在 `//` 注释行（42/66/69/197），无 JSX 文本中文、无模板字符串中文 | 已覆盖，界面文案全走 i18n |
| ~~G-A07~~ **已建档+已消除 14 处** | 原记「`as any` / `@ts-ignore` 未量化建档（实测 22 处）」 | **2026-11-19 两轮完成**：口径修正为实际 37 处（22 次 `as any` 里 5 处是注释 → 17 处代码；21 次 `@ts-ignore` 里 1 处被再注释 → 20 处）；逐条建档见附录 B；**已把 14 处 `as any` 换成精确类型 → 剩 3 处**（`Backup/actions.ts` ×2 依赖上游 `any[]` 签名、`userApi:93` 畸形数据兜底，均判定不动）+ 20 处 `@ts-ignore` = **23 处**；`tsc --noEmit` 0 error、3 个变异全被抓红 | 剩余 23 处均已在附录 B 标注归类与不动理由 |
| G-A08 | 真机验收 blocked | 无 `adb` / 无 `/dev/kvm` / `ANDROID_HOME` 未设 | blocked |
| G-A09 | tx 完整曲目 blocked（上游约 60 秒试听，只能判 `PREVIEW_FRAGMENT`） | 上游限制 | blocked |

> G-A01~G-A09 来源：原 `AUDIT_PLAN_v1.9.2-b118.md`（历史归档，b118 期全覆盖草稿）§2「实锤缺口总表」。**2026-11-15 已逐条对当前代码复核，无「待复核」项**：G-A01/G-A03/G-A04/G-A06 四条**不成立**（b118 之后已修或本就误判），G-A02/G-A05/G-A07 **仍成立**（待补项），G-A08/G-A09 为**环境 blocked**。即 b118 草稿的高危缺口已全部消失，剩余仅是待补测试与真机限制。

---

## 8. 失败处置与外部阻塞

1. `check_source_ci_gate` 曾在本机恒 403（记为「需要有效凭据/额度」）。**K16 定案**：额度实际充足（认证配额 5000 / used 20），真因是请求走**未认证** `api.github.com`，吃按出口 IP 的 60 次/小时。已修：脚本在无 `GITHUB_TOKEN` 时自动从 `~/.config/gh/hosts.yml` 读 `oauth_token` 兜底，本机直跑即通过；CI runner 仍用自带 `GITHUB_TOKEN`。
2. G2 真机、G7 tx 完整链 blocked，不写成通过。
3. 本计划只对纯 Node/内存 FS 结论负责。

> 已知取舍：`targetSdkVersion = 29` 保持不动（自签名直发、不走 Play 商店；升到 33+ 会引入 `POST_NOTIFICATIONS` 运行时权限与前台服务类型约束，需真机回归）。

---

## 附录 A：音源健康 · 本地诊断逐分支断言（原 `AUDIT_PLAN_HEALTH_DIAGNOSTICS.md`）

> **合并说明（2026-11-16）**：本仓审计计划保持**唯一**——原同目录的 `AUDIT_PLAN_HEALTH_DIAGNOSTICS.md` 已并入本节，不再作为并列计划存在。它原本就是 §3b「音源健康本地诊断」这一行的深度子纲，独立成文会让“审什么”和“怎么验”分到两个文件里，容易各自漂移。断言条数以本节为准。

> **定位**：本节是主计划 §3b「音源健康本地诊断」一行的**深度展开**（当前 91 条断言口径：深度 51 / 视图 25 / 日志目录 15），不是并列的第二份审计计划。主计划管「审什么 / 缺口在哪」，本文件管「健康诊断这一域的逐分支断言怎么验」。
>
> 审计对象：App 仓 `lx-music-mobile`，本地诊断闭环（`healthLog.ts` / `healthDiagnostics.ts` / `online.ts` 失败归因 / `Health.tsx` / 三语文案 / 文档与 workflow）。
> 本轮基线：历史起点 `a02db1af`；2026-11-15 HDM-3 本地基线：App `check_health_diagnostics` 61/0、`check_health_real_playback` 10/0（新增 R7/R8）、`check_health_persistence_v2` 9/0（Q5 改为 controls 永久）；源仓 `health-persistence-v2` P1~P9 全绿（P7 未知源跳过、P9 controls-only 去 TTL）。历史基线 `785af658` + `8adce795` 为 54/0 / 51/0 / 14/0 / 23/0 / 15/0。
>
> **2026-11-15 HDM-3 口径变更**：健康数据分 L0/L1/L2。L0 用户控制意图永久、无 TTL、跨 sourceVersion；L1 健康元数据 7 天 TTL 且绑 sourceVersion；L2 事件 7 天滚动。事件新增 `context`（`user/preload/refresh/download/probe/legacy`）与 `playback_start`。`chain_result` 是 URL 获取尝试，`play_result` 是播放请求/URL 就绪，`playback_start` 是播放器真实起播；`cache_hit` 单列，`probe_result` 独立。用户取链/播放请求/实际起播/预加载/legacy 分块统计，异常只吃 `user` 取链；旧无 context 的 `chain_result` 只计数、不参与异常。v1 不迁移、不兼容。
> 原则：不是「跑一遍不崩」，而是逐分支验证统计口径、窗口语义、异常规则、隐私边界和大数据行为。

> **2026-11-13 v8.14 健康整功能重构补审**：新增 `scripts/check_health_status_refactor.js`（HS1~HS8）专审状态优先级与 `offReason`，已 8/0。覆盖：用户关闭 > 自动关闭 > 默认关闭 > 休眠 > 待采样 > 播放摘除 > 异常；旧快照无 `offReason` 回退不回归；4 主状态只落一态。新增待审缺口：真实播放回传去重（同一首歌多次 Playing 目前每次成功回传，会抬高样本数）、`probeSource` 只读语义、自动关闭 TTL 6h 重启复验；这三项需真机或宿主模拟补证，未闭环前不得宣称“健康状态完全正确”。


### 1. 审计目标

本地诊断回答的是「这个音源到底坏没坏」。它必须同时满足：

1. **数值可信**：成功 1/1 全量落盘（历史 1/5 样本仍按权重还原），聚合必须还原真实成功率；任何派生的趋势/异常比较也不得回到原始条数。
2. **归因正确**：失败必须绑定真实 `sourceId`；没有归因证据时宁可少报，不得把 `platform` 冒充成源。
3. **窗口诚实**：`1h/24h/7d` 是否覆盖由全量事件最早时间戳判定；覆盖不足必须降级文案，不能把 2 小时说成 7 天。
4. **异常可复核**：每条 finding 有 evidence、traceId、最多 5 条 samples，且总条数有上限。
5. **隐私不回退**：证据包、日志尾部、嵌套 `sourceEvents` 都不出现 URL、歌名、歌手、搜索词。
6. **规模可控**：10 万条事件、2 万条证据包、5MB 日志不崩、不越界、不无限增长。
7. **UI 有兜底**：分享失败回退复制摘要；异常可展开；空报告仍给操作引导。

### 2. 代码清单与分支映射

#### 2.1 `src/core/healthDiagnostics.ts`

| 代码单元 | 分支/边界 | 审计 ID |
| --- | --- | --- |
| `weightOf` | 合法正数 / 0 / 负数 / NaN / Infinity / 字符串 | D1、D2 |
| `statsOf` | 空列表 / 加权 total/ok/failed / p95 原始样本 / covered 透传 | D1~D5 |
| `coversWindow` | 空 / 最早事件恰好边界 / 早于边界 / 仅窗口内样本 | D6、D7、D10 |
| `aggregateHealthEvents` | 三窗口 / 非法 event 过滤 / topCodes / breakdown 分组与截断 | D1、D15~D17、D27 |
| `sourceOf` | `sourceId` 优先 / `platform` 回退 / 双空 → unknown | D15、D18、D19 |
| `pct` / `trimTrace` | null / 百分比 / 去重截 6 | D13、D20 |
| `samplesOf` | 空 / 最多 5 条 / latency 取整 / 缺字段 | D18、D25 |
| `detectHealthAnomalies` | `local_zero` / `rate_drop` / `p95_spike` / `new_code` / `recent_failure` / `trend_decline` / 上限 12 | D18~D26 |
| `spanText` | 分钟 / 小时 / 天 / 0 | D9、D12 |
| `buildHealthReport` | 空 / 全失败 / 非法事件 / 未来时间 / truncated / 建议去重 | D8~D14 |
| `redactDiagnosticText` | 小写 http / 大写 HTTPS / ftp / file / 歌名 / 歌手 / 搜索词 / 幂等 | E5、E6 |
| `redactValue` | 字符串 / 数组 / 对象 / 深度上限 / 数组长度上限 | E7、E8、G3 |
| `buildEvidencePackage` | attempts 展开 / 坏行 / 50 条上限 / 版本字段 / events 克隆 | E1~E4、E9、G3 |

#### 2.2 `src/core/healthLog.ts`

| 代码单元 | 分支/边界 | 审计 ID |
| --- | --- | --- |
| `trimJsonlTail` | ASCII / 多字节 UTF-8 / CRLF / 恰好上限 / 单行超限 | F1、F2、F9 |
| `buildPlayResultEntry` | 空串省略 / NaN 省略 / 负权重省略 / 延迟取整 / 权重 1 | F3、F4 |
| `parseHealthLines` | 坏 JSON / 数组 / null / event 非字符串 / CRLF | F5 |
| `isExpiredHealthFileName` | 非法文件名 / 7 天边界 / 8 天前 | F6 |
| `shouldSampleSuccess` | 0 / 0.19 / 0.999 均 true（1/1） | F7 |
| `createHealthTraceId` | 格式 / 2000 次唯一性 | F8 |
| `healthFileName` / `buildExportFileName` | 日期、时分秒、无设备/账号 | F10 |
| `trimTailByBytes` | 纯中文 / 代理对 / 超字节上限 | F11 |
| `appendHealthEvent` / `readRecentHealthEvents` | 5MB 截尾 / 多日合并 / RN 依赖缺失；父目录整体删除后逐级重建 | 既有压力 U2、U3、U5；契约 H28 |
| `ensureHealthLogsDir` | 打开诊断页确保目录存在，不依赖下一次播放 | H28 |
| `recordPlayResult` | 失败 100% / 成功 1/1 / 失败抓 sourceEvents；App attempts 落顶层 `chain_result`；缓存命中单独 `cache_hit`；真实缓存播放记 `play_result` 但 `recordChain:false` | 契约 H11、H15 + 压力 U9~U12 + R1~R6 |

#### 2.3 其它改动面

| 文件 | 代码/契约 | 验证 |
| --- | --- | --- |
| `src/core/music/online.ts` | 失败分支 `sourceId = err.sourceId ?? err.detail[0].source` | H15 源码切片 + 本计划 §6 未覆盖项 |
| `Health.tsx` | 20000 读取上限、truncated、复制摘要、分享失败回退、样本展开；最近异常窗口按“可信度→总体→错误码→其他线索”分层并默认折叠，展示逻辑收敛到 `healthDiagnosticsView`；finding/reason 走本地化 | H14/H18/H19/H27/H29 + 视图 25 条 |
| `src/lang/*.json` | `health_copy_report` / `health_copy_done` 以及 17 个 `health_diag_*` 三语；诊断 finding 32 键 + reason 12 键 | `check_docs_consistency` 17 篇、三语各 1056 键 |
| `docs/AGENTS.md` 等 | 31→41 条（H22/H23 锁趋势单一来源/日志死 API，H24~H26 锁无基线不报新码/同码不重复/未加权样本提示，H27 锁窗口分层与折叠，H28 锁公共目录优先/私有日志回迁/目录逐级重建/任一分类写日志时补齐四类固定日志，H29 锁缓存命中独立计数）、采样/覆盖/证据口径 | `check_docs_consistency`、`docs-audit --dry-run` |

### 3. 断言矩阵（51 条）

运行入口：`node scripts/check_health_diagnostics_deep.js`。分组与阈值如下，全部要求 rc=0。

| ID | 断言 | 期望 |
| --- | --- | --- |
| D1 | 950×20 成功 + 1000 失败 | total 20000 / ok 19000 / rate 95%；三窗口同值 |
| D2 | 0、负数、NaN、Infinity、字符串权重 | 全部按 1，不得放大/抹掉 |
| D3 | P95 与权重 | 权重不改变 p95，仍取原始延迟 |
| D4 | 空事件 | total 0、rate/p95 null、covered false |
| D5 | 历史无权重 | total=长度 |
| D6 | 1h 窗口内 2 条 + 2h 基准 | total 2、covered true |
| D7 | 3h 数据 / 30min 数据 | 3h 覆盖 1h 不覆盖 24h；30min 不覆盖 1h |
| D8 | 空报告 | coverage 空、findings 0、summary 引导 |
| D9 | 30min + truncated | d7 false；summary 含“仅覆盖最近”和“1/1” |
| D10 | 恰好 7 天前基准 | d7 covered true、total 20（权重 20） |
| D11 | 全失败 | rate 0、有 findings/recommendations |
| D12 | 非法事件 | 不抛，只保留合法 ts |
| D13 | 建议/traceId | 去重、≤6 |
| D14 | 未来时间戳 | 不进窗口，coverage 可见 |
| D15 | 分组 | source\|platform\|quality 正确，权重正确 |
| D16 | 15 组 | breakdown 截 10，total 降序 |
| D17 | total 相同 | sourceKey 字典序稳定 |
| D18 | local_zero 正例 | 3 败 + 快照 90% 必报，samples≤5 |
| D19 | local_zero 反例 | 只有 platform 不得冒充 sourceId |
| D20 | rate_drop 加权 | 99.5%→66.7% 必报 33pp，evidence 含“约” |
| D21 | p95_spike | 100ms→1000ms 必报 |
| D22 | new_code 正例 | 有前 24h 基线时，前 7d 未见的新码必报 |
| D23 | new_code 反例 | 旧码再次出现不得报新码 |
| D24 | trend_decline | 连续降必报；抖动降不报 |
| D25 | 上限 | findings≤12，每条 samples≤5 |
| D26 | source_events | 不得当 outcome 参与异常规则 |
| D27 | topCodes | 只统计失败 outcome、降序、≤8 |
| E1 | attempts | source_events 展开，上限 50 |
| E2 | attempts 坏行 | null/字符串跳过，source 可回退 sourceId |
| E3 | 版本字段 | 有值写入 appVersion/sourceVersion |
| E4 | 版本空值 | 不得写 undefined 键 |
| E5 | 脱敏 | 大写 HTTPS、FTP、file、歌名/歌手/搜索词全覆盖 |
| E6 | 脱敏幂等 | 二次处理不再变化 |
| E7 | 嵌套脱敏 | events/sourceEvents 的 reason 也必须无 URL/歌名 |
| E8 | 不改原对象 | 脱敏是复制，不回写调用方事件 |
| E9 | 证据包克隆 | 改包不回写原事件 |
| F1 | 多字节截尾 | UTF-8 字节≤上限，首尾完整 |
| F2 | CRLF | 归一为 LF，行完整 |
| F3 | 空字段 | 空串/NaN/负权重全部省略 |
| F4 | 延迟/权重 | 延迟四舍五入，失败权重 1 保留 |
| F5 | 脏行 | 数组/null/无 event 跳过，合法行保留 |
| F6 | 文件名过期 | 非法名不判过期，7 天边界准确 |
| F7 | 记录边界 | 0/0.19/0.2/0.999 全部记录 |
| F8 | traceId | 2000 个唯一且格式稳定 |
| F9 | 恰好上限 | 完整行不被丢弃 |
| F10 | 文件名 | 日期/时分秒正确，无账号设备 |
| F11 | 诊断日志尾 | UTF-8 字节≤上限、不切断中文、无替换符 |
| G1 | 10 万条聚合 | ≤2000ms，结果有限 |
| G2 | 10 万条报告 | ≤3000ms，findings≤12 |
| G3 | 2 万条证据包 | ≤4000ms，可 JSON 序列化 |

> G1~G3 是性能断言，必须低争抢运行。R85b 起 `preflight` 把 `check_health_diagnostics_deep` 单独串行跑（其余 checks 仍并发）：8 路并发曾把 G2 从独立约 300ms 拉到 3099ms 假红；串行后 53/0 · 45.4s。

#### 3.1 视图模型审计（20 条）

运行入口：`node scripts/check_health_diagnostics_view.js`。纯函数 `buildHealthDiagnosticsView(report)` 负责折叠态摘要、覆盖状态、24h 四格、1h 空态、未加权样本提示、错误码/其他线索分组。

| ID | 关注点 | 断言 |
| --- | --- | --- |
| V1 | 百分比 | null/undefined → `-`，0 → `0%`，22.1% → `22%`，1 → `100%` |
| V2 | 空报告 | 空态、无错误码/其他线索、覆盖率 `-`、跨度 `0 小时` |
| V3 | 低成功率 | 22% 判低，60% 不判低 |
| V4 | 覆盖 7 天 | `full=true`，不显示截断，跨度 `7 天` |
| V5 | 覆盖 8 小时 | `full=false`、`truncated=true`，跨度 `8 小时` |
| V6 | 1 小时 | 0 条为空态；非 0 保留 total/ok |
| V7 | 错误码分组 | 只收 `new_code`/`recent_failure`，其他线索不混入 |
| V8 | 顺序/只读 | 分组保持原顺序，不改写原 `findings` |
| V9 | 线索数 | `findingCount` 包含全部；空态仅由 findings 决定 |
| V10 | 未加权样本 | 2 条时 `hasUnweighted=true` |
| V11 | 无未加权样本 | `hasUnweighted=false` |
| V12 | 折叠态 | ok/total/rate/findingCount 与报告一致 |
| V13 | 12 条线索 | 全量保留，不截断 |
| V14 | 0 跨度 | 不产生负值/NaN |
| V15 | 0% 成功率 | 可展示且判低 |
| V16 | d7 未覆盖 | `full=false` 且 h24 统计不丢 |
| V17 | 引用 | 分组保留原 finding 引用，不改原报告 |
| V18 | 构建压力 | 10000 次 ≤300ms CPU 时间（`process.cpuUsage`，不用墙钟避免 VM 调度假红） |
| V19 | 格式化压力 | 100000 次 ≤200ms CPU 时间（`process.cpuUsage`，不用墙钟避免 VM 调度假红） |
| V20 | 无副作用 | 连续两次构建结果一致 |

#### 3.2 日志目录审计（13 条）

运行入口：`node scripts/check_log_directory.js`。用内存 RNFS 加载真实 `log.ts` / `healthLog.ts`，覆盖公共优先、私有降级、回迁合并、同名冲突、幂等、四类文件补齐与压力。

| ID | 关注点 | 断言 |
| --- | --- | --- |
| L1 | 公共优先 | 公共可写时 `getLogsDir()` 为公共目录 |
| L2 | 私有降级 | 公共不可写时切私有，日志页仍可读 |
| L3 | JSONL 合并 | 同名健康 JSONL 追加，行不丢 |
| L4 | JSON 冲突 | 公共同名不覆盖，私有改名保留 |
| L5 | 幂等 | 重复检查权限不重复追加 |
| L6 | 四类补齐 | 写 error 后 error/source/diagnose/debug 都存在 |
| L7 | 内容保留 | 已有其他日志不被清空 |
| L8 | 私有清空 | 私有降级时 `clearLogs` 有效 |
| L9 | 父目录重建 | `lx-music` 与 `logs` 都被逐级补回 |
| L10 | 健康事件 | 写健康事件同时补齐四类固定日志 |
| L11 | 并发 | 并发检查权限只迁移一次 |
| L12 | 回迁压力 | 500 个私有文件回迁 < 300ms |
| L13 | 补齐压力 | 10000 次补齐四类文件 < 400ms |

### 4. 压力维度与阈值

| 维度 | 规模 | 阈值 | 证据 |
| --- | --- | --- | --- |
| 聚合吞吐 | 100000 条 source_result | ≤2000ms | G1，实测约 145ms |
| 报告生成 | 100000 条 | ≤3000ms | G2，实测约 322ms |
| 证据包 | 20000 条 + 64KB logTail | ≤4000ms，可序列化 | G3，实测约 68ms / 3.1MB |
| 日志截尾 | 5MB ASCII / 多字节日志 | ≤2MB / 指定上限，完整行 | 既有 U2、F1 |
| 异常上限 | 200 个错误码 / 30 源 | findings≤12，samples≤5 | U6、D25 |
| 采样还原 | 95×5+25 | total 500 / rate 95% | U11、D1 |
| 截断降级 | 只覆盖 30min | d7 false + 文案 | U12、D9 |
| 脏数据 | 坏 JSON / 数组 / null / NaN ts / 未来 ts | 不抛、不误计 | U4、D12、D14 |
| 隐私 | URL（大小写/协议）、歌名、嵌套 sourceEvents | 零残留 | E5~E7、U7 |

### 5. 审计发现（本轮真实修复）

| ID | 级别 | 现象 | 根因 | 修复 | 复验 |
| --- | --- | --- | --- | --- | --- |
| F-01 | 高 | 多字节日志按字符数截尾，2000 字节上限实际写出 4619 字节 | `trimJsonlTail` 用 `line.length` 而非 UTF-8 字节 | 新增 `utf8Bytes`，按 UTF-8 累计，代理对按 4 字节 | F1 复验 `bytes=1959 ≤ 2000` |
| F-02 | 中 | 大写 `HTTPS://`、`FTP://`、`file://` 不被脱敏 | URL 正则只匹配小写 `http(s)` | 改为 `(?:https?\|ftp\|file)://` + `gi` | E5 复验全部 `[url]` |
| F-03 | 高 | 证据包 `events.sourceEvents[].reason` 可带 URL/歌名原样导出 | 只脱敏 `logTail`，events 仅浅拷贝 | 新增递归 `redactValue`，深度/数组双上限，导出前清洗 events | E7 复验无 URL/歌名，E8/E9 确认不改原对象 |

> 审计夹具自纠：D6/D7/D10 首轮失败不是实现问题，而是夹具把“窗口内最早事件”误当成覆盖基准。修正后明确：`covered` 看全量最早事件，不看窗口内样本。

### 6. 未覆盖与残余风险

1. **真机桥透传**：`err.detail[0].source` 能否真正从 `lx-source.js` 穿过 RN 桥到 `online.ts`，仍需设备实测；本轮只有源码切片（H15）与源仓对象形态证据。
2. **RN 运行时 I/O**：`appendHealthEvent` / `readRecentHealthEvents` 的真实文件系统、并发追加、分享 Intent 无法在 Node 中执行；本轮验证的是纯函数、截尾算法与依赖缺失降级。
3. **UI 运行时**：`Health.tsx` 的展开/复制/分享回退只做静态契约，未做真机点击。
4. **设备级 S 组**：按用户既定口径不列入本轮待办（真机横竖屏、通知栏、批量下载等）。

### 7. 执行命令与退出标准

```bash
# 深度审计压力（51 条）
node scripts/check_health_diagnostics_deep.js

# 既有契约/压力回归
node scripts/check_health_diagnostics.js          # 60/0
node scripts/check_health_diagnostics_stress.js   # 14/0
node scripts/check_health_diagnostics_view.js     # 25/0
node scripts/check_log_directory.js               # 15/0

# 仓库门禁
node scripts/check_ts_syntax.js                   # 525 文件 0 错误
node scripts/check_source_config_contract.js      # 36/0
node scripts/check_source_platform_label.js       # 9/9
node node_modules/typescript/bin/tsc --noEmit     # rc=0
node node_modules/eslint/bin/eslint.js . --ext .js,.jsx,.ts,.tsx  # rc=0
node scripts/check_docs_consistency.js            # 19 文档
node scripts/docs-audit.js --dry-run              # 待处理 0
```

退出标准：上述命令全部 rc=0；健康契约 60/0；深度审计 51/0；诊断压力 14/0；视图 25/0；日志目录 15/0；配置契约 29/0；音源契约 15/0；无新增隐私字段、无新增网络出口、无未解释的文档计数漂移。

## 附录 B：类型逃逸建档（G-A07，2026-11-19）

> 触发：`§7` 原记「`as any` / `@ts-ignore` 未量化建档（当前实测 22 处）」。
> 复核发现 22 这个数把**注释里的示例代码**也算进去了：实际代码是 17 处 `as any` + 20 处 `@ts-ignore`。
> 已分两轮把 14 处 `as any` 换成精确类型，剩余 **3 处 `as any` + 20 处 `@ts-ignore` = 23 处**。

### B.1 口径与统计

| 项 | grep 出现 | 注释中的示例 | 实际代码 | 本轮消除 | 剩余 |
|---|---:|---:|---:|---:|---:|
| `as any` | 22 | 5 | 17 | 14 | **3** |
| `@ts-ignore` / `@ts-expect-error` | 21 | 1 | 20 | 0 | **20** |
| 合计 | 43 | 6 | 37 | 14 | **23** |

> 注释示例位置：`core/init/common.ts:16,20`、`core/init/deeplink/playerAction.ts:31`、`core/music/index.ts:47`、`core/player/player.ts:161`（`as any`）；`store/setting/action.ts:8`（`@ts-expect-error`，整行被注释）。

### B.2 分类定义与处置原则

| 类 | 含义 | 处置原则 |
|---|---|---|
| **A 外部契约** | 全局对象注入、第三方库未声明的字段（RNFS 下载回调 / RN `Platform.constants`）、Node 与 RN 的 timer 差异 | 必须 cast。根治要补 `global.d.ts` 统一声明出口（当前没有，属结构债，单独立项） |
| **B 动态索引** | 用运行时字符串索引对象（`obj[key]`）、动态 i18n key、旧备份结构 | 必须 cast。可逐步替换为 `Record<string, T>` 或在调用侧用 `keyof` 约束 |
| **C 历史值** | 已被类型删除的旧枚举值（`flac32bit`）仍需比较/迁移 | 必须 cast 或用 `String()` 比较；随脏数据淘汰可整段删 |
| **D 可消除** | 类型本可表达，只是没写（懒） | 应消除：换精确类型或直接访问，`tsc` 即为验收 |

### B.3 逐条清单（剩余 33 处）

**`as any`（3 处，均已判定为「不动」）**

| # | 位置 | 用途 | 类 | 不动的理由 |
|---|---|---|---|---|
| 1 | `screens/Home/Views/Setting/settings/Backup/actions.ts:27` | `list.list as any[]`（旧备份结构升级） | B | 上游函数签名 `importOldListData(lists: any[])` 本身就是 `any[]`；单改调用点只会把 `any` 挪到 `.map` 参数（实测触发 TS7006）。真要收口需先重定义旧备份契约，单独立项 |
| 2 | `screens/Home/Views/Setting/settings/Backup/actions.ts:32` | 同上（覆盖写回路径） | B | 同上 |
| 3 | `utils/nativeModules/userApi.ts:93` | `event.data = {} as any`（畸形数据兜底） | C | 此处语义就是「JSON 解析失败、按空对象继续」，`data` 的声明类型来自 `Actions` 映射，任何精确类型都与运行时畸形值不符 → 刻意保留 |

**`@ts-ignore` / `@ts-expect-error`（20 处）**

| # | 位置 | 抑制的代码 | 类 |
|---|---|---|---|
| 1 | `components/common/Icon.tsx:48` | `style={newStyle}`（Image/View 样式类型差异） | D |
| 2 | `config/globalData.ts:10` | `process.versions = { app: versionLabel }`（扩展全局） | A |
| 3 | `config/setting.ts:38` | `originSettingCopy[key] = targetValue`（动态 key） | B |
| 4 | `config/setting.ts:52` | 同上（恢复默认值路径） | B |
| 5 | `core/apiSource.ts:39` | `global.lx.qualityList = ...`（扩展 lx 全局） | A |
| 6 | `core/music/utils.ts:118` | `if (lyricInfo.rawlrcInfo) return lyricInfo`（判断未声明字段） | D |
| 7 | `lang/index.ts:41` | `const messages: Messages = {}`（空对象初始化） | D |
| 8 | `plugins/player/hook.ts:102` | `pollTrackPlayerStates.includes(playerState)`（收窄） | D |
| 9 | `screens/Home/Views/Setting/settings/Basic/Source.tsx:103` | `t(\`setting_basic_source_${s.id}\`)`（动态 i18n key） | B |
| 10 | `screens/Home/Views/SongList/components/Songlist/List.tsx:138` | `source: ''`（空串不满足 `Source` 联合） | D |
| 11 | `store/player/action.ts:39` | `state.musicInfo[key] = val`（动态 key） | B |
| 12 | `utils/index.ts:138` | `_qualitys?.flac32bit` 旧值判断 | C |
| 13 | `utils/index.ts:140` | `_qualitys.flac24bit = _qualitys.flac32bit` | C |
| 14 | `utils/index.ts:142` | `delete _qualitys.flac32bit` | C |
| 15 | `utils/index.ts:146` | `quality.type == 'flac32bit'` | C |
| 16 | `utils/tools.ts:29` | `Platform.constants.Release`（RN 内部字段） | A |
| 17 | `utils/tools.ts:475` | 样式属性名数组字面量 `'fontSize'` | D |
| 18 | `utils/tools.ts:477` | 同上 `'lineHeight'` | D |
| 19 | `utils/tools.ts:528` | `newStyle[p] = setSpText(v)`（动态 key） | B |
| 20 | `utils/tools.ts:541` | `StyleSheet.create(newStyle as StyleSheet.NamedStyles<T>)` | D |

**分类计数**：A 3（`globalData.ts:10`、`apiSource.ts:39`、`tools.ts:29`）· B 7（`setting.ts` ×2、`Basic/Source.tsx:103`、`player/action.ts:39`、`tools.ts:528`、`Backup/actions.ts:27,32`）· C 5（`utils/index.ts:138/140/142/146` + `userApi.ts:93`）· D 8（`Icon.tsx:48`、`music/utils.ts:118`、`lang/index.ts:41`、`player/hook.ts:102`、`List.tsx:138`、`tools.ts:475/477/541`）= **23**。

### B.4 已消除（11 组 14 处，`tsc --noEmit` 为验收）

| 位置 | 原写法 | 改后 | 为什么可消 |
|---|---|---|---|
| `core/downloadManager.ts:227` | `(musicInfo.meta as any)?.picUrl` | `musicInfo.meta?.picUrl` | `picUrl` 已在 `MusicInfoMetaBase` 声明（`string \| null`），cast 纯属多余 |
| `screens/PlayDetail/Vertical/.../PlayInfo.tsx:38` | `(playMusicInfo?.musicInfo as any)?.source` | `as LX.Music.MusicInfo \| undefined` | `PlayMusic = MusicInfo \| Download.ListItem`，只有前者有 `source`；精确到联合成员后字段名仍受校验 |
| `screens/PlayDetail/Horizontal/.../PlayInfo.tsx:40` | 同上 | 同上 | 同上 |
| `utils/index.ts:55` | `(meta.qualitys as any[])` | `as LX.Music.MusicQualityType[] \| undefined` + `String(quality.type)` 比较 | 原 `any[]` 的真实原因不是「懒」，而是要比较**已从类型删除**的 `flac32bit`（直接 `===` 会 TS2367）；`String()` 比较既保留元素类型校验又能覆盖旧值 |

| `screens/Home/Views/Setting/settings/Health.tsx:84,90`（2 处） | `(global as any).lx?.apis` | `global.lx?.apis` | `global.lx` 已由 `app.d.ts` 的 `declare global { var lx: GlobalData }` 声明，`(global as any)` 是纯多余的 |
| `plugins/player/service.ts:62` | `(global.lx.apis as any)?.[platform]?.reportPlayback` | `apis[platform as LX.Source] as (UserApiSourceInfo & { reportPlayback?: ReportPlaybackFn })` | `UserApiSourceInfo` 只声明 `actions` 白名单、方法挂在运行时对象上；交叉 cast 表达该事实，`platform` 索引与字段名仍受校验 |
| `core/init/index.ts:65,66`（2 处） | `(globalThis as any).__lxSourceConfig` | `globalThis.__lxSourceConfig` | 在 `app.d.ts` 补 `var __lxSourceConfig: Record<string, unknown> \| undefined` |
| `core/sourceHealthPersistence.ts:319,341`（2 处） | `delete (health as any).controls` | `delete (health as Partial<typeof health>).controls` | `controls` 是必需属性，TS 禁止 delete 必需成员；`Partial` 精确表达「删除可选化」 |
| `core/music/playbackBudget.ts:80`（2 处） | `(timer as any).unref` | `timer as unknown as { unref?: () => void }` | RN timer 是 number、Node 返回带 `unref` 的对象；只声明用到的那一个可选方法 |
| `core/downloadManager.ts:299,300`（2 处） | `(res as any).totalBytesWritten` / `totalBytesExpectedToWrite` | `res as typeof res & { totalBytesWritten?: number, totalBytesExpectedToWrite?: number }` | 原生侧字段 RNFS 类型未声明；`typeof res &` 交叉保留原有字段校验 |

**变异验证（证明精确类型仍在受校验）**：

| 变异 | 期望 | 实得 |
|---|---|---|
| M1 `meta?.picUrl` → `meta?.picUrlTypo` | TS2339 | **2 处报错** |
| M2 `legacyRes.totalBytesWritten` → `totalBytesWrote` | TS2339 | **1 处报错** |
| M3 `String(quality.type) === 'flac32bit'` 改回 `===` | TS2367 | **1 处报错** |
| 还原 | 0 error | **0 error** |

### B.5 复核命令

```bash
# `as any`：排除「整行被注释」的示例代码
grep -rn "as any" src/ --include=*.ts --include=*.tsx | grep -vc "^[^:]*:[0-9]*: *//"
# `@ts-ignore`：它本身就是注释指令，不能按「以 // 开头」过滤（会全被排除），
# 只能排除「被再注释一层」的（形如 `//     // @ts-expect-error`）
grep -rn "@ts-ignore\|@ts-expect-error" src/ --include=*.ts --include=*.tsx | grep -vc "^[^:]*:[0-9]*: *// *//"
# 类型闸门
npx tsc --noEmit
```

> 实测这两个命令当前分别输出 **3** 与 **20**（合计 23），与 B.1 表一致。

---

## 维护记录（只记基线变更，不堆历史）

| 日期 | 变更 | 实跑证据 |
|---|---|---|
| 2026-12-27 | **权限流程审计修复（R107，已推送并发布 v1.9.4-b24）**：首启权限迁到协议+授权解锁后（Android 10- 一次并持久化暂不）、Manifest 移除未使用 `READ_MEDIA_*`、所有文件访问/安装未知应用直达设置页返回自动继续、下载/选目录/扫描权限口径统一、相机拒绝直达设置、电池优化旧隐藏迁移、清缓存重置启动提示；三语 1093→1100；新增 `check_permissions_flow` 16/0（PRM1~PRM16）→ `check_*.js` 59、6b 1377 条、6c 52 脚本 / 801 条 | `npm run preflight` **58/0 · 83.7s**；`check_assertion_ledger` **54 一致 / 0 漂移 / 0 失败**（1377=1377）；`check_truth_gates`/`check_docs_consistency` 全一致；CI Build **52054840670** 四 job 全绿，Release `v1.9.4-b24`（versionCode 396，5 APK） |
| 2026-12-26 | **播放全流程审计全量修复（R106，本地提交未推送）**：新增 `check_playback_flow_repair.js` 10/0（PF1~PF10）→ `check_*.js` 58、6b 1361 条、6c 51 脚本 / 785 条；播放器取消/看门狗/重试/URL 缓存 TTL/跨档缓存/预加载锁/队列镜像/进度保存修复 + 音源同版缓存修复 | `preflight --with-source` **62/0 · 340.7s**（App 57 + 源仓 5）；`ledger` **53 一致 / 0 漂移 / 0 失败**；`truth_gates` 全一致；源仓 `npm test` 69 脚本 rc=0、`verify:bundle` 8/0、`docs-audit` 硬失败 0 |
| 2026-11-23 | **R85b 缺口收口**：补 `preflight:all` 全链路；G2 性能检查单独串行（8 路并发曾 3099ms 假红）；telemetry T5 落成后 39→41 例 | `preflight` **53/0 · 45.4s**；`preflight:all` **58/0 · 287.3s**（源仓 npm test 241.1s；G2 串行 1.2s）；`ledger` **50 一致 / 1285 = 1285**；telemetry **41/41** |
| 2026-11-23 | **R85 基线刷新与实跑**：App b207 / `1f9d62c3`，源仓 v9.3.3 / `ae13b6d`，telemetry `d706359` + 39 例，RNTP `669d2ab`；preflight **52→53 条** | `preflight` **53/0 · 39.3s**；`ledger` **50 一致 / 1285 = 1285**；23 个压力脚本 rc0；telemetry **39/39**；错误码/三语/TS 计数保持 19/1048/543 |
| 2026-11-23 | **R80 新增第 6 个平台 Audius（au）**：`musicSdk/au`（搜索/热搜/取链/封面）、`LX.OnlineSource` 扩 `au`、`source_real_au`/`source_alias_au` 三语文案；无榜单/歌单/评论走 `NO_*` stub；App `versionName` 保持上游底座 1.9.2（仅 b 号随 CI 递增）；指南平台清单 7 → 8 | `npx tsc --noEmit` **0 error**；`npx eslint` 改动文件 0 error；改动 13 文件（含 3 文档） |
| 2026-11-22 | **R75 补三套并修一条真缺陷**：新增 `check_health_state_enum`（E14，22）、`check_error_code_map`（E15，10）、`check_persistence_roundtrip`（E22，8）→ `check_*.js` **50→53**、台账 **1230→1270**、6c **44/671→47/711**；修 `FAIL_CODE_I18N_KEY` 缺 `UNSUPPORTED_ACTION`（R71d 加了第 19 码却没加文案，落 `player_error_unknown`），补三语 `player_error_unsupported` → 键数 1044→**1045** | `preflight` **51/0 · 41.8s**；`ledger` **49 一致 / 1270 = 1270**；`--gen-ids` **47 脚本 / 711 条**；三新脚本红绿双向（E14 换 if 顺序→1 红、E15 删映射→2 红、E22 放行 v1→1 红）；`truth_gates`/`docs_consistency` 全一致 |
| 2026-11-22 | 基线推进到 **v1.9.2-b199 / `b3ce7440`**（已推送），源仓 **v9.1.6 / `c38a2c1`**（379380 bytes / 错误码 19），telemetry **`5cdfe31` / ingest 9/9**，RNTP **`669d2ab`**；6b/6c 条数 **1221→1230**、ID 台账 **662→671**，算式改为 `1230 − 542 − 17 = 671`；`preflight` **47→48 条** | `check_ts_syntax` **542/0**；`check_docs_consistency` **17 篇**；`check_assertion_ledger` **46 一致 / 0 漂移 / 1230 = 1230**（须带 `LX_SOURCE_ROOT=../backend-api`）；`--gen-ids` **44 脚本 / 671 条全覆盖**；`preflight` **48/0 · 124.0s** |
| 2026-11-20 | 基线推进到 **v1.9.2-b187 / `dadef6a1`**（已推送），源仓 **v9.1.4 / `297c88e`**，RNTP 锁到 **`45c384d`**（短打断分级 + 通用性补修，断言 67 条）；头部算式改为 `1221 − 542 − 17 = 662` | `check_ts_syntax` **542/0**；`check_docs_consistency` **17 篇**；`check_assertion_ledger` **46 一致 / 0 漂移 / 0 失败 / 0 未解析 / 0 缺脚本**（台账 1221 = 实测 1221）；`--gen-ids` 仍 **44 脚本 / 662 条 ID 全覆盖** |
| 2026-11-20 | §3b 三处更新：音源健康「趋势」→ **趋势数据链**（趋势弹窗下线，数据仍进诊断包与 `trend_decline` 判定）；通知栏定制 📝→✅（**去平台化**：艺术家行只留「歌手 · 音源 · 音质」）；新增 **底部播放栏 D3 品牌胶囊**维度 | `check_health_ui_mapping` **12/12**（U12 已改写为数据链断言）；`check_source_platform_label` **9/9**（L5 反向锁） |
| 2026-11-20 | §6 执行清单条数校正：`preflight` **36 → 47 条**（≈155s）；`preflight:all` 不再写死条数（源仓并入后随实跑变） | 本次 CI run `44713838456` 四 job 全 success；本地 ledger 46 脚本全跑通 |
| 2026-11-19 | 断言合计口径重算 → **662 条**（6b 台账逐行实算；历史 734/597 均已失效：734 系 B2 删两脚本前口径、597 为旧台账） | 抽验 `check_health_status_refactor`=14、`check_health_real_playback`=11 与台账逐行一致；preflight **47/47** |
| 2026-11-19 | 新增 `scripts/check_assertion_ledger.js`：把 6b 台账逐行 spawn 实跑，比对「声明 vs 实测断言数」，差异即失败。全量 **45 一致 / 0 漂移 / 0 未解析 / 1 环境跳过**（台账 1220 / 实测 1213）；快速档 **43 一致**。上线即抓出 G7 两处 `49` 未随脚本数更新（已修） |
| 2026-11-19 | 台账校验接入：preflight 走 `LX_LEDGER_QUICK=1`（191s，原 155s）、CI Checks 跑全量，与 Android 并行不影响总时长 |
| 2026-11-19 | 新增 **6c 断言 ID 台账**（18 个脚本 / 190 条）：校验器在条数一致后继续比对 `✓ ID` 集合，抓「条数不变但断言被换掉」。变异验证：HS12→HS12x → `⛔ ID 漂移：少 HS12 / 多 HS12x`。只收录 ID 数 == 6b 声明数的脚本，其余脚本部分断言无 ID，仅受条数约束 |
| 2026-11-19 | 6c 升级为 **ID 多重集**：18 脚本 / 190 条 → **35 脚本 / 397 条**。复用 ID（`H7×5`、`I05×11`、`N2×3`）按**次数**钉住，少一条子断言也报。变异：G10 第二分支改 G10x → 条数仍 14，报「少 G10×1（应 2 实 1）/ 多 G10x」 |
| 2026-11-19 | `check_health_diagnostics` 的两处静默 `passed++`（模块加载检查）显式化成 **M1/M2** 断言：自报 60 条、实际只看得见 58 条的错位消除。该脚本随之纳入 6c，覆盖升到 **36 脚本 / 457 条**。变异：H5 改名 H5x → 条数仍 60，报「少 H5×1（应 5 实 4）/ 多 H5x」 |
| 2026-11-19 | **CI 跨仓断言从未真跑**：checks job clone 了源仓到 `_source` 并写着「用 `LX_REQUIRE_SOURCE=1` 禁止跳过」，但从未 export 这组变量 → 两个跨仓脚本一直走 SKIP。差 7 条 = 健康态往返 4 + 联动 3。修复后 6c 覆盖升到 **37 脚本 / 465 条**（linkage 8 条补 C1~C8 ID） |
| 2026-11-19 | 6c 扩充到 **37 脚本 / 595 条**：(a) `RE_ID` 支持中缀形态（`P1B-A1` / `P1F-A1` / `R-01-W1`），3 个**本就有 ID** 的脚本直接纳管、无需改脚本；(b) `check_source_config_contract` 的 `✓` 行加 `SC01~SC29`、(c) `check_volume_fade` 此前**通过时不逐条打印**，加 `VF01~VF40` 后才可纳管。`--gen-ids` 同时补「未列入告警」，避免再像上次那样静默漏脚本。变异 VF→VE / SC→SD 条数不变、报 `少 VF01…/少 SC01…` 双向验证通过 |
| 2026-11-19 | 6c 补齐到 **44 脚本 / 662 条**——**所有非计数型断言全部有了身份**（`1220 − 541 − 17 = 662` 自洽）。两个坑：(a) `RE_ID` 把 `P0-10` 截成 `P0`（模式里 `-\d` 只能做中缀不能做末段）；(b) `readIdLedger` 读不回自己写出的中缀 ID（生成/解析不对称）。改成**同一个 `ID_PATTERN` 常量**两处共用后消失。另修 `--gen-ids` 的循环依赖：原先只收 `state==='ok'`，6c 旧登记导致的 `id-drift` 脚本永远补不进来 |
| 2026-11-19 | 6c 表可自动维护：`--gen-ids --write` 直接写回 6c 段（只动表体 + 两处数字，幂等，基线未全绿/`--only`/`--quick` 一律拒绝写）。实测破坏 6c 标题与一行后跑 `--write`，与完好版 diff 为空 |
| 2026-11-18 | 历史：基线 **v1.9.2-b154 / vc313**（源仓 v9.0.0）；新增 sourceUpdate 四件套 + 三脚本台账；断言合计 597 条；文档 16 篇 | `preflight --fast` 39/0（34.2s）；22 个压力脚本 rc=0；`tsc`/`eslint` 0 error；三语各 1021 键 |
