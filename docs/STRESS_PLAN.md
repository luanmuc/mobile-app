# App 压力测试计划 v2.0（重构版）

> **重构说明**：原版 S1~S13 与后补 S16~S19 割裂、S3 条数 24/23 不一致。本版整合为一张表，统一基线、统一纪律，并补音质政策联动压测。
>
> **R184 变更（2027-01-02，已推送并发布 v1.9.5-b12；仅 App 仓）**：修复已加白授权收不到更新弹窗——升级/吊销签名清单由 raw 单源改为 6 源并行（raw + jsDelivr cdn/fastly/gcore + gh-proxy.com + ghfast.top），单源 5s 超时、首个有效结果后 600ms 收尾取最高 seq、全失败沿用本地缓存；校验/压测面：`selftest` **50/50**（+5 多源回退/篡改拒收/最高 seq/全失败/中止慢源）、`check_license_system` **12/0**（L12 多源静态断言）、`check_license_stress` 19/0、`npm run preflight` **57/0 · 76.9s**、`check_truth_gates` 全一致、`check_assertion_ledger --quick` 50/0；真机验收：① 授权在默认升级列表（如 `LX-2DP024M8-6`）且已激活，安装含 R184 的新包后国内网络下能收到新版更新弹窗；② 屏蔽 raw 域名仍可经镜像拉取策略与吊销清单（同一 seq/更高 seq 生效）；③ 篡改镜像响应被验签拒绝、不覆盖本地缓存；④ 断网/全源失败沿用本地缓存，升级仍按已验签策略判定；⑤ 旧包（≤ b11）需先手动安装一次修复包，之后自动更新链路恢复正常。已推送 `ca497343`，Build run `53311171026` success（自动版本提交 `6ad5fa3b`，build 12 / versionCode 444），5 ABI APK 直链均 HTTP 200。计数：TS/TSX 524→**525**、三语 1056、脚本 58、6b 1360、6c 51/798。
> **R183 变更（2027-01-02，已推送并发布 v1.9.5-b11；音源仓 v10.23.0）**：R183 全文件审查 18 项修复（S1–S11 + A1–A7）——压测关注：①质量置信度：m4a/ogg 估算码率 `estimated`、缺码率/时长 `deliveredQuality=""` 不回落请求档、未验真/unknown/降档 `exactQuality=false`，App 不把 unknown 标签当精确档；②取消：缓存复验/跨平台探活/候选/尾探/探针全链透传 token，取消即 `CANCELED` 且不吞不清缓存、不覆盖主链失败码，快速连切不拖满 3s+8s 复验；③URL 出口统一 normalize+assert（仅 `douyinstatic.com`/`migu.cn` 等已知 CDN 升级 HTTPS，`kxwa.top`/`dpdns.org` 白名单保留）；④健康：`probe` 异步/轮询不占 23s 桥超时、全部探测最多 150s 轮询；`probeSource` `reuseLast` 单源复测不再重复整轮网络探测；快照逐档资格 `eligible=true` 只要任一支持档可走；⑤事件：`source_skip`/软拒绝/`admission` 进入报告与证据包（嵌套 `source_events` 不重复计 chain 成功率），三语 8 个新异常 key，dashboard 摘要 `playback` 桶单列 `playback_start`；⑥canonical 被拒清理旧键不回退；压测面：App `npm run preflight` **57/0 · 129.7s**（tsc/eslint/truth gates/docs 全绿）、`check_source_health_persistence` 19/0、`check_health_diagnostics` 61/0、`check_health_digest` 14/0、`check_health_event_pipeline` 11/0、`check_health_state_v2` 7/0、`check_health_ui_mapping` 16/0、`check_source_contract` 17/0；源仓 `npm test` 74 脚本、`verify-bundle` 8/0、`api-surface`（事件字段 15）、`test:stress` **S12/0 + T14/0 + V138/0**、`test:mutation --full --strict` **22 killed / 0 survived**；三语 1048→**1056**。
> **R182 变更（2027-01-02，已并入 v10.23.0 推送并随 v1.9.5-b11 发布；App 侧无代码改动）**：身份判定统一与软拒绝记账——压测关注：①占位歌手/繁简/别名、取消专辑硬拒、动态时长容差放行正确交付，真实标签错配本轮拒但仅 60s 软记账（不压成 6h definitive）；②`suyinKuwoSearch` 首候选不匹配续试 `n=2/3`（最多 3 条去重）；③试听 URL query 含 `preview/test/sample` 不再误杀；④MP4/OGG 标签与 FLAC block 64 扫描、未知非文本 content-type 放行；⑤App 无改动，真机验收沿用 R180 Playback 流程；源仓压测 `npm test` 74 脚本、`r165-quality-flow.js` 27/0、`verify-bundle` 8/0、`self-check`、`docs-audit`、`test:stress` S12/0+T14/0+V138/0、`test:mutation --full --strict` 22 killed/0 survived。
> **R181 变更（2027-01-02，已并入 v10.23.0 推送并随 v1.9.5-b11 发布；App 侧无代码改动）**：占位标签不误判错歌 + 搜索精确档 300ms 短窗（从竞速开始计时，超短窗立即结算）——压测关注：①排行榜随机点周深《Something》不再 `SONG_MISMATCH`，TX flac 经 `suyinKuwo` 搜索兜底约 1.1s 起播（此前 13.1s 失败）；②`Track 3`+错歌手/真实错歌名/片段仍被拒；③搜索候选 300ms 短窗内 ID 精确源仍可反超；④App 无改动，真机验收沿用 R180 Playback 流程；源仓压测 `npm test` 74 脚本、`verify-bundle` 8/0、`test:stress`、`test:mutation --full --strict`。
> **R180 变更（2027-01-02，已推送并发布 v1.9.5-b10；音源仓 v10.20.0）**：随机点歌秒播再优化——源仓首批 ID 主源优先、搜索+降档等待 300ms、rank 提升按首候选重算窗口、刚验真 exact 缓存 60s 免重探；App 后台升级可取消（signal 全链透传、abort 调 `canceleFn` 返回 CANCELED、不落入换源）、下一首预热优先（升级等预热 idle）、启动延迟 700→300ms 与耗时日志。压测面：`check_truth_gates`（G30）、`check_playback_flow_repair` **13/0**（PF11）、`check_quality_request_runtime` **13/0**（P1-CANCEL）、`tsc --noEmit`（524 TS/TSX）、改动 ESLint、`npm run preflight`、`check_docs_consistency`、`check_assertion_ledger --quick`（6b 1355 / 6c 811）；源仓 `npm test` 74 脚本、`r165-quality-flow` **11/0**、`verify-bundle` 8/0、`self-check`、`docs-audit`、`test:stress`、`test:mutation`。真机验收：① 播放列表随机点歌首播等待继续收紧（搜索降档 300ms 窗口，ID 精确主源有 600ms 窗口仍可反超）；② 起播后约 300ms 才发起后台升级；下一首预热在飞时升级延后、不抢源仓并发；③ 切歌/暂停/停止立即取消在飞升级请求，源仓收到 `cancelMusicUrl`，晚到结果不串歌；④ 首播拿降档后前 60s 内重复取同曲命中刚验真 exact 缓存不再做 32KB 复验，超 60s/未验真/unknown 仍复验；⑤ 随机点歌首播仍尊重真实交付档与试听拦截。
> **R179 变更（2027-01-02，本地待推送；音源仓 v10.19.4）**：恢复手动随机点歌秒播 + 播放中后台自动升级高音质（保持进度）——源仓恢复 `raceMatchWaitMs`（600ms）有界窗口，新增可选 `info.waitForExactMs`（≤8s）后台严格升级参数；App 起播后 700ms 后台请求精确档（4500ms），仅降档且当前歌仍在播时保留进度 `setResource` 替换并同步真实档位/子源/置信度，暂停只清定时器不丢任务、恢复同一首继续升级，切歌/停止/失败静默清空或保持当前播放；`online.ts` 升级请求不写预取交接/不记 App 侧 preload 账；G29 门禁。压测面：`check_truth_gates`、`check_playback_flow_repair` 12/0、`tsc --noEmit`、改动 ESLint、`npm run preflight`、`check_docs_consistency`；真机验收：① 播放列表手动随机点任意一首歌，首播不再卡 3~4 秒（600ms 窗口到期即用快源开播）；② 若首播拿到 320K/128K 降档，播放中后台拿到精确 FLAC 后自动切回且进度不跳回 0；③ 切歌/停止后旧的后台升级结果不得串歌或自动起播，暂停超过升级返回时间再恢复仍能继续升级；④ 短试听片段仍被拦截且不触发升级替换。**实测**：`preflight` **57/0 · 77.5s**、`check_truth_gates` 全一致（G29 含暂停恢复继续升级断言）、`check_docs_consistency` 20 篇通过、`check_playback_flow_repair` 12/0、`check_playback_cache_guard` 8/0、`check_quality_request_runtime` 12/0、`check_playback_ownership_runtime` 21/0、`check_player_core_runtime` 15/0、`check_player_utils_runtime` 10/0；源仓 `npm test` 74 脚本 rc=0、`verify-bundle` 8/0、`self-check`/`manifest --check`/`source-inventory --check`/`docs-audit --dry-run` 硬失败 0、`api-surface` 通过、`test:stress` **S12/0 + T14/0 + V138/0**、`test:mutation --full --strict` **22 killed / 0 survived**。
> **R178 变更（2027-01-02，已推送并发布 v1.9.5-b9；音源仓 v10.19.3）**：试听版回潮 + 首曲卡顿修复、下载设置默认折叠与上游播放机制对照审计——默认音质恢复 flac + v2.7 迁移；下载页下载设置卡取消空列表 `defaultExpanded`、默认自动收起（点击标题/「展开」才展开）；片段不交接；缓存记录真实交付档并双槽写入；播放设置 15 项与截图一致、下载默认「默认目录 / 仅WiFi关 / 并发2」纳入 G28；新增 `docs/PLAYBACK_MECHANISM_AUDIT.md`。压测面：`check_playback_flow_repair` 12/0（PF4 fragment 交接丢弃重取、PF4c 降档缓存按实际交付档回传、PF2 条目 quality）、`check_truth_gates`、`check_playback_cache_guard` 8/0、`tsc --noEmit`、`npm run preflight`、`check_docs_consistency`、`check_assertion_ledger --quick`、源仓 `npm test`/`verify-bundle`/`self-check`/`docs-audit`；真机验收：① 播完首曲/冷启动首曲不再 10s+（默认 flac，R172 老用户升级自动恢复 flac）；② 酷我 6 秒试听不再作为整曲交付或由预取交接直接播放；③ 设置页优先音质默认 flac 且勾选状态与截图一致；④ 下载页默认目录/仅WiFi关/并发2，且「下载设置」默认自动收起、点击标题/「展开」才展开；⑤ 请求 flac24bit 实交付 320k 后再播同曲命中缓存且标签显示 320k 不冒充。**实测**：`preflight` **57/0 · 132.0s**、`check_playback_flow_repair` 12/0、`check_truth_gates` 全一致、`check_docs_consistency` 20 篇、`check_assertion_ledger --quick` 50 一致/0 漂移（1350/实测 1266，3 快速跳过）；源仓 `npm test` 全脚本 rc=0、`verify-bundle` 8/0、`self-check` 通过、`manifest`/`inventory` 通过、`docs-audit --dry-run` 硬失败 0。**发布结果**：Build run `53254766644` success，版本提交 `b17943ac`，5 个 ABI APK 直链校验均 HTTP 200。
> **R177 变更（2027-01-02，已推送并发布 v1.9.5-b8）**：下一曲预取保持单目标（不做整表预取），新增队列/设置变更即时失效：当前播放列表 `list_event` 覆盖/增删改序/清空/删除、稍后播放队首变化、播放模式/音质/平台变化时重置预取代际并清随机下一首（稍后播放队首不变不误触发）；handoff 保持歌曲级 TTL 语义。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_playback_flow_repair` 11/0（PF10 追加 R177 断言）、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；真机验收：播放榜单/歌单首屏→完整列表覆盖后下一首不再按旧分页目标预取、删除/改序/清空 TEMP 后下一首立即重取、稍后播放加入/移除后按新队首预取、切换音质/平台后下一首按新档位预热；实测：`preflight` **57/0 · 129.4s**、`check_playback_flow_repair` 11/0、`check_truth_gates` 全一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移；计数不变（TS/TSX 523、三语 1048、脚本 58）。**已推送（`b72a34a8`）并发布 v1.9.5-b8**（Build run `53241820945` success，自动版本提交 `2ffdcfe9`，5 个 ABI APK 直链均 HTTP 200）。
> **R175 变更（2027-01-02，已推送并发布 v1.9.5-b6）**：升级推送与激活码绑定（默认全部拒绝）——签名策略 `licensing/upgrades.json`（`LXUPG1`，`defaultAllow=false` 强制，默认列表 `allowLicenses/allowDevices` + 单版本 `releases[].allow/deny` 覆盖，优先级 未激活/吊销/过期拒绝 > 全局 deny > 单版本 deny > 默认列表/单版本 allow > 默认拒绝）；App `upgrade.ts` 拉取验签/缓存/seq 防回滚，`checkUpdate`/`downloadUpdate`/`downloadNewVersion` 三处门禁，未授权不弹更新，启动检查等吊销刷新；CLI `upgrade list|allow|deny|remove|publish`（`--id/--name/--device/--version`，吊销/过期不可加白）；压测面：`selftest` **45/45**、`check_license_system` **12/0**（L11 CLI 全流程 + L12 App 静态接入）、`check_license_stress` **19/0**（LS19 5000 授权+5000 设备+100 版本策略解析判定与 defaultAllow=true 拒收）、`tsc --noEmit`、改动 ESLint、`npm run preflight` **57 通过 / 0 失败 · 124.5s**；真机验收：① 新包未加入默认列表的设备检查更新不弹窗；② `upgrade allow --name/--id` 后发布策略，App 下次启动/检查更新收到弹窗并可下载；③ 单版本 deny 屏蔽默认列表设备、其它版本不受影响；④ 未激活/已吊销/已过期设备不提示升级；⑤ 下载前移出列表/吊销后拒绝下载。计数：TS/TSX 522→**523**、三语 1048、脚本 58、6b 1344→**1348**、6c 51 脚本 / 803→**806** 条。
> **R174 变更（2027-01-02，已推送并发布 v1.9.5-b6）**：历史授权全部吊销（`revoked.json` seq=5，设备 2 + 授权 3），移除旧版设备码兼容；签发支持 `--name` 自定义设备名并写入签名载荷与 `issued.json` 台账，`list` 显示设备名/状态，`revoke --name` 或 `--id` 按单个授权吊销；App 激活页读取/显示/复制本机设备名。压测面：`selftest` **33/33**、`check_license_system` **10/0**（新增 `--name`/按名吊销/设备名展示静态断言）、`check_license_stress` **18/0**、`tsc --noEmit`、改动 ESLint、`npm run preflight` **57/0 · 120.2s**；真机验收：① 激活页显示并复制设备码 + 设备名；② 发布端 `issue --name` 后 App 显示授权设备名；③ `list` 可见设备名与已吊销状态；④ 旧授权激活码在新包中失效（其余旧授权拉取吊销清单后被锁）；⑤ 清数据重贴同码成功。计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R173 变更（2027-01-02，已推送并发布 v1.9.5-b6）**：设备码改为稳定 `lx-license-v2|ANDROID_ID|签名证书SHA256`，清除软件数据/同签名重装免重签；按用户要求不保留旧版 `lx-license-v1` 兼容（R174 已移除）。压测面：`selftest` **33/33**（+4 稳定码断言）、`check_license_system` **10/0**、`check_license_stress` **18/0**、`tsc --noEmit`、改动 ESLint、`npm run preflight` **57/0 · 120.2s**；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R172 变更（2027-01-02，已推送并发布 v1.9.5-b6）**：搜索设置/播放设置默认值按用户截图预设，设置版本 2.5→2.6，老用户升级走一次 v2.6 迁移自动应用；压测面：`tsc --noEmit`、改动 ESLint、`check_truth_gates` G28（默认值字段 + v2.6 迁移，仍 15 项）、`check_docs_consistency` 19 篇、`check_assertion_ledger --quick` 50/0；真机验收：清除数据/新装默认选中截图项、老用户升级自动应用一次、手动改设置后重启保持；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R171 变更（2027-01-02，已推送并发布 v1.9.5-b5）**：b4 实测仍卡 1~2 秒/试听片段过期修复（App 起播即预热 + 滚动保鲜 + 内存交接；源仓 v10.19.2 片段直链 `expiresAt` 临期丢弃并透传）。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_playback_flow_repair` 11/0（PF4 交接元信息保真 + PF10 起播即预热/临期刷新/90 秒滚动刷新新增断言）、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；源仓 `npm test` 74 脚本 rc=0、`verify-bundle` 8/0、`verdict-consolidation` 32/0、`self-check`/`docs-audit` 通过；真机验收：任意进度切下一曲不长时间显示「歌曲链接获取中」、试听片段（如 6 秒版）不再反复重取过期链、快速连切不串歌、不沿用旧任务结果、片段/未验真不落长期缓存；实测：`preflight` **57/0 · 119.0s**、`check_playback_flow_repair` 11/0、`check_truth_gates` 全一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R165 变更（2027-01-01，已推送并发布 v1.9.4-b71）**：音质全流程修复（App + 源仓 v10.18.0 同步）——严格同档缓存（请求 flac 不得命中 320k/128k 槽，缓存命中无置信度回传 `unknown`）；切换音质重取当前在线歌并保持播放/暂停状态与进度（`setMusicUrl` 第三参 `resumePlay` 全链透传，`setResource` 支持 `autoPlay=false`）；播放页竖/横、底部播放栏与通知栏音质标签对非 `exact` 追加「· 待确认 / · 估算」，三语 1046→1048；`PlayHighQuality` 同档不重复触发。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_playback_flow_repair` 11/0、`check_player_utils_runtime` 10/0、`check_playback_ownership_runtime` 21/0、`check_player_core_runtime` 15/0、`check_quality_request_runtime` 12/0、`check_playback_cache_guard` 8/0、`check_assertion_ledger --quick`、`check_truth_gates`、`docs-audit`，以及源仓 `npm test`（73 脚本，含 `r165-quality-flow.js` 6/0、`playback-cache-repair.js` 6/0）；真机切音质/暂停态刷新/慢速无损竞速由构建后真机验收；计数 TS/TSX 522、脚本 58、6b 1342（计数型 541）、6c 51/801。**实测结果（2027-01-01）**：App `preflight` **57 通过 / 0 失败 · 131.3s**（含 tsc/eslint/跨仓 roundtrip），`check_assertion_ledger --quick` **50 一致 / 0 漂移**，`check_truth_gates`/`check_docs_consistency` 通过；源仓 `npm test` **73 脚本 rc0**（含 `r165-quality-flow` 6/0、`playback-cache-repair` 6/0、stress-round4 138/0）、`verify-bundle` **8/0**、`self-check`/`generate-manifest --check`/`docs-audit` 通过。
> **R166 变更（2027-01-01，已推送并发布 v1.9.5-b1）**：底座升级至 v1.9.5（wy 搜索接口 `/api/search/song/page` + `baseInfo` 直取，版本号 1.9.4→1.9.5）。压测面不变，新增必测项：wy 单曲搜索关键词返回非空、分页/每页条数按入参 limit 生效（A08-012 保留）；`npm run preflight`、`check_builtin_sdk_contract`、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1342、6c 51/801）。
> **R170 变更（2027-01-02，已推送并发布 v1.9.5-b4）**：两段式下一曲预取（起播 1 秒预热 + 末尾 10 秒按需刷新；预取超 100 秒末尾 `isRefresh:true`；单飞行 + 3 秒退避 + 早段最多 2 次重试后末尾补取；切歌 `preloadSeq` 丢弃旧请求；缓存规则不变）。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_playback_flow_repair` 11/0（PF10 追加 5 组断言）、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；真机验收：一首歌播 2~5 秒手动切下一曲不再长时间显示「歌曲链接获取中」，播满 2 分钟前后切歌边界符合预期，快速连切不串歌、不沿用旧任务结果；实测：`preflight` **57 通过 / 0 失败 · 115.7s**、`tsc --noEmit` 通过、改动 ESLint 0 error、`check_playback_flow_repair` 11/0、`check_truth_gates` 全部一致、`check_docs_consistency` 19 篇通过、`check_assertion_ledger --quick` 50 一致/0 漂移；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R169 变更（2027-01-02，已推送并发布 v1.9.5-b3）**：切歌取链延迟回归修复（未验真交付 2 分钟短 TTL 预取接力；`cacheable=false` 仍禁落盘；对应源仓 v10.19.1）。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_playback_flow_repair` 11/0、`check_source_contract` 17/0、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`、源仓 `npm test`（74 脚本，含 `playback-cache-repair` 13/0）；真机验收：下一曲/自动切歌不再长时间显示「歌曲链接获取中」、预取命中立即播、过期后仍会重新取链；实测：App `preflight` **57 通过 / 0 失败 · 74.8s**，`tsc --noEmit` 通过，改动 ESLint 0 error，`check_playback_flow_repair` 11/0，`check_source_contract` 17/0，`check_truth_gates` 通过，`check_assertion_ledger --quick` 50 一致/0 漂移；后端 `npm test` 74 脚本 rc=0、`verify-bundle` 8/0、`test:stress` S12/0 + T14/0 + V138/0。计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。
> **R168 变更（2027-01-01，已推送并发布 v1.9.5-b2）**：音源框架两轮审计 App 侧联动（缓存契约过期感知、外部取消、三语验真说明 32KB、契约门禁 17 项）。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_source_contract` 17/0、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`、源仓 `npm test`（74 脚本 rc0）；真机缓存过期/取消后不误用旧链路由构建后验收；计数（TS/TSX 522、三语 1048、脚本 58、6b 1344、6c 51/803）。**实测（2027-01-01）**：`preflight` **57 通过 / 0 失败 · 60.0s**，`check_source_contract` **17/0**，`check_assertion_ledger --quick` **50 一致 / 0 漂移**，`check_truth_gates`/`check_docs_consistency` 通过；源仓 `npm test` **74 脚本 rc0**、`verify-bundle` 8/0、`test:stress` S12/T14/V138、`mutation` 22 killed/0 survived。
> **R167 变更（2027-01-01，本地提交待推送）**：五项遮罩浓度默认预设调整为 10% / 10% / 50% / 10% / 50%（主界面 / 底部播放栏 / 侧边栏 / 播放页 / 设置页），设置版本 2.4→2.5 迁移老用户，兜底与 G28 断言同步。压测面：`npm run preflight`、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`；真机回归旧数据升级后五项显示 10/10/50/10/50、拖动保存生效、切换主题与重启不丢失，20 套主题在 10% 低遮罩下文字仍可读；计数不变（TS/TSX 522、三语 1048、脚本 58、6b 1342、6c 51/801）。
> **R164 变更（2027-01-01，本地提交待推送）**：冷启动启动图改为飞吻轻动画——`res/raw/splash_background_anim.webp`（720×1593、16 帧×60ms、0.73MB，底图逐帧静止仅叠加飞吻爱心/星光闪烁/光环流光/呼吸光晕）、静态兜底图同步换为飞吻底图并备份原图，`MainActivity` 在 API 28+ 用 `ImageDecoder`/`AnimatedImageDrawable` 替换窗口背景并有限循环两轮后停在末帧，解码失败与 API<28 保持静态图兜底；不改 JS 初始化、启动 XML/主题色、主题背景图/遮罩/人物服装。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`、动画资源帧数/时长/尺寸检查与 Android 归档构建验证；计数仍 TS/TSX 522、三语 1046、脚本 58、6b 1340（计数型 541）、6c 51/798。
> **R163 变更（2027-01-01，本地提交待推送）**：其余 19 套带图主题应用 `candy_ribbon` 已验收播放页方案——顶图全宽并向下延展/虚化填充至 900×1128 铺满专辑四周（专辑保持固定 70% 屏宽居中），下横条贴到 y=1128（`peach_candy`、`sea_maid` 重绘 900×379 完整全身；其余 17 套原 900×336 上移消除 43px 空隙），底部控制区由同场景无人物环境延展铺满至 1920（56px 交叉羽化 + 底部渐亮，不影响按钮/布局）；重算 20 套 `THEME_SURFACE_RAW_LUMINANCE.play` 并复核默认播放页文字/按钮对比度均 ≥4.6:1；不改遮罩默认值、其他界面图片、代码/配置/三语。压测面：`npm run preflight`、`tsc --noEmit`、改动 ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`、图片规格（900×1920）与真机视觉验收；计数仍 TS/TSX 522、三语 1046、脚本 58、6b 1340（计数型 541）、6c 51/798。
> **R162 变更（2027-01-01，本地提交待推送）**：`candy_ribbon` 播放页上横条改 900×522 全宽横幅并向下延展至 900×1128 铺满专辑四周空隙；下横条重绘为 900×379 完整全身横图（头顶草帽与双脚完整入镜，解决人物被裁），贴到 y=1128~1507 紧贴专辑底边；专辑封面保持固定 70% 屏宽居中（回退首版 80% 放大与动态位移的 `Pic.tsx` 改动）；底部控制区 y=1507~1920 原空白以同一泳池木地板/躺椅脚/薄纱晨光延展填满并向底部提亮加轻微暖白渐隐，不改 UI 布局/点击区；不改其余 19 套主题、配置、代码、三语。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`、图片规格/边界检查与真机视觉验收；计数仍 TS/TSX 522、三语 1046、脚本 58、6b 1340（计数型 541）、6c 51/798。
> **R161 变更（2026-12-31，本地提交待推送）**：底部播放栏三按钮改完全透明图标——移除胶囊托盘与按钮玻璃底/高光/投影，仅保留三枚图标；保留原 36/40 高点击区与 flex 宽度、按压反馈、图标尺寸与配色，不改背景图/遮罩/布局与其他页面控制按钮。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 `git diff` 核对；真机视觉与点击区由 CI/真机验收；计数仍 TS/TSX 522、三语 1046、脚本 58、6b 1340（计数型 541）、6c 51/798。
> **R160 变更（2026-12-31，本地提交待推送）**：主题功能 8 项缺陷修复——按界面文字色板随遮罩浓度实时重算并新增 `SurfaceTextTheme` 作用域、动态背景不再覆盖专属背景且清旧封面、`hideBgDark` 统一隐藏五类背景、自动主题按 `darkId/lightId` 生效并一致高亮、自定义主题强调色由主色派生、主题切换刷新导航栏/状态栏/页面底色、横屏侧边栏接入背景与遮罩、自定义主题支持删除（含当前主题回退与文件清理，三语 +3 键）；不改 20 套背景图、遮罩默认值与人物服装，G28 扩展覆盖 8 项回归。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 20 套主题极端遮罩对比度镜像校验；真机界面与导航栏颜色由 CI/真机验收；三语 1043→1046、TS/TSX 521→522、脚本仍 58、6b 1339→1340（计数型 541）、6c 51/798。
> **R159 变更（2026-12-31，本地提交待推送）**：更换应用图标为「星梦蓝猫」新设计——生成 1536×1536 原画，按 48/72/96/144/192 输出圆角与圆形旧版图标，按 108/162/216/324/432 输出自适应背景层，`mipmap-anydpi-v26` 使用背景位图 + 透明前景形状；删除旧前景 PNG 与旧底色 XML；不改启动图、JS、主题背景/遮罩/人物服装。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 Android XML 语法解析；Gradle 资源合并与真机桌面展示由 CI Build 验证；三语仍 1043、TS/TSX 仍 521、脚本仍 58、6b 仍 1339（计数型 540）、6c 51/798。
> **R158 变更（2026-12-31，本地提交待推送）**：启动图铺满全屏修复——`AppTheme` 增加 `windowDrawsSystemBarBackgrounds=true`、透明状态栏/导航栏、`windowLightStatusBar=false`、`windowLayoutInDisplayCutoutMode=shortEdges`，启动图背景延伸至状态栏、刘海与导航栏区域；不改 JS、主题背景图/遮罩/人物服装。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 Android XML 语法解析；Gradle 资源合并与真机启动效果由 CI Build 验证；三语仍 1043、TS/TSX 仍 521、脚本仍 58、6b 仍 1339（计数型 540）、6c 51/798。
> **R157 变更（2026-12-31，本地提交待推送）**：冷启动启动图改版——固定使用 17 号主题「星梦蓝猫」侧边栏原图作 `windowBackground`（`drawable/splash_background.xml` + `drawable-nodpi/splash_background_image.webp`，fill 铺满），`launch_background` 改为图中夜空紫蓝 `#7E84EF` 供 Android 12+ 系统启动屏兜底；不改 JS 初始化、主题背景图/遮罩/人物服装。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 Android XML 语法解析；Gradle 资源合并与真机启动效果由 CI Build 验证；三语仍 1043、TS/TSX 仍 521、脚本仍 58、6b 仍 1339（计数型 540）、6c 51/798。
> **R156 变更（2026-12-31，本地提交待推送）**：冷启动白屏修复——`AppTheme` 新增 `android:windowBackground=@color/launch_background`（`#4DAF7C` 品牌绿），`values-v31/styles.xml` 为 Android 12+ 同步 `android:windowSplashScreenBackground`，系统启动窗口/启动屏不再露白底；不改 JS 初始化、主题背景图/遮罩/人物服装。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick` 与 Android XML 语法解析；Gradle 资源合并与真机启动效果由 CI Build 验证；三语仍 1043、TS/TSX 仍 521、脚本仍 58、6b 仍 1339（计数型 540）、6c 51/798。
> **R155 变更（2026-12-31，本地提交待推送）**：设置页色板泛化为 20 套主题全局文字色板（`textPalettes.ts`，按五界面最暗中位背景计算，7 token 最低 4.89:1），`buildActiveThemeColors` 将 `c-font` / `c-font-label` / `c-primary-font` / `c-button-font` / 新增成功警告危险文字色 / `c-badge-*` 全部映射到色板，浅灰阶与主色文字、歌词、弹窗标题、侧边栏头部、授权页按钮/错误色、健康弹窗错误色统一接入；背景图与各界面遮罩透明度、人物服装均不变。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`，以及 20 套五界面背景合成后 7 token 最低对比度校验（全部 ≥4.5:1，最低 4.89:1）、切换主题即时刷新全局文字色；三语仍 1043、TS/TSX 仍 521、脚本仍 58、6b 仍 1339（计数型 540）、6c 51/798。
> **R154 变更（2026-12-31，本地提交待推送）**：设置页撤掉整页白底板与额外 padding，改为 20 套主题各自独立的设置页文字色板（`settingsPalettes.ts`，7 token/套，随主题切换），并接入 `SettingsTextContext` 默认主文字色；背景图与遮罩透明度保持不变。压测面：`npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`、`check_docs_consistency`、`check_assertion_ledger --quick`，以及 20 套设置页背景合成后的 7 token 中位对比度校验（全部 ≥4.5:1，最低 4.80:1）、切换主题即时刷新文字色、进入/退出设置页不残染色板、弹窗保持标准主题色；三语仍 1043、TS/TSX 519→521、脚本仍 58、6b 1337→1339（计数型 540）、6c 51/798。
> **R153 变更（2026-12-31，本地提交待推送）**：5 套播放页下横条（900×336）重绘为横构图全身（半躺 + 道具 + 透明薄纱），重新合成 `_play.jpg` 并转 WebP q85；其余界面与代码未动。
> **R152 变更（2026-12-31，本地提交待推送）**：底部播放栏胶囊托盘改 0.10 透明玻璃底（去描边/阴影），三个控制按钮改「水晶透明玻璃」变体（玻璃体 0.14 / 0.20 + 顶部两段高光带 0.41→0.24 / 0.47→0.28 + 左上反光斑 0.50 / 0.55 + elevation 3 投影，无实心底无描边），播放栏背景图可透出；其余组件、配置、图片、三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R151 变更（2026-12-31，本地提交待推送）**：主题图片原件备份 `assets-backup/theme-originals/`（不参与编译），编译件换 WebP q85（38.5→16.2 MB），`index.ts` require 改 `.webp`，G28 门禁适配；`_thumb` / `_sidebar`、配置/代码逻辑、三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R150 变更（2026-12-31，本地提交待推送）**：被拦 6 张（`peach_candy` 主图/设置页、`sea_maid` 主图/设置页、`twin_pearl` 设置页、`night_aqua` 主图）AI 再试仍全拦，改走本地后期光影增强（CLAHE 局部对比 + S 曲线 + 轻微锐化），改动 6 个文件；其余文件与 `_thumb` / `_sidebar`、配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R149 变更（2026-12-31，本地提交待推送）**：20 套主题光影复查，缺 CG 光影的 12 张中补做成功 6 张（`violet_beach` 主图/设置页/播放栏、`twin_pearl` 主图、`candy_ribbon` 主图/设置页），6 张仍被拦保持原状；改动 6 个文件；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R148 变更（2026-12-31，本地提交待推送）**：批次 1（A 组 5 套）补跑「罩杯丰满 + 质感光泽 + 薄纱透视（14/25）+ 胸搭在手臂上（10/10）」，12 个文件改动、6 张原图保持不动，重新裁切合成 `_play.jpg` / `_playerbar.jpg`；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R147 变更（2026-12-31，本地提交待推送）**：批次 2（B 组 5 套）20 个文件补跑「罩杯丰满（16/16）+ 质感优化（24/25）+ 胸搭在手臂上（上横条 4 + 播放栏 4）」，衣服颜色/脸型/构图不变，重新裁切合成 `_play.jpg` / `_playerbar.jpg`；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语仍 1043、TS/TSX 仍 519、脚本仍 58、6b 1337（计数型 538）、6c 51/798。
> **R146 变更（2026-12-31，本地提交待推送）**：批次 2（B 组 5 套：`night_aqua`、`dusk_pink`、`pool_silver`、`starlight_cat`、`moon_velvet`）20 个文件——头部参考重绘新姿势（20/20）+ 3D CG 渲染化（24/25，`night_aqua` 主图被拦保留原图）+ 文胸承托聚拢（25/25，`pool_silver` 上横条方图补边），重新裁切合成 `_play.jpg` / `_playerbar.jpg`；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R145 变更（2026-12-31，本地提交待推送）**：批次 1（A 组 5 套：`violet_beach`、`peach_candy`、`sea_maid`、`twin_pearl`、`candy_ribbon`）25 张主题图先 3D CG 渲染化再文胸承托聚拢（上下横条用 900×900 镜像补边方图出图再裁回；每阶段 3 次止损），19 张有改动、6 张保持原图，实际写入仓库 14 个文件并重新裁切合成 `_play.jpg` / `_playerbar.jpg`；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R144 变更（2026-12-31，本地提交待推送）**：10 套主题 49 张主题图（主图/设置页/播放页/播放栏，`cream_wolf` 主图保留原版）统一做 3D CG 渲染化 + 文胸承托聚拢并重新裁切合成 `_play.jpg`（上横条 900×522 重贴 + 中部渐变重算）/ `_playerbar.jpg`（1200×510）；`_thumb` / `_sidebar` 与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R143 变更（2026-12-30，本地提交待推送）**：9 套主题 16 张躺姿图（上横条 9 张 + 播放栏 7 张）按「胸搭在手臂上」效果微调并重新裁切合成 `_play.jpg` / `_playerbar.jpg`；其余 11 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R142 变更（2026-12-30，本地提交待推送）**：第 10/20 套主题「碧海黑曜」按交接单续做——罩杯逐档放大到审核上限（主图 6 档、设置页 6 档、上横条 8 档、下横条 6 档、播放栏 5 档）+ 质感/皮肤光泽/电影感优化（主图/设置页/上横条/下横条各 1 轮成功；播放栏 4 次尝试均被 `output review not pass` 拦，保留罩杯定稿版）+ 裁切合成；`_thumb`/`_sidebar` 固定原始图未动；其余 10 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R141 变更（2026-12-30，本地提交待推送）**：第 9/20 套主题「粉樱兔梦」按交接单续做——罩杯逐档放大到审核上限（主图 6 档（含前账号 2 档）、设置页 4 档、上横条 4 档、下横条 7 档、播放栏 9 档）+ 质感/皮肤光泽/电影感优化（下横条/播放栏 1 轮成功，设置页/上横条 2 次尝试成功，主图 3 次尝试成功（前两次 `output review not pass` 拦））+ 裁切合成；`_thumb`/`_sidebar` 固定原始图未动；其余 11 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R140 变更（2026-12-30，本地提交待推送）**：第 8/20 套主题「紫夜微光」按交接单续做——罩杯逐档放大到审核上限（主图 5 档、设置页 5 档、上横条 8 档、下横条 3 档、播放栏 5 档）+ 质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）+ 裁切合成；`_thumb`/`_sidebar` 固定原始图未动；其余 12 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R139 变更（2026-12-30，本地提交待推送）**：第 7/20 套主题「银耳猫系」按交接单续做——罩杯逐档放大到审核上限（主图 8 档、设置页 5 档、上横条 7 档、下横条 6 档、播放栏 5 档）+ 质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）+ 裁切合成；`_thumb`/`_sidebar` 固定原始图未动；其余 13 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R138 变更（2026-12-30，本地提交待推送）**：第 6/20 套主题「双生海妖」按交接单续做——罩杯逐档放大到审核上限（主图 8 档、设置页 5 档、上横条 5 档、下横条 4 档、播放栏 4 档）+ 质感/皮肤光泽/电影感优化（五张按固定提示词各 1 轮，全部成功）+ 裁切合成；`_thumb`/`_sidebar` 固定原始图未动；其余 14 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R137 变更（2026-12-30，本地提交待推送）**：第 5/20 套主题「暖冬白绒」按原始图重绘新姿势（原服装不加衣）+ 罩杯逐档放大（设置页回退定稿 v3、上横条 3 档、播放栏 3 档、下横条被外套遮挡无可视变化）+ 质感/皮肤光泽/电影感优化（4 张成功）；主图改用原始图（白底补宽 1080×1920 + 轻度锐化）；`_thumb`/`_sidebar` 固定原始图未动；其余 15 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R136 变更（2026-12-30，本地提交待推送）**：第 4/20 套主题「银纱水岸」按原始图重绘新姿势（原服装不加衣）+ 罩杯逐档放大（按「既大又协调」收尾）+ 质感/皮肤光泽/电影感优化（全部成功）；`_thumb`/`_sidebar` 固定原始图未动；其余 16 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R135 变更（2026-12-30，本地提交待推送）**：第 3/20 套主题「海盐白裙」按原始图重绘新姿势（原服装不加衣）+ 罩杯逐档放大（按「既大又协调」定稿，下横条回退 v21）+ 质感/皮肤光泽/电影感优化（全部成功）；`_thumb`/`_sidebar` 固定原始图未动；其余 17 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R134 变更（2026-12-30，本地提交待推送）**：第 2/20 套主题「晨白奶蓝」重绘新姿势 + 罩杯逐档放大到上限 + 衬衫透视感加深（设置页被拦未加深）；`_thumb`/`_sidebar` 固定原始图未动；其余 18 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R133 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」人物质感/皮肤光泽/电影感优化（主图、设置页、播放栏、播放页下横条）；播放页上横条被审核拦保持 R132 版；`_thumb`/`_sidebar` 固定原始图未动；其余 19 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R132 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」按真实罩杯字母顺序逐级放大到审核上限，到限后调胸型形状与饱满度范围（主图/设置页/播放栏/播放页下横条各再进一轮）；播放页上横条被审核拦保持 R131 版；`_thumb`/`_sidebar` 固定原始图未动；其余 19 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R131 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」播放页下横条 900×336 改为仰躺正面朝上全身（头右脚左、全身入镜），上横条 900×522 俯卧托腮全身不变，y=0 与 y=1171、中部 28%–60% 留空；其余图片与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R130 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」主图/设置页/播放栏罩杯再放大一档（F 杯更坚挺圆润，继续加大被审核拦）；播放页上下横条、`_thumb`/`_sidebar` 固定原始图未动；其余 19 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R129 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」主图/设置页/播放页/播放栏上围放大到审核允许上限；播放页上下横条改为全身入镜（上横条 900×522 俯卧托腮全身、下横条 900×336 侧躺撑头全身），y=0 与 y=1171、中部 28%–60% 留空；`_thumb`/`_sidebar` 固定原始图未动；其余 19 套与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并回归播放页上/下人物全身显示且不压专辑/标签/控制区；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R128 变更（2026-12-30，本地提交待推送）**：20 套主题的主题选择页小缩略图 `theme_<id>_thumb.jpg`（180×320）全部改由各主题未修改的原始图（同 `_sidebar` 原图）裁切生成；`_sidebar` 保持 R125 原始图不动，并明确二者永久固定为原始图、以后修改不再改；其余图片、配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并回归主题选择页 20 套缩略图显示正常；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R127 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」改用原始图头部裁切参考 + 原服装（粉色亮面金属三角分体沙滩装、金色细带）+ 仅加一层透明薄纱重绘新姿势——主页 1080×1920 正面站立、缩略图 180×320、设置页 900×1920 侧身背手回眸、播放页 900×1920（上横条 900×522 俯卧托腮 + 下横条 900×336 仰躺正面朝上，y=0 与 y=1171，中部 28%–60% 留空）、底部播放栏 1200×510 侧卧头朝右；R126 裁切版作废；其余 19 套主题与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归该套主题五个界面显示与安全区（专辑 28%–60%、标签/控制区不被压）；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R126 变更（已作废，被 R127 取代）（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」全部界面改为直接用 R125 上传的原始图裁切（原服装：粉色亮面金属比基尼、金色细带）——主页 1080×1920、缩略图 180×320、设置页 900×1920、播放页 900×1920（上横条 900×522 + 下横条 900×336，y=0 与 y=1171，中部 28%–60% 留空）、底部播放栏 1200×510；其余 19 套主题与配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归该套主题五个界面显示与安全区（专辑 28%–60%、标签/控制区不被压）；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R125 变更（2026-12-30，本地提交待推送）**：20 套带图主题的侧边栏背景 `theme_<id>_sidebar.jpg` 全部改回未修改的原始图（用户上传 20 张原始图，按主题逐一匹配后原样写入，仅 WebP→JPG 转码，不裁切/不缩放/不调色/不重绘）；首页主背景、缩略图、播放页、设置页、底部播放栏不变，配置/代码/三语未动；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归 20 套主题逐套切换侧边栏、确认显示为各自原始图且遮罩滑块正常；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R124 变更（2026-12-30，本地提交待推送）**：第 1/20 套主题「粉桃晴夏」四张分界面全部 AI 重绘新动作（保持原服装：粉色比基尼外披白色半透明短袖衬衫）——设置页站立背手侧转、侧边栏一手遮阳一手叉腰站姿、播放页上人物俯卧托腮 + 下人物仰面平躺沙滩（俯视正面朝上）（校正到 27.2% 窗沿 / 61%–78.5% 安全区、中部 28%–60% 留空）、播放栏俯卧托腮头朝右、首页主图与缩略图改为正面站姿新绘并定为原图；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归该套主题切换、四个分界面人物互不相同且不压专辑/标签/进度/控制区、播放栏头朝右、无手机边框/白边；三语 1043、TS/TSX 519、脚本 58、6b 1337 不变。
> **R123 变更（2026-12-30，本地提交待推送）**：9 套主题设置页/侧边栏恢复原图轻改构图；播放页/底部播放栏重新生成透明薄纱/最小面积衣物版本，保持播放页上下双人物不同动作表情与 27.2%/61%–78.5% 安全区、中部 28%–60% 留空、播放栏侧卧头朝右；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归 9 套主题逐套切换、原图服装显示、透明薄纱不遮挡专辑/标签/进度/控制区、无手机边框/白边；三语 1043、TS/TSX 519、脚本 58、6b 1337（新增 1 篇主题图片说明文档）不变。
> **R122 变更（2026-12-30，本地提交待推送）**：9 套主题 36 张分界面背景改为 AI 重绘真实动作/姿势/表情（6 套采用白色薄纱上衣+白短裙+过膝袜固定造型过审，3 套基于已通过参考继续生成）；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归这 9 套主题逐套切换、播放页上下人物不压专辑/标签/进度/控制区、底部播放栏侧卧头朝右、设置页人物居中、侧边栏独立姿势且无手机边框/白边；三语 1043、TS/TSX 519、脚本 58、6b 1336 不变。
> **R121 变更（2026-12-30，本地提交待推送）**：全量扫描 122 张图片并清除旧四套主背景/缩略图中的 AI 加衣（`milk_room` 短裤、`silver_lace` 披肩/袖子），四套首页恢复原图裁切；20 套主题 80 张分界面背景重做为专属侧卧/站姿（播放页专辑上下双人物横置侧卧、底部播放栏侧卧头朝右、设置页站姿微倾、侧边栏横置侧卧，每套独立朝向/镜像/比例）；人物仅对原图抠图做旋转/镜像/微倾/等比缩放，不改服装与身体比例。压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates` 与文档一致性，并在真机回归 22 套主题逐套切换、播放页上下人物不压专辑/标签/进度/控制区、底部播放栏头朝右侧卧、设置页与侧边栏姿态区分、首页原图不变；三语 1043、TS/TSX 519、脚本 58、6b 1336 不变。
> **R120 变更（2026-12-29，本地提交待推送）**：全部 20 套带图主题 80 张分界面背景回用原图人物原服装并重排播放页上下间距；主题选择页改 21 张 180×320 专用缩略图（`BG_THUMB_IMAGES` + `resizeMethod="resize"`），修复快速切换/拖动透明度滑块时的旧主题回写；压测面沿用 `npm run preflight`、`tsc --noEmit`、ESLint、`check_truth_gates`（G28 含缩略图）与文档一致性，并在真机回归 22 套主题逐套连续切换、缩略图与五类背景正确显示、播放页无遮挡、设置页人物居中；三语 1043、TS/TSX 519、脚本 58、6b 1336 不变。
> **R119 变更（2026-12-29，本地提交待推送）**：新增 16 套内置主题（内置主题 6→22，带图主题 20 套，每套 5 张图共 80 张），`createThemes.js`/`themes.ts` 与 `index.ts` 资源映射补齐，G28 改为动态提取含 `playerbar-bg-image` 的主题逐套校验；压测面沿用 `npm run preflight`（含 `tsc --noEmit`、ESLint、`check_truth_gates`、文档一致性），并在真机回归 22 套主题逐套切换、主题选择页缩略图与主背景正确、每套播放栏/侧边栏/播放页/设置页背景正确加载、五套遮罩滑块对每套主题松手即时生效、无背景图主题（绿意盎然/近墨者黑/自定义无图）回退正常；三语 1027→**1043**（新增 16 个主题名键）、TS/TSX 仍 **519**、脚本仍 **58**、6b 仍 **1336** 条。
> **R118 变更（2026-12-29，本地提交待推送）**：底部播放栏新增独立「遮罩浓度」滑块（`theme.playerbarBgOpacity` 默认 60，`PlayerBar` 改消费 `playerbar-bg-overlay-opacity`，替换固定 0.62），四套设置页背景人物上移至画面垂直中部；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint、`check_truth_gates`（G28 扩为播放栏遮罩字段与五套滑块）与文档一致性检查，并在真机回归四套主题来回切换、五个滑块松手即时生效、无播放栏背景图主题不显示该项、设置页人物居中且不被文字列表严重遮挡；三语 1026→**1027**、TS/TSX 仍 **519**、脚本仍 **58**、6b 仍 **1336** 条。
> **R117 变更（2026-12-29，本地提交待推送）**：按 b35 真机截图实测空隙重排四套播放页双人物背景（上方人物在标题下方、封面顶沿探头约 14%–30%；下方坐姿人物位于封面下沿与音质标签之间约 61%–79%），仅图片资源变化，不改主题配置/页面/三语/门禁；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint 与文档一致性检查，并在真机回归四套播放页标题栏、封面、标签与上下人物无重叠；三语仍 **1026**、TS/TSX 仍 **519**、脚本仍 **58**、6b 仍 **1336** 条。
> **R116 变更（2026-12-29，本地提交待推送）**：四套主题播放页背景替换为上下双人物构图（上方人物封面顶沿探头枕手 + 下方人物全身站立，仍 900×1920），仅图片资源变化，不改主题配置/页面/三语/门禁；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint 与文档一致性检查，并在真机回归四套主题播放页封面与双人物显示效果；三语仍 **1026**、TS/TSX 仍 **519**、脚本仍 **58**、6b 仍 **1336** 条。
> **R115 变更（2026-12-29，本地提交待推送）**：四套内置主题新增侧边栏 / 播放页 / 设置页专属背景（12 张 900×1920，合计约 1.7MB），`createThemes.js`/`themes.ts` 与 `buildActiveThemeColors` 输出 `sidebar-bg-image`/`play-bg-image`/`settings-bg-image` 及分界面遮罩字段；`PageContent` 支持 `bgImage`/`bgOverlayColor` 覆盖，播放页（竖/横）与设置页按 `navActiveId` 切换，侧边栏 `ImageBackground` + 主题遮罩字段；主题设置独立为设置首页首项；新增 `theme.sidebarBgOpacity`/`theme.playBgOpacity`/`theme.settingsBgOpacity` 三套滑块（与主界面 `theme.bgOpacity` 独立），需回归四套主题来回切换、四界面滑块松手即时生效、绿色/近墨者黑/自定义主题回退；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint、`check_truth_gates`（G28 扩为四类背景图/分界面遮罩/主题设置页）与文档一致性检查；三语 1023→**1026**、TS/TSX 仍 **519**、脚本仍 **58**、6b 仍 **1336** 条。
> **R114 变更（2026-12-29，本地提交待推送）**：四套内置主题底部播放栏接入专属 1200×510 侧卧背景图，`createThemes.js`/`themes.ts`/`buildActiveThemeColors` 输出 `playerbar-bg-image`，`PlayerBar` 使用 `ImageBackground` + 0.62 浅色遮罩保证可读；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint、`check_truth_gates`（G28）与文档一致性检查；三语仍 **1023**、TS/TSX 仍 **519**、脚本仍 **58**、6b 1335→**1336** 条。
> **R113 变更（2026-12-29，本地提交待推送）**：主题新增「背景遮罩浓度」设置（0–100%，仅缩放全屏 `c-main-background`，卡片/弹窗保持可读），调整晨白奶蓝/海盐白裙/银纱水岸默认遮罩；通知栏小图标改用全透明图标，避免 HyperOS 在封面右下角叠出默认播放三角/品牌角标（状态栏通知图标随之不可见）；三语 1022→**1023**、TS/TSX 518→**519**、脚本仍 **58**、6b 1334→**1335** 条。
> **R112 变更（2026-12-29，本地提交未推送）**：新增四套整套主题并接入皮肤系统（背景染色、按钮圆角/描边、图标柔光、播放栏/弹层圆角与播放控制键专属配色）；压测面沿用 `npm run preflight`、`tsc --noEmit`、改动文件 ESLint、三语文案/门禁与文档一致性；三语 1018→**1022**、TS/TSX 仍 **518**、脚本仍 **58**、6b **1334** 条。

> **R111 变更（2026-12-29，本地提交未推送）**：主题系统精简与自定义主题：内置主题仅保留「绿意盎然」「近墨者黑」，旧主题 id 迁移回退；新增自定义主题编辑（名称 / 主色预设与 RGB 滑块 / 深色模式 / 背景图选择与移除，背景复制到私有 `theme_images` 并清理旧图，保存即刻应用）；压测面沿用 `npm run preflight`、三语文案/门禁与文档一致性，三语 1021→**1018**、TS/TSX 517→**518**、脚本仍 **58**、6b 1333→**1334**。

> **R110 变更（2026-12-29，本地提交未推送）**：删功能残留清理与数据同步整体下线：活跃清缓存页补回权限/通知/电池提醒重置并修正 PRM15 假绿；删除不可达设置 UI 与死 i18n/常量/注释；恢复「不喜欢」规则管理入口（设置→列表）；移除 `plugins/sync` 等同步链路与启动连接，旧同步存储键启动清理；压测面沿用 `check_permissions_flow`（PRM15 改查活跃 CleanCache）、`npm run preflight` 与文档门禁，三语 1099→**1021**、TS/TSX 558→**517**、脚本 59→**58**、6b 1378→**1333**。

> **R109 变更（2026-12-28，本地提交未推送）**：在线歌曲长按菜单仅保留 播放/下载/添加列表/分享歌曲（移除 稍后播放/歌曲详情/清理缓存/不喜欢 项），三语 `add_to` 文案更名；仅菜单 UI/文案与死代码收敛，不改播放/下载/队列/缓存逻辑；压测面沿用既有 preflight、列表覆盖回滚与播放核心回归，无新增压测项。
>
> **R108 变更（2026-12-28，本地提交未推送）**：彻底移除 App「试听列表」（defaultList）：点击歌曲改走 TEMP 播放列表（搜索页补 onPlayList），移除后端状态/持久化/备份导出中的试听列表与 `@list__default` 清理，旧备份与旧同步 payload 的 default 条目忽略；压测面沿用歌单导入/同步回归并扩展 `check_list_overwrite_rollback.js` **5/0**（新增旧 payload defaultList 忽略）；三语 1100→**1099**。
>
> **R107 变更（2026-12-27，已推送并发布 v1.9.4-b24）**：App 权限流程审计修复：首启权限迁到协议同意且授权解锁后（仅 Android 10- 说明一次并持久化暂不），Manifest 移除未使用 `READ_MEDIA_*`；Android 11+ 所有文件访问与安装未知应用直达对应设置页、返回前台自动重查继续；`ChoosePath`/下载设置/下载目录/本地扫描权限口径统一，永久拒绝可去设置；扫码相机被拒直达相机设置；移除首启自动隐藏电池优化提示并迁移旧标记；清缓存同步重置启动提示。三语 1093→**1100**；新增 `check_permissions_flow.js` **16/0**（PRM1~PRM16，已进 CI checks），压测面新增权限弹窗时序/暂不持久化/设置返回自动继续/永久拒绝跳设置/安装未知应用/相机拒绝/电池迁移回归；`check_*.js` 59、6b 1377 条。
> **R106 变更（2026-12-26，本地提交未推送）**：播放全流程审计全量修复：取链代次取消与晚到 URL 守卫、25s 首曲看门狗、可取消失败 5s 定时器与重试分类上限、URL 缓存 TTL（高音质 30min / 128k 6h）+旧裸字符串失效+子源停用清理、跨档缓存命中回传实档、预加载代际锁、队列镜像同步、切歌进度保存遵循开关；音源仓同版修订跨档缓存回退 + 过期缓存强制验真。新增 App `check_playback_flow_repair.js` **10/0**（PF1~PF10，已进 CI checks）与源仓 `playback-cache-repair.js` **4/0**（C1~C3，已进 `npm test`）；压测面新增播放缓存/取消竞态/看门狗定时器清理/预加载异常释放锁回归。
> **R105 变更（2026-12-23，本地提交未推送）**：App 下载功能审计 D1~D18 全量修复：attemptId 代次隔离、FileProvider 兜底、Android 11+ 全文件权限预检与写探针、仅网络退避重试、授权门禁/激活唤醒队列、健康 context=download、下载列表回传子源/音质/试听、同名冲突短后缀、目标卷空间预留、单 SectionList、QualitySelect 空态禁用、启动自动继续开关；三语 1089→**1093**（`dl_*` 107）；独立探针 15/0、下载既有检查全绿；压测面沿用 S18 下载/片段链路并新增下载竞态/权限/空间/授权队列回归。
> **R104 变更（2026-12-23，本地提交未推送）**：App 音源健康审计全量修复：主状态消费源 `eligible`（故障域熔断/档位短路/预览冷却/未知兜底）、逐平台受限与 `_platformRisk` 展示、真机摘要 fragment 单列 `preview` + chain `by_context`、启动恢复竞态（8 个 health action 等待 restore）、手动刷新 loading 快于 trend、暂停源点击恢复启用、凭据仅清除需显式标记/只提交变更键、6 源三语名称、日志倒序读到 limit 即停；三语 1075→**1089**；`ui_mapping` 16/0、`digest` 13/0、`source_config_contract` 36/0。
> **R103 变更（2026-12-23，本地提交未推送）**：衔接音源 v10.6.0：`qishuiFallback` 默认关闭（默认开启 16），App 健康页 `DEFAULT_OFF` 展示与源管理开关回归；`health-daily` 默认启用源连续 ≥3 天全失败治理章节与 `defaultFailStreaks`；App 零代码改动（三语仍 1075 键），仅文档同步。
> **R102 变更（2026-12-23，本地提交未推送）**：衔接音源 v10.5.0：三语新增凭据配置 UI/错误码 11 键，三语 1064→**1075**；App `check_source_config_contract` 扩 SC26（合法更新/空串清空）与 SC27（非法值整次不提交）32 通过 / 0 失败；凭据只写不读、响应/日志掩码；源侧共享基础设施域名到期 30/14/7 天三级预警（V7 四档分档 + health-daily 章节/JSON）。
> **R101 变更（2026-12-23，本地提交未推送）**：衔接音源 v10.3.0：三语新增 1 个源标签 `health_source_yunmgeKw`（云萌阁酷我），三语 1063→**1064**；源侧 25 登记/23 上链/2 观察、默认开启 19，新增 kw 链尾候选 `yunmgeKw`（仅 128k/320k/flac、song_id/歌名/歌手/时长校验、511/429 限流归一），App 平台枚举/运行时零改动；源健康面板/源管理联动文案三语对齐，压测面沿用 R95/E16。
> **R100 变更（2026-12-22，本地提交未推送）**：衔接音源 v10.2.0：三语新增 1 个源标签 `health_source_baimusicWy`，三语 1062→**1063**；源侧 24 登记/22 上链/2 观察、默认开启 18，新增 wy 链尾候选 `baimusicWy` 与 CXZJA 514 限流归一，App 平台枚举/运行时零改动；源健康面板/源管理联动文案三语对齐，压测面沿用 R95/E16。
> **R90 底座变更（2026-11-28，已发布 v1.9.3-b1）**：上游 v1.9.3 已合入，App 代码基线由 `v1.9.2-b212` 推进到 `v1.9.3` 底座（已发布 `v1.9.3-b1`，CI `46126896696` success · 5m1s）。压测面新增：歌词时间标签 1 位毫秒（`.1` / `.12`）解析、wy 歌单 eapi 加载与带 token/不带 token 两种 cookie 路径、kg 搜索结果子项去重、歌词 `globalOffset` 偏移生效（原 `offset` 参数）、音频卸载开/关两态启动与播放（RNTP `3d5bae3`）。
> **R99 变更（2026-12-22，本地提交未推送）**：衔接音源 v10.1.0：三语新增 1 个源标签 `health_source_kugouOfficial`，三语 1061→**1062**；源侧 23 登记/21 上链/2 观察、默认开启 17，新增 kg 直连源 / 落月 24bit / 汽水 WAV flac，App 平台枚举/运行时零改动；源健康面板/源管理联动文案三语对齐，压测面沿用 R95/E16。
> **R98 变更（2026-12-20，随本次推送构建）**：衔接音源 v9.14.0：三语新增 3 个网易补源标签（`health_source_cxzjaWy`/`bileizhenWy`/`nanorockyWy`），三语 1058→**1061**；源侧 22 登记/20 上链/2 观察、默认开启 16 不变 App 平台枚举；源健康面板/源管理联动文案三语对齐，压测面沿用 R95/E16。
> **R97 变更（2026-12-18，本地提交未推送）**：播放器仓 + 音频焦点 9 项修复配套压测/回归：RNTP 策略门禁 67→**85 条**（新增 USER_PLAY duck 恢复、duck 期间基准更新、restoreDuck、无限复核等），`check_pending_slots` 24 条、`check_resume_cancel_callsites` 9 条；App `check_volume_fade` 40→**41**（用户音量桥 vs 程序音量分流），`check_player_utils_runtime` 7→**9**（三条桥分流 + 未初始化守卫）。
> **R95 变更（2026-12-18，随本次推送构建）**：衔接音源 v9.9.0：`check_source_platform_label` 三语补 4 个新源标签（`nianxinMcp`/`miguOfficial`/`qishuiFallback`/`kuwoStream`），三语 1054→**1058**；`check_source_contract` / `check_source_platform_label` / `check_source_health_persistence` / `check_cross_repo_linkage` 全量复跑；源侧 19 登记/17 上链/2 观察与 FLAC 24bit 判档不改变 App 平台枚举（qs 为源侧五平台兜底）。
> **R94 变更（2026-12-17，本地提交未推送）**：衔接音源 v9.8.0 联动：S8 事件脱敏补 `eventId` 保留断言（条数不变）；S11 配置 41 键（32 数字 + 9 布尔）；S13 源健康持久化补限流三字段往返/非法拒绝（17→18）；S18 源标签契约补 preload 交付事实/UI 本地化/getSourceNameKey（9→13）；三语 1049→1054。
> **R91 变更（2026-11-30，已发布 v1.9.4-b1）**：仅底座版本跟随，压测面不变。新增必测项：**「设置里打开音频卸载 → 杀进程重启 → 仍为开启」**，实证上游 #1225（每次启动被置关）不在本仓复现；再补一轮「关闭 → 重启 → 仍关闭」。
>
> **基线（唯一真值，2026-11-24）**：App **v1.9.2-b212**（R89 `edb97fbd` 已推送；b211 为 R88 `8a84dc43` 发布点；CI `45332568649` success · 4m6s）；源仓 **v9.3.3**（`ae13b6d`，已推送，产物 **400561 bytes / 7725 行**，错误码 **19** 个）；RNTP **`669d2ab`**（v2 分支；焦点 **67** 条 + 代次簿记 **24** 条，R85 已复跑）；telemetry `main`（HEAD `d4b9864`，代码基线 `5cdfe31`，其余为每日数据提交；公开仓，`ingest` **41/41** = 审计 9 + 压测 29 + T5 2 + 完整性 1）。
>
> **R81 新增压测面（2026-11-23）**：真机引擎 invariant 面 —— 产物可执行代码（去注释）`Date.parse` 与 `new Proxy` 均须为 0、必须含纯算术 `parseYmdToMs`；`parseYmdToMs` 对闰年（2024-02-29）/跨纪元（1969-12-31，负毫秒）/非法输入（2026-13-01、2026-11-32）与 `Date.parse` 逐例等价。守卫脚本 `test/audit/r81-proxy-compat.js`（源仓，6 条），已并入源仓 `npm test`；App 侧以 `MUSIC_SOURCE_GUIDE` v9.3.1 与构建闸门（`SRC_VER` == `豆包定制 vX`）覆盖。

> **R83 新增压测面（2026-11-23）**：①**复核窗口滚动**——`r83-governance` R5 时间注入：`2026-12-08`（旧 14 天集体过期日的次日）必须 `ok:true`，`2027-01-02` 必须报「已超复核窗口 30 天」；R1/R2 断言所有带 `reviewAt` 的项都声明 7~365 整数窗口。②**引擎能力自检**——E2 用「读 `Date["parse"]` 即抛 `proxy: inconsistent get`」的宿主模拟，`probeEngineCapabilities` 必须捕获且不冒泡（真机 wrapper 升级引入新 invariant 的第一道观测）。③**更新完整性**——`check_builtin_sdk_contract` A7 把 `sha256.ts` 编译后与 Node crypto 逐例对照（空串 / `abc` / 中文 / emoji / 孤立代理项 / 10k 长串）；A8 静态锁「先校验后覆盖」与 manifest 缺失 fail-open。④**六平台矩阵**——M1~M6 用真实接口形状样本跑 `handleResult`/`filterData`，缺 `source`/`songmid` 即红（mg 注入缺 `source` 实测 13/1）。⑤**基线回填**：源仓 v9.3.3（产物 **400561 bytes / 7725 行**，错误码仍 **19**；manifest 已由 CI `sign-release` 重签）。
> **R82 新增压测面（2026-11-23）**：①**au 内置 SDK 契约执行级**——`scripts/check_au_source_contract.js` A1~A6 用 `vm.runInNewContext` 抽真实 `filterData` 跑样本（执行级，不是文本猜测），必须 6/0；红向 `AU_CHECK_ROOT=<旧三文件根>` 必须 0/6；A6 专锁「两条 au 结果去重后仍为 2 条」——塌一即整页只显示一首（R82 P0 原症状）。②**多镜像并发取版本最高**——`Source.tsx` 必须 `Promise.all(SOURCE_UPDATE_URLS)` 收集全部合法脚本后用 `compareSourceVersions` 取最高，禁「顺序 for + 首个成功即 break」：jsdelivr `@master` 的旧缓存会把 4 个镜像里最高版本骗成旧版本，误判「已是最新」；最坏耗时应为「并发 15s 窗口」，而非「4×15s 顺序超时」。③**基线回填**：源仓 v9.3.2（产物 **397273 bytes / 7654 行**，R82 仅订正 `35-source-switch` 注释归因 K41/K42 + 登记 K43 治理提醒，**无行为变更**，故错误码仍 **19** 个；manifest 待 CI `sign-release` 重签）。
>
> **R71~R74b 新增压测面（本轮并入）**：①**全仓裸 console 归零**（60 处 / 36 文件 → `logger`，`no-console` 覆盖 `src/**/*.ts(x)`，S24）；②**`logger` 写盘 IO 成本**（`logger.info/error` 对 `tag==='PlaySource'` 强制写盘、每处 4~6 次 RNFS 调用，切源常规路径已把两条降 `debug`，S25）；③**错误码由 18 增至 19**（`UNSUPPORTED_ACTION`，音源未知源 action 归一，S12/S20 须同步）。
>
> **目标**：推送/发布前，用可重复的纯 Node/内存 FS 压力用例，证明大事件量、窗口边界、覆盖不足、隐私、日志目录、状态机、持久化、跨仓契约、**音质政策联动**下「不崩、不越界、不泄露、不把失败伪装成通过」。

## 1. 分组与边界（一表到底）

| # | 检查 | 脚本 | 条数 | 主要边界 | 通过标准 |
|---|---|---:|---|---|---|
| S1 | 诊断压力 | `check_health_diagnostics_stress.js` | 14 | 10000 条事件、5MB 截尾、200 错误码、脱敏 | 14/0 |
| S2 | 诊断深度 | `check_health_diagnostics_deep.js` | 51 | 统计口径、1h/24h/7d 窗口、10 万条聚合 | 51/0 |
| S3 | 诊断视图 | `check_health_diagnostics_view.js` | 25 | 折叠态、四层分组、1 万次构建 | 25/0 |
| S4 | 日志目录 | `check_log_directory.js` | 15 | 公共优先、500 文件回迁、1 万次补齐 | 15/0 |
| S5 | 状态分类重构 | `check_health_status_refactor.js` | 19 | 手动/自动/休眠/播放摘除、288 结构全枚举、**业务否定分流（HS15~HS19，R71d 起）** | 19/0 |
| S6 | 4 主状态+reason | `check_health_state_v2.js` | 7 | 4 主状态、reason、UI 消费 | 7/0 |
| S7 | UI 映射 | `check_health_ui_mapping.js` | 16 | 文案/颜色、质量矩阵、三语、资格裁决、平台风险、凭据弹窗 | 16/0 |
| S8 | 事件链路 | `check_health_event_pipeline.js` | 11 | eventId 去重/持久水合、traceId、脱敏、source_skip/软拒绝 | 11/0 |
| S9 | 持久化 v2 | `check_health_persistence_v2.js` | 9 | v1 拒绝、容量/版本边界 | 9/0 |
| S10 | 异常聚合 | `check_health_anomaly_v2.js` | 8 | 异常分级、错误码分组 | 8/0 |
| S11 | 配置契约 | `check_source_config_contract.js` | 36 | 41 键、数字/布尔边界、资格裁决、pickChangedUpdates | 36/0 |
| S12 | 音源契约 | `check_source_contract.js` | 17 | **15 action（含 cancelMusicUrl）+ au 默认下线 + SF-02/SF-09**、v2 envelope、fallbackOwner | 17/0 |
| S13 | 源健康持久化 | `check_source_health_persistence.js` | 19 | v2 导出/恢复、拒绝敏感字段、限流三字段、canonical 拒收不回退 | 19/0 |
| S16 | 请求档矩阵 | `check_quality_request_runtime.js` | 12 | 自定义源/内置源双裁剪、片段缓存回读 | 12/0 |
| S17 | 播放预算失败段 | `check_playback_budget.js` | 21 | 24s 预算、attempts 落盘、失败段不丢档 | 21/0 |
| S18 | 片段/下载/播放服务 | `check_source_platform_label`、`check_player_service_runtime`、`check_download_persistence`、`check_download_restore_runtime` | 13+10+3+3 | 试听标签、片段不回报成功、恢复不丢任务 | 各 0 失败 |
| S19 | 跨仓健康态往返 | `check_cross_repo_health_roundtrip.js` | 4 | 旧版本快照按数值比较接受、白名单不放宽结构 | 4/0（需双仓） |
| S20 | 口径门禁（含计划唯一/SDK/超时清理/主题四类背景图/分界面遮罩/主题设置页） | `check_truth_gates.js` | 15 | 版本/脚本数/依赖 sha/**G21**/**G22**/**G23**/**G27**/**G28** | 15 断言（**13 个 G 编号**，编号不连续）全一致 |
| S21 | 真机摘要上报 | `check_health_digest.js` | 13 | 5000 事件/24h 窗口、probe 不计播放、失败明细 200 截断、20h 节流、队列 7 条 7 天、Issue 围栏格式、无硬编码凭据、三语键、**单飞锁**、**报告体字段白名单（D1~D3）** | 12/0 |
| S22 | telemetry 入库契约（跨仓） | `lx-telemetry/test/*.test.js` | 41 | 审计 9 + 压测 29 + T5 2 + 完整性 1：合法入库/去重/围栏/非法字段/48KB 边界/深嵌套/1000·10000 行吞吐 | 41/0 |
| S24 | **全仓裸 console 归零（R74）** | `check_log_redaction` + `eslint . --ext .js,.jsx,.ts,.tsx`（`no-console` 覆盖 `src/**/*.ts(x)`） | 4 | 唯一合法出口为 `logger.ts:48` 的 `console.warn`（带 `eslint-disable-next-line`）；其余 `src` 下 `console.*` 一律 0；`scripts/` 与 `src` 同一 lint 面，本地只跑 `eslint src` 会漏 | 4/0 + eslint 全仓 rc0 |
| S25 | **`logger` 写盘 IO 成本（R74b）** | `check_log_redaction` 的 G3 + 人工代码走查 | —（走查项，不产断言） | `tag==='PlaySource'` 时 `info/error` 走 `force=true` 绕过 `enableDebugLog`，每次 4~6 次 RNFS 调用；**切源常规路径的 `try toggle to` 必须是 `debug` 不是 `info`** | 走查结论：`music/utils.ts` 两处已为 `debug`；G3（`logger.ts:48` 唯一 `console.warn`）由 S24 的 `check_log_redaction` 4/0 覆盖 |
| S26 | **状态分类 12 reason 全枚举（E14 / R75）** | `check_health_state_enum.js` | 22 | 12 个 reason 逐个可达 + 优先级链（USER_OFF > PLAY_DEAD > 无样本 > rateLimit > open/half-open）+ 4 主状态 tone/key + 288 组合 | 22/0 |
| S27 | **错误码文案全覆盖（E15 / R75）** | `check_error_code_map.js`（跨仓） | 10 | 源仓 19 码 ↔ App `FAIL_CODE_I18N_KEY` ↔ 三语；`UNSUPPORTED_ACTION` 必须有独立文案；历史别名同键；unknown 兜底 | 10/0 |
| S28 | **持久化往返压力（E22 / R75）** | `check_persistence_roundtrip.js` | 8 | 1/5/20 轮 save→restore 等价、指纹缓存不重复写、controls 不混入健康 key、v1/v3 拒收、TTL 6天/8天、超容量 | 8/0 |
| S29 | **离线授权压力/边界（R92 / R175）** | `check_license_stress.js`（执行体 `scripts/license/stress-worker.mjs`） | 19 | LS1 2000 次验签 / LS2 2000 次单字符篡改必拒 / LS3 200 并发一致 / LS4 2000 条吊销清单×1000 次查询 / LS5 1MB 垃圾 / LS6 10 万字符备注 / LS7 500 组随机 fuzz / LS8 seq 边界含 NaN 回滚 / LS9 1 万设备码派生 / LS10 20 轮 100KB 往返 / LS11 原型污染 / LS12 10MB 输入 / LS13 中文 emoji / LS14 两段码拼接 / LS15 过期矩阵 / LS16 seq=2³¹+他人签名 / LS17·LS18 静态守 O(n²) 回退 / **LS19 大升级策略（5000 授权+5000 设备+100 版本）验签解析判定 + defaultAllow=true 强制拒绝** | 19/0 |
| S31 | **音质全流程缓存/竞速/置信度（R165）** | App `check_playback_flow_repair` / `check_player_utils_runtime` / `check_playback_ownership_runtime` / `check_player_core_runtime` + 源仓 `r165-quality-flow` / `playback-cache-repair` | 11+10+21+15 / 6+6 | 严格同档缓存（跨档不得命中）、缓存无置信度回退 unknown、切音质重取并保持暂停/进度、慢速真无损不被降档候选抢跑、未验真不写缓存、音质标签待确认/估算展示 | App 全绿；源仓 6/0 + 6/0；真机切音质回归 |
| S30 | **音频焦点策略与音量桥（R97）** | RNTP `check_audio_focus_policy.js` + App `check_volume_fade` / `check_player_utils_runtime` | 85+41+9 | 长打断无限复核、stop/切歌复位、USER_PLAY 恢复 duck、duck 基准更新与 restoreDuck、噪声事件安全、缓冲态续播、焦点开关清理、用户/程序音量分流 | 85/0 + 41/0 + 9/0；探针 FocusFixProbe 7/7、fix_wiring_probe ALL PASS |
| ~~S23~~ | **在线更新链路压力（已下线）** | 三脚本已随「V9.3 在线更新体系整体下线」删除：`check_source_signing.js` / `check_source_update_fetch.js` / `check_source_update_apply.js` 均不存在 | — | 验签（未知 keyId/假签名/篡改）、传输链（404/size/sha256/开关关闭）、落地（就地覆盖/零写入/回滚四态）全部不再适用；「更新音源」回归单文件拉取 + 多镜像兜底 | 不再执行（保留行以免口径断档） |

**合计：S1~S22 + S24 + S26~S30 有效项 **511 条**（含 S22 的 41 条与 S30 的 85 条；S23 已下线、S25 为走查项，均不计入合计）。**

## 1b. 待补套件（历史归档：承接原 `STRESS_PLAN_v1.9.2-b118.md`，2026-11-15 删除前承接）

原 b118 草稿按「8 层 22 套」扩展，其中大部分与上表重合（E1~E4/E9~E13 即 S 系列，E17 已由 S17 覆盖）。**仍未覆盖**的是下面这些：

| ID | 套件 | 层 | 目标条数 | 现状 | 主要边界 |
|---|---|---|---:|---|---|
| E14 | 状态全枚举穷举 `check_health_state_enum.js` | L2 映射 | 22 | **已落地 22/0（R75，见 S26）** | 4 主状态 × reason × 手动/自动 × 播放态全组合（对应 G-A02） |
| E15 | 错误码 **19** 全映射 `check_error_code_map.js` | L6 契约 | 10 | **已落地 10/0（R75，见 S27）**；并补 `player_error_unsupported` 三语文案 | **19** 个 `ERROR_CODES`（含 R71d 新增 `UNSUPPORTED_ACTION`）全部有中文文案（与 G-A01 同源） |
| E16 | 三语 × 状态 × tone 渲染矩阵 `check_i18n_matrix.js` | L2 映射 | 12 | 待建 | 1064 键 × 三语 × tone 组合渲染 |
| E18 | 播放所有权运行时 `check_playback_ownership_runtime.js` | L7 运行时 | 21 | **已落地 21/0**（原「未纳入矩阵」已收回） | `fallbackOwner` 所有权交接 |
| E19 | 下载器队列压力 `check_download_queue.js` | L7 运行时 | 12 | 待建 | 并发队列、暂停/恢复、失败重排（对应 G-A03） |
| E20 | 类型与语法全量 | L8 长稳 | 5 | **已被 `preflight` 覆盖**（`tsc --noEmit` + `eslint . --ext .js,.jsx,.ts,.tsx` + `check_ts_syntax`），不再单列 | 三道全绿即达；S24 额外要求 eslint 全仓而非只 `src` |
| E21 | 30 分钟长稳 | L8 长稳 | 6 | 待建 | 30 分钟事件/播放循环内存与句柄不增长 |
| E22 | 持久化往返压力 `check_persistence_roundtrip.js` | L5 文件 | 8 | **已落地 8/0（R75，见 S28）** | 存→读→再存 多轮，v1/v2 迁移不乱 |

## 2. 执行顺序

```bash
# 第一梯队：诊断/状态/契约压力（S1~S13）
node scripts/check_health_diagnostics_stress.js
node scripts/check_health_diagnostics_deep.js
node scripts/check_health_diagnostics_view.js
node scripts/check_log_directory.js
node scripts/check_health_status_refactor.js
node scripts/check_health_state_enum.js
node scripts/check_health_state_v2.js
node scripts/check_health_ui_mapping.js
node scripts/check_health_event_pipeline.js
node scripts/check_health_persistence_v2.js
node scripts/check_health_anomaly_v2.js
node scripts/check_source_config_contract.js
node scripts/check_source_contract.js
node scripts/check_source_health_persistence.js
node scripts/check_health_digest.js
node scripts/check_error_code_map.js
node scripts/check_persistence_roundtrip.js
node --test ../../repos/lx-telemetry/test/*.test.js
# 第二梯队：音质改动压力（S16~S18）
node scripts/check_quality_request_runtime.js
node scripts/check_playback_budget.js
node scripts/check_source_platform_label.js
node scripts/check_player_service_runtime.js
node scripts/check_download_persistence.js
node scripts/check_download_restore_runtime.js
# 完整门禁
node node_modules/typescript/bin/tsc --noEmit
node node_modules/eslint/bin/eslint.js . --ext .js,.jsx,.ts,.tsx
npm run build-test
node scripts/check_docs_consistency.js
node scripts/docs-audit.js --dry-run
```

## 2b. 定制功能压测映射（排除车机版）

> 每个定制功能对应的压测脚本与条数，一表定位。车机版相关项已移出本计划。

| 定制功能 | 压测脚本 | 条数 | 压测边界 |
|---|---|---:|---|
| 音源健康·诊断 | `check_health_diagnostics_stress` + `check_health_diagnostics_deep` + `check_health_diagnostics_view` | **14+51+25=90** | 1 万事件/5MB 截尾/200 错误码/10 万聚合/1 万构建 |
| 音源健康·状态/UI/事件/持久化 | `check_health_status_refactor` + `check_health_state_v2` + `check_health_ui_mapping` + `check_health_event_pipeline` + `check_health_persistence_v2` + `check_health_anomaly_v2` + `check_source_health_persistence` | **19+7+16+10+9+8+18=97** | 状态机/去重/v1 拒绝/容量版本边界/业务否定分流 |
| 音源管理 | `check_source_config_contract` + `check_source_contract` | **36+17=53** | 39 键/数字布尔边界/14 action + au 默认下线/envelope |
| 下载管理器 | `check_download_persistence` + `check_download_restore_runtime` | 3+3 | 恢复不丢任务/路径/覆盖 |
| 播放器核心 | `check_player_service_runtime` + `check_media_body` | 10+… | 服务运行时/媒体信封 |
| 播放失败与预算 | `check_playback_budget` | 21 | 24s 预算/attempts 落盘/失败段不丢档 |
| 音质请求档 | `check_quality_request_runtime` | 12 | 自定义/内置双裁剪/片段缓存回读 |
| 音源标签 | `check_source_platform_label` | 13 | 实际平台优先/试听标签 |
| 音频焦点/音量桥 | RNTP `check_audio_focus_policy` + `check_volume_fade` + `check_player_utils_runtime` | 85+41+9 | 长打断/切歌/暂停恢复 duck、用户/程序音量分流、开关热更新 |

---

## 3. 音质政策联动压测（`fb94fcf` 源侧变更对 App 的连带）

| 联动点 | 判据 | 守的脚本 |
|---|---|---|
| 第 14 action | **已闭合**：App `SOURCE_ACTIONS` 14，`check_source_contract` 17/0 对齐 | `check_source_contract` 17/0 |
| 能力备档压制起跑档 | 音源 `getQualityCeiling` 使请求 flac 得 128k；App `onQuality` 回填 128k，UI 无解释 | `check_quality_request_runtime` + 真机观察 |
| `definitiveFail/linkExpired` 字段 | 音源快照新增，App `Health.tsx` 不消费 | 结构走查 |
| 片段语义跨仓 | 音源 `fragment:true`+`unknown` → App 标「试听」、不回报成功 | `check_quality_request_runtime` P1-CACHE |

## 4. 实测结果（2026-11-23 · v1.9.2-b207 / `1f9d62c3`）

> 本轮口径：`npm run preflight` **R89 实跑 53 通过 / 0 失败 · 98.4s（同轮三次 70.1 / 98.4 / 114.6s，差异在 eslint）**（G2 性能检查串行）；`preflight:all` 仍为 R85b **58 通过 / 0 失败 · 287.3s**（本轮未跑双仓全链路）；压力计划 **23 个脚本**逐条实跑全部 rc0；`check_assertion_ledger` **50 一致 / 0 漂移 / 0 失败 / 0 未解析 / 0 缺脚本**，台账 **1287 = 实测 1287**；`node scripts/docs-audit.js --dry-run` **待处理 0 / 报告 20 / 硬失败 0**；`npm run build-test` rc0；`tsc`/`eslint` 均随 preflight 通过。

| 项 | 结果 |
|---|---|
| `npm run preflight`（审计全量，CI 同判据） | **53 通过 / 0 失败 · 45.4s**，`RC=0`（G2 性能项串行） |
| `npm run preflight:all`（+源仓全链路） | **58 通过 / 0 失败 · 287.3s**，`RC=0`（源仓 build/self-check/docs-audit/verify:bundle/npm test；G2 串行 1.2s） |
| S1 诊断压力 | 14/0 |
| S2 诊断深度 | 51/0 |
| S3 诊断视图 | 25/0 |
| S4 日志目录 | 15/0 |
| S5 状态分类重构 | **19/0** |
| S6 4 主状态+reason | 7/0 |
| S7 UI 映射 | 12/0 |
| S8 事件链路 | 10/0 |
| S9 持久化 v2 | 9/0 |
| S10 异常聚合 | 8/0 |
| S11 配置契约 | 29/0 |
| S12 音源契约 | 17/0 |
| S13 源健康持久化 | 17/0 |
| E14 状态全枚举 | 22/0 |
| E15 错误码文案映射 | 10/0 |
| E22 持久化往返 | 8/0 |
| S16 请求档矩阵 | 12/0 |
| S17 播放预算 | 21/0 |
| S18 片段/标签/播放服务/下载（分项） | 9/0、10/0、3/0、3/0 |
| S19 跨仓健康态往返 | 4/0 |
| S20 口径门禁 | 全部一致（14 断言 / 12 个 G 编号） |
| S21 真机摘要上报 | 12/0 |
| S22 telemetry | **41/41**（审计 9 + 压测 29 + T5 2 + 完整性 1；`node --test`） |
| S24 裸 console 归零 | eslint 全仓 rc0（随 preflight） |
| S25 logger IO 成本 | G3 判据通过 |
| `tsc --noEmit` / `build-test` | 0 error / rc0 |
| 三语 / TS-TSX / 文档一致性 | 各 1043 键 / 519 文件 / 18 篇 |

> 23 个压力脚本全部 rc0，本轮 0 红。`check_docs_consistency` 18 篇、`check_assertion_ledger` 1287=1287 已与 preflight 同轮复核。

## 4b. 实跑结果（2026-12-12 · R92 离线授权）

> 口径：本提交（`feat(license)`）单轮实测。`npm run preflight` **55 通过 / 0 失败 · 76.2s**（新增 `check_license_stress` 后由 54 条升至 55 条）；`check_assertion_ledger` **52 一致 / 0 漂移 / 0 失败**，台账 **1320 = 实测 1320**（6b 新增 `check_license_stress` 18 条；6c 50 脚本 / 753 条）；`check_truth_gates` 全部一致；`check_docs_consistency` 18 篇无过时引用。

| 项 | 结果（实测 detail） |
|---|---|
| LS1 批量验签 | 2000 次全部通过 · 3175ms |
| LS2 单字符篡改 | 2000 次全部拒绝 · 2983ms |
| LS3 并发一致性 | 200 并发一致 · 320ms |
| LS4 大吊销清单 | 2000 条清单 / 1000 次查询 514ms（阈值 2s） |
| LS5 1MB 垃圾输入 | 拒绝并 4ms 返回（阈值 500ms） |
| LS6 10 万字符备注 | 往返一致，码长 400224 · 766ms |
| LS7 随机 fuzz | 500 组全部安全拒绝 · 9ms |
| LS8 seq 边界 | 7 组符合预期（含 NaN 回滚拒绝） · 0ms |
| LS9 设备码批量派生 | 10000 个派生 / 10000 个唯一 · 111ms |
| LS10 100KB 往返 | 20 轮一致 · 331ms |
| LS11 原型污染 | 解析后原型干净 · 3ms |
| LS12 10MB 输入 | 拒绝并 36ms 返回（阈值 3s） |
| LS13 中文/emoji | 往返一致 · 2ms |
| LS14 两段码拼接 | 被拒 · 0ms |
| LS15 过期矩阵 | 过期拒 / 未到期过 / 永久过 · 5ms |
| LS16 大 seq 与错签名 | seq=2³¹ 可解析 / 他人签名被拒 · 4ms |
| LS17/LS18 静态红线 | `isRevokedBy` 单遍 some、`base32Encode` 无 O(n²) 拼接 · 均通过 |

**红绿证据（变异测试，改后即还原）**：改公钥 1 位 → L2 红；删 `userApi` 门禁 → L3 红；删 `online.ts` 取链门禁 → L8 红；篡改 `licensing/revoked.json` 1 字节 → L2 红；短路许可证验签 → L1/L2 红且压测 LS2/LS14 红。说明两套门禁不是"只测好路径"。

## 5. 失败处置与外部阻塞

1. 任一脚本非 0 即记录失败，不以「局部通过」代替。
2. `check_source_ci_gate` 本地 token 无效 → 用 Git 凭据库令牌复跑；CI 仍用自带 token。
3. 真机持久化/RN 桥/分享 Intent 仍无设备级证据；本计划只对纯 Node/内存 FS 结论负责。
4. 音质政策联动（§3）中 X-L1 为已知暂缓缺口，不因「压测绿」而掩盖。

---

## 6. 维护记录（只记基线变更，不堆历史）

| 2026-12-18 | **R97 音频焦点修复落成**：新增 S30（RNTP 策略 85 条 + App 两门禁 41/9），RNTP `check_audio_focus_policy` 67→85，App `check_volume_fade` 40→41、`check_player_utils_runtime` 7→9；合计 426→**511** | RNTP 策略 **85/0**、PendingSlots 24/0、Callsites 9/9、FocusFixProbe 7/7；App `check_volume_fade` **41/0**、`check_player_utils_runtime` **9/0**、`preflight` 55/0、ledger **49 一致 / 0 漂移** |
| 日期 | 变更 | 实跑证据 |
|---|---|---|
| 2026-12-12 | **R92 离线授权压测落成**：新增 S29（`check_license_stress.js` + `scripts/license/stress-worker.mjs`，18 条），有效项 403→**421**（纯压测 389→**407**）；`check_license_stress` 接入 `release.yml` checks | `check_license_stress` **18/0**（首跑 17/1，LS2 假篡改根因：字母表 +64 绕回原字符）；`preflight` **55/0 · 76.2s**；`ledger` **52 一致 / 1320 = 1320**；5 组变异逐条变红 |
| 2026-11-23 | **R85b 缺口收口**：补 `preflight:all`；G2 性能检查单独串行（8 路并发曾 3099ms 假红）；telemetry T5 落成后 S22 39→41，总有效项 401→**403**（纯压测 387→389） | `preflight` **53/0 · 45.4s**；`preflight:all` **58/0 · 287.3s**（源仓 npm test 241.1s；G2 串行 1.2s）；telemetry **41/41**（T5 1000 行 73ms / 10000 行 366ms） |
| 2026-11-23 | **R85 基线刷新与实跑**：App b207 / `1f9d62c3`，源仓 v9.3.3，telemetry 补 29 压测 + 1 完整性后 39 例；压力项合计 371→**401** | `preflight` **53/0 · 39.3s**；23 个压力脚本 rc0；`ledger` **50 一致 / 1285 = 1285**；telemetry **39/39**；`build-test` rc0；`docs-audit` 0 待处理 |
| 2026-11-22 | 基线升到 **v1.9.2-b199 / `b3ce7440`**；S5 **14→19**、S21 **9→12**、S22 **5→9**；新增 **S24（全仓裸 console 归零）** 与 **S25（logger 写盘 IO 成本）**；合计 **310→371 条**（纯压测 **296→357**）；E14/E15/E22 三套从「待建」转「已落地」（S26/S27/S28）；§2b 三处分组条数校正（S3 24→25、S5 10→19、S7 11→12、S11 26→29）；E15 错误码 16→19（并补 `player_error_unsupported` 文案）、E16 键数 1030→1045、E20 标记为已被 `preflight` 覆盖 | `preflight` **51/0 · 41.8s**；`ledger` **49 一致 / 1270 = 1270**；S1~S28 逐项 rc0；telemetry `ingest` **9/9**；`tsc` 0 error；`eslint .` 全仓 rc0 |
| 2026-11-20 | 重构为唯一入口（原 S1~S13 与后补 S16~S19 合并），统一基线 b187 / v9.1.4；合计 310 条；补音质政策联动压测（§3） | `preflight` 47/0；22 个压力脚本 rc=0；ledger 46 一致 / 1221 = 1221 |
