# 内置音源指南（MUSIC SOURCE GUIDE）

本仓库的音源体系 = **内置平台 SDK（搜索 tab 实际可见 5 个：`kw/kg/tx/wy/mg`；`au` 适配器、榜单与歌单代码保留，但 R89 起默认 `search/playback` 双关；`bd`/`xm` 代码保留但未进 `sources` 列表，`bd` 已注释）+ 自定义源（QuickJS 脚本）**。定制版的核心差异在于内置了「豆包定制」聚合音源。

`au`（Audius）默认下线的口径：上游对 UA / 请求形态 / 节点分层，固定探针曲 + Range 1KB 能过、真实整段播放会撞 502（K41）；保留搜索/热搜/播放页换源就会继续复现，所以先整体退出用户可见链路，不做兜底。适配器仍可用于后续受控接回。

`au` 的目录层按官网真实结构补齐（R86）：排行榜 18 条 = Tracks 本周/本月/历史总榜 + Underground + Winners 单曲/地下（各 10 首）+ 12 个常用风格本周榜；歌单走 `/v1/playlists/trending` 与 `/v1/playlists/search`，详情整份缓存后本地 30 首分页；评论仍无接口。

## 一、音源架构

```
musicSdk（内置官方源）  ──┐
  kw/kg/tx/wy/mg          │  统一接口：getMusicUrl / getLyric / getPic
  （au 适配器保留，默认关） │
                         ├─→  apis 对象（global.lx.apis）
自定义源（QuickJS 脚本）──┘   qualitys（global.lx.qualityList）
  assets/builtin_source.js   ↑   （构建时自动生成，见下）
  （豆包定制聚合源）        core/music/* 通过 apis 调用，不区分来源
```

- **官方源**：`src/utils/musicSdk/{kw,kg,mg,tx,wy,bd,xm}/`，直接请求平台公开接口，随上游更新（**目录 8 个，但搜索 tab 实际注册 5 个：`au` 在 R89 起默认关闭、`bd` 在 `src/utils/musicSdk/index.js` 已注释、`xm` 未列入 `src/utils/musicSdk/api-source-info.ts` 的 `sources`（该文件 `sources` 为空数组）**）
- **自定义源**：JS 脚本在 QuickJS 线程执行（`android/.../userApi/`），与 RN 通过 `onScriptAction/sendAction` 双向通信
- **聚合源**：内置 `assets/builtin_source.js`（**由每次构建从 `luanmuc/backend-api` 拉取最新生成，本仓库不内置副本**）= 「豆包定制[聚合音源]」，由**独立仓库** `luanmuc/backend-api` 维护

## 二、内置音源的发布链路（重要）

1. **CI 拉取**：`.github/workflows/release.yml` 每次构建时，通过 GitHub Contents API（`?ref=master`）从 `luanmuc/backend-api` 拉取最新脚本 → **生成** `assets/builtin_source.js`（本仓库**不内置音源副本**，该文件由每次构建自动创建；仓库内若删除/不存在也由构建重建）
2. **校验**：文件 >50KB 且包含 `@name` 声明才通过，防止拉取到损坏文件；拉取失败（curl 非 0）即构建中断，不会出无音源的包
3. **启动导入 / 在线更新＝就地覆盖，不新增**：App 启动时读取内置脚本，按 `@version` 首 token 与 `imported_builtin_source_version` 比较，**判定只有三条**：① 库里一份同名都没有 → 只有从没导入过才新增（全新安装）；② 换包（App 版本标识变了，升或降，老数据无标记也算）→ 以内置源为准覆盖当前启用那份（`app-version-sync`）；③ 同一个包内 → 内置版本严格更高才覆盖，其余一律不动（`current`，保住在线更新结果）。认不到本体（多份同名且启用的不是它们）时不动、不猜、不新增。
   - **在线更新不切当前源（R96）**：手动「更新音源」命中可覆盖的内置源时，先覆盖脚本与版本标记；仅当 `target.targetId === apiSourceSetting`（目标正是当前启用源）才调用 `setApiSource` 热重载，否则保持用户当前启用的其它源与正在播放的内容不被打断。`resolveBuiltinTarget` 的 stored-id 语义不变，40 余条 `check_source_update_logic` 回归保持 44/0。

> ⚠️ **本仓库不再内置 `assets/builtin_source.js` 静态副本**（v1.9.1-b74 起移除）：它由每次构建自动生成并覆盖。改音源请到 [luanmuc/backend-api](https://github.com/luanmuc/backend-api)；本地调试可用最新脚本手动放置同名文件。

## 三、自定义源脚本契约（QuickJS）

音源脚本需要声明：

| 声明 | 说明 |
|---|---|
| `name` | 音源名称（含「豆包定制」会被内置导入逻辑识别/清理） |
| `version` | 版本号（`vX.Y` 格式，用于启动时版本比对） |
| `actions` | 提供的接口：`musicUrl`（取播放链接）、`lyric`（歌词）、`pic`（封面）、`health`（健康快照，v4.0 起）、`toggle`/`probe`（单源开关/整轮手动探测，v4.0 起；全局探测 App 先确认再应用）、`probeSource`（单源探测，默认只读；用户确认后可 `apply:true` 落账，v8.14 起）、`reportPlayback`（App 真实播放回传，v8.14 起）、`config`（配置热更新）、`trend`（健康趋势，v8.0 起）、`healthEvents`（只读事件环形缓冲，2.4 方案）、`exportHealthState`/`restoreHealthState`（健康持久化，v8.13.0 起）、`forceQualityProbe`（强制高质探路，v8.13.1 起）、`cancelMusicUrl`（取消在途取链请求，R183/v10.23.0 起） |
| `qualitys` | 该源支持的音质列表（映射到 App 的 `FULL_QUALITYS_LIST`） |
| `onScriptAction` | 处理 App 请求，返回 Promise 结果 |

脚本内可调用 App 提供的 `request`（HTTP 请求，带 UA/防爬头）、`logInfo` 等能力。

**action 权威表（P0 / Source Contract v2）**：App 侧唯一权威列表是 `src/core/init/userApi/sourceContract.ts` 的 `SOURCE_ACTIONS`（11 个）。`user-api-preload.js` 不再按 source 维护 `supportActions` 白名单，而是直接透传源脚本声明的 `actions`；App 在 `normalizeSourceInfo` 中过滤未知 action、非法音质和非 `music` 源。新增 action 的最小改动变为：源脚本 `inited` 声明 1 处 + App `sourceContract.ts` 列表 1 处 + App `index.ts` handler 1 处 + **preload `handleRequest` 对应 case 1 处**（否则结果到 App 会是 `undefined`）。

**降级所有权（P1）**：源可在 `inited.sources[source].fallbackOwner` 声明 `"host"`（默认，App 负责换源）或 `"source"`（源内部已换源，App 不再启动自己的换源）。bundled 聚合源 5 个平台均声明 `"source"`；未声明的第三方源缺省为 `"host"`，行为与 P0 前一致。App 只把该值用于 `handleGetOnlineMusicUrl` 的 URL 换源 gate；歌词/封面/local 路径不受影响。

**结果契约（P0）**：`unwrapSourceResult` 同时接受旧 raw 与 v2 envelope。v2 成功返回 `{ok:true,data}`，失败返回 `{ok:false,error:{code,message,retryable?,stage?}}`；App 侧对外错误码表与源仓 v9.8.0 对齐为 **19 个**：`NETWORK_TIMEOUT` / `BUDGET_EXHAUSTED` / `NETWORK_ERROR` / `PARAM_ERROR` / `RATE_LIMIT` / `SERVER_ERROR` / `NOT_FOUND` / `SONG_MISMATCH` / `CONFIG_ERROR` / `LINK_EXPIRED` / `PREVIEW_FRAGMENT` / `NOT_AUDIO` / `STREAM_PLAYLIST` / `TRUNCATED_MEDIA` / `BAD_ENVELOPE` / `CONTRACT_ERROR` / `PLAYBACK_FAILED` / `UNSUPPORTED_ACTION` / `CANCELED`。可重试集合：`NETWORK_ERROR` / `NETWORK_TIMEOUT` / `RATE_LIMIT` / `SERVER_ERROR` / `LINK_EXPIRED` / `TRUNCATED_MEDIA` / `BAD_ENVELOPE`；旧 v2 短码（`NO_MATCH`/`NETWORK`/`TIMEOUT`/`INVALID_REQUEST`/`INTERNAL` 等）在边界归一，旧音源不需要改。

**musicUrl 请求参数（App → 源）——源侧会摊平 `meta`（v9.1.6 起）**

App 传给音源的 `info.musicInfo` 就是 `LX.Music.MusicInfo` 原对象，**顶层只有 `id` 是各平台主 id**：

| 平台 | 顶层 `id` 的语义 | 其余标识所在位置（`meta` 下） |
|---|---|---|
| kw | rid（酷我歌曲 id） | — |
| wy | 网易云数字 id | — |
| tx | songmid | `meta.strMediaMid`、`meta.id`（数字 songid）、`meta.albumMid` |
| mg | copyrightId | `meta.copyrightId` |
| kg | hash | `meta.hash` |

**关键点：不要以为源只认 id。** 各源的取歌方式本来就不同——有的只按 id 出链（星海、wyOuter、suyin163），有的完全按歌名+歌手搜索（suyinKuwo、kuwoOfficial、suyinMigu），有的两种都支持。源仓从 v9.1.6 起在 `getUrlWithFallback` 入口**统一把 `meta` 摊平到顶层**（顶层优先、只补空缺），源就能按自己真实的字段工作，不必各自去猜。

因此 App 侧**不需要改代码**：`id` 顶层已足够覆盖主链；`meta` 里那些字段由源仓自己摊平。唯一要注意的是**不要把 `meta` 剥掉再传**——剥掉会让 kg 的 hash、tx 的 strMediaMid 丢失，只能退回「按 id 出链」这一条路。

**musicUrl 返回契约（v6.0+ / b52+ 起）**——支持三态：

| 返回形态 | 说明 |
|---|---|
| `string`（URL） | 旧音源裸链接，子源未知（播放页只显示平台名） |
| `{url, type}` | 携带实际交付音质（v1.0+），子源未知 |
> **音质请求契约（2026-11-14，P0）**：官方文档只规定 `qualitys` 是「该源支持、可被请求的音质列表」，`info.type` 是 App 本次请求的音质；`musicUrl` 返回 `{url, type?, subSource?, subSourceName?, sourcePlatform?, fragment?, lowBitrate?, qualityConfidence?}`；`lowBitrate` 表示实际交付码率明显低于标称档位（如 **48kbps HE-AAC** 落 128k 档时置 true，App 在音质标签追加本地化「低码率」）；`qualityConfidence` 仅表示档位置信度（`exact` / `estimated` / `unknown`，片段兜底固定 `unknown`），不是官方字段，源侧对 m4a/ogg 估算档返回 `estimated`、无法判定返回 `unknown`；旧源缺省时 App 按 `exact` 处理但不据此宣称标签真实。其中 `type` 是本 fork 的源侧扩展（实际交付档），App 用 `res.data.type ?? 请求 type` 兼容旧源，因此旧源不返回 `type` 时只能按请求档显示，不能宣称标签真实。
>
> App 侧 `getAvailableQualitys()` 对自定义源只按 `global.lx.qualityList[source]` 过滤 `FULL_QUALITYS_LIST`，**不再**用内置搜索结果的 `musicInfo.meta._qualitys` 做歌曲级裁剪——自定义源不提供搜索，`_qualitys` 来自内置源，内置结果没 flac 标记时会把设置 flac 直接降成 128k 请求；内置源保持 `qualityList + _qualitys` 双裁剪。`fallbackOwner=source` 时 App 不跨源、不竞速，降档全部在源脚本内部完成。

| `{url, type, subSource, subSourceName, sourcePlatform}` | **v8.12.0 推荐**：再携带实际交付平台（`tx`/`wy`/`kw`），播放页显示「实际平台 · 子源名」（如「企鹅音乐 · Juhe聚合(tx)」）；旧音源无该字段时回退主平台 |
| `{url, type, subSource, subSourceName}` | v6.0+ 兼容：只带子源，播放页显示「主平台 · 子源名」 |

**透传链路（b72/b73 修复后全链路打通）**：
`音源脚本 getUrlWithFallback 返回 → VM 桥 user-api-preload.js handleRequest.musicUrl（b72 起透传 subSource/subSourceName；v8.12.0 起透传 sourcePlatform；R94 起透传 fragment/lowBitrate/qualityConfidence）→ apis[source].getMusicUrl（init/userApi）→ handleGetOnlineMusicUrl 解构 → online.ts 构造 {id, name, platform, fragment, lowBitrate, qualityConfidence} → player.ts onSource/onQuality → setPlaySource/setPlayLowBitrate → PlayInfo/播放栏/通知栏 渲染`
> 历史教训：preload（APK 资产）与 `core/music/index.ts` 路由层都曾丢字段（b72/b73 两轮根因修复），改动透传链必须回归验证（音源 v7.0 已固化子源透出回归用例，冒烟覆盖 10+ 处 subSource 断言）。

App 侧入口：`src/core/init/userApi/index.ts`；原生 QuickJS 引擎：`android/app/src/main/java/cn/toside/music/mobile/userApi/`。

## 四、聚合源内部结构（豆包定制 v10.23.0）

> 每次构建自动拉取音源仓库 master 最新版，以下为当前结构；随音源迭代会更新。
> **产物状态**：`v9.0.0` 为**模块化拆包 + 发布签名 + 版本区间语义**（2026-11-18：`src/legacy.js` 由 6272 行拆到 **1290 行**，逻辑迁入 **33 个 `src/core` 模块**，`06-binding.js` 的 `bindDep/dep` 做依赖注入、legacy 注册 110 条，只留 3 个启动期求值定义；发布包支持 **ed25519 验签**（源仓 `scripts/sign-release.js` 签名，App 内置 `k1` 公钥验签后才采用）；health 快照改**版本区间判定**（撤掉 7 元素白名单）。产物 **7071 行 / 362008 bytes**；**App 侧在线验签更新体系已在 K36 整体下线（`src/core/sourceUpdate/` 目录删除），手动「更新音源」只做单文件 `lx-source.js` 拉取、长度/语法/@version 检查与版本比较；启动期自动更新已下线**）。此前 `v8.16.4` 为播放摘除档位归因版（2026-11-17：修疑-31——真实播放失败按「触发档」归因，三次失败同档则不摘整源、其他有真实成功史的档（含 128k 保底）继续可用；跨档失败仍按源级摘除；归因档随健康快照 `playDead.quality` 持久化（旧快照按源级）。产物 **6083 行 / 320161 bytes**；**App 侧无需改代码**——`playDead.quality` 只是源侧快照里的新字段，App 透传恢复即可，`playDead.streak/deadline` 与健康面板消费字段均未变）。此前 `v8.16.3` 为本地拦截码收口版（2026-11-17：按源仓 `docs/archive/READTHROUGH_v8.16.2.md` 结论修 R-13——`skipReason()` 改走 `peekRuntime:true` 只读分支（旧实现会把冷却已满的 `open` 档推进 `half-open` 并占掉唯一半开名额）；`PLAYBACK_FAILED` 升一等错误码（新增 `PLAYBACK_DEAD` 裁决：不交付 / 不记账 / 不写失败缓存，日志不再被兜底成 `NETWORK_ERROR`）；`PROVIDER_SPECS` ↔ `SOURCE_HANDLERS` 逐字段交叉断言进 `y-provider-contract` Y16。产物 **6060 行 / 318733 bytes**；**App 侧无需改代码**，消费字段（`successRate`/`byQuality`/`reqCount`/`qualityShortCircuit`/`state`/`offReason`/事件码）均未变，`PLAYBACK_FAILED` 只是源侧内部码，不新增 App 可见码）。此前 `v8.16.2` 为逐行通读缺陷全修版（按源仓 `docs/archive/READTHROUGH_v8.16.1.md` 第六节顺序修完 R-01~R-12：档位熔断随快照持久化、按**真实交付音质**入账并记降级样本、播放失败与取链账本分账、快照 `eligible` 走运行期资格、半开试探键清理命中、半开名额后置消费、`gateErr` 带 `code`/`sourceId`、跨平台兜底可取消、兜底判据结构化、失败缓存 `ttl=0` 死分支删除、provider 不再回写调用方对象等；产物 6045 行 / 317403 bytes；**App 侧无需改代码**，消费字段 `successRate`/`byQuality`/`reqCount`/`qualityShortCircuit`/`state`/`offReason` 均未变）。此前 `v8.16.1` 为健康态跨版本恢复版（源仓已推送 master 并建 tag `v8.16.1`：健康快照版本判定由「严格白名单」改为「数值 ≤ 当前源版本即接受」，旧版本账本（熔断/档位短路/播放摘除）不再随音源升版被整包丢弃；未来版本与非法结构仍拒绝。App 侧同步：`compareSourceVersion()` 旧版本接受、未来拒绝，交源前把 `sourceVersion` 归一为当前版本）。此前 v8.15.1 为契约与死配置收口版（源仓已推送 master 并建 tag `v8.15.1`：健康态源版本 8.15.1 兼容 8.14.1、删除 2 个未登记键/4 个死模板/未消费 timeoutMs、429 退避统一由 rateLimitBackoffMs 决定）；v8.15.0 为预算边界与归因版（`BUDGET_EXHAUSTED` 不摘源、总预算+末档保底硬顶 16s、冷启动不得超总预算、单链预算 0 宽限；已推送 master、建 tag `v8.15.0`，并随 App b133 发布）。此前 v8.14.1 为 HDM-3 健康数据分层版（L0 用户控制意图永久化、controls-only 去 7 天 TTL、未知 control 源跳过；已随 b129 发布）。v8.14.0 为音质优先与 CI 编排版，随 App `v1.9.2-b126` 发布（内置源 `8.14.0`）；v8.13.1 此前随 b125 发布。源仓 tag `v8.14.0` @ `f3a3e75`（已并入 `qualityCeilingApplied` 与第 14 个 action 声明），App Build `43619278134`（b126）success，5 个 APK 已上传；上一版 b125 Build `43605546128`。
>
> **P3 持久化 v2（v8.13.0，2026-11-13）**：Redis 无关的宿主侧健康持久化。源侧 `exportHealthState`/`restoreHealthState` 升 schema v2：健康元数据（`breaker/byQuality/playDead/qualityShortCircuit`）与用户控制（`controls`）分离；**v1 不再接受**（b117 起删除，旧 v1 快照首次读取即被清理，2026-11-16 复核确认设备上已无可恢复对象），健康态跨音源版本恢复改为按 `x.y.z` **数值比较**——旧版本快照接受、同版本接受、未来版本拒绝；controls-only（`sources:{}` + `controls`）不绑 `sourceVersion`，用户开关不因源升版丢失；`healthV2Enabled=false` 回旧 v1 导出。健康态仍 7 天 TTL、256KB，禁止 `url/successUrl/cache/name/singer/account/cookie/token/headers/body` 等键，**不恢复** `successCache/failCache/fragmentUrlMap/qualityCeilingMap`。App `src/core/sourceHealthPersistence.ts` 健康快照写单一 canonical key `@___SOURCE_HEALTH___global`，控制独立写 `@___SOURCE_CONTROL___global`（v2、64KB、7 天 TTL）；旧平台键 `kw/wy/tx/mg/kg` 首次读取迁移并清理。`getMusicUrl/getHealth` 首个请求前等待 restore，控制先于健康恢复；`getHealth` 成功后异步 save，失败只降级不阻断播放。跨平台目标收敛为 `tx→wy→kw`；mg/kg 保留直连，但 `suyinKuwo` 实际交付酷我 CDN 时 `sourcePlatform` 回填 `kw`。源仓 `aa-p3-persist` 10/0、`health-persistence-v2` 8/0、`u-cross-platform` 15/15（U15 先红后绿）；App `check_source_health_persistence` 17/0、`check_health_event_pipeline` 10/0（源事件白名单/去重/三块隔离，`sourceEvents` 落盘前脱敏）（canonical key A12/A13、v2 拆分 B1/B2、v1 兼容 B4、存储异常 A10、五平台并发 A11、G5 动态源/版本 G5-A1）、`check_health_persistence_v2` 9/0（Q1~Q9）。G5 已关闭：不再维护 12 个 provider 固定名单，`sourceVersion` 取源快照自带值，宿主只校验源 ID 形态；增源/升版不再需要改 App 常量。
>
> **注**：`v10.23.0` 为音源本体当前版本（**R183 全文件逐行审查 18 项修复：质量置信度/取消贯通/URL 出口/探针期限/健康快照逐档资格/异步探测**，2027-01-02，已推送并随 App v1.9.5-b11 发布（R183，含 v10.21.0/v10.22.0）：`08-media`/`11-quality-descriptor`/`15-verify`/`19-dispatch` 质量口径——m4a/ogg 一律 `estimated`，估算码率/反推时长显式 `bitrateEstimated/durationEstimated`，缺码率/时长 `qualityFromDelivery` 返回空串不回落请求档，未验真/unknown/降档不算 `exactQuality`（`deliveryRaceMeta` 统一单链与多链）；`22-chain`/`13-chain-helpers` 缓存复验、跨平台缓存探活、候选重试透传 `cancelToken`，`CANCELED` 不吞不清缓存，primary 晚到不兜底时取消 fallback；`07-net` HTTPS 白名单补 `douyinstatic.com`/`migu.cn`，`xinghaiBackend`/`miguOfficial`/`qishuiFallback` 统一 normalize+assert 出口；`qingliangTx` 片段错误透传实际请求档；`qishuiOriginalWavGetUrl` 改用 `video_model` 选中 `picked.main_url`；`cancelMusicUrl` 进 `BASE_ACTIONS`（与 App 共 15 action）；`17-health-snapshot` 逐平台×支持档 `qualityEligibility/eligibleQualities/blockedQualities/untilMs`（顶层 `eligible` 任一平台任一支持档可走即 true）；`17-health-check` 每目标 `probeToken`+剩余 deadline 全链路 `runProbeStep`；`42-action-router` `probe` 支持 `info.async/statusOnly`、`probeSource` 支持 `info.reuseLast`；`03-events` 字段 12→15（`softMismatch/mismatchKind/admission`）；App 侧联动 A1–A7（异步探测轮询/结果判定与复用应用、事件落盘 eventId 持久水合与 `source_skip`/软拒绝、摘要 `playback` 桶、诊断聚合源侧事件、canonical 拒收清理旧键、reason 显式回退、`platformEligibility` 类型）；`npm test` 74 脚本、`r165-quality-flow` 27/0、`quality-truth` 9/0、`api-surface` 事件字段 15、`verify-bundle` 8/0、`test:stress` S12/0+T14/0+V138/0、`test:mutation` 22 killed/0 survived；产物 **610929 bytes / 12686 行**；契约 19/19/0、默认开启 16，端点 37 / HostKeeper 28）。上一版 `v10.22.0` 为音源本体上一版（**身份判定统一与软拒绝记账**，2027-01-02，本地待推送（R182，App 侧无代码改动）：`09-match`/`15-verify` 统一身份口径 `evaluateTagIdentity`（繁简 `toSimplified`/受控艺名别名/占位歌手 `isPlaceholderTagArtist`/动态时长容差 `max(10, round(max(a,b)*5%))`、取消专辑硬拒、`PREVIEW_URL_RE` 只查 pathname 并给试听词加词边界）；真实标签错配仍拒本条交付但标记 `softMismatch`/`evidence:"weak"`（60s 短记账、不作 definitive；请求档 ceiling 映射 `NETWORK_TIMEOUT` transient 10 分钟）；`29-search.suyinKuwoSearch` 首候选不匹配时续试 `n=2/3`（最多 3 条去重）；体积容差放宽 `max(3MB,35%)`；`08-media` 未知非文本 content-type 交字节嗅探，`08-media-parse` 新增 MP4/OGG 标签与 FLAC block 64 扫描；`r165-quality-flow.js` **27/0**（R182-1~10）；产物 **599109 bytes / 12489 行**；契约不变 19/19/0、默认开启 16，端点 37 / HostKeeper 28）。上一版 `v10.21.0` 为音源本体上一版（**通用占位标签不误判错歌 + 搜索精确档同降档 300ms 短窗**，2027-01-02，本地待推送（R181，App 侧无代码改动）：`15-verify.checkDeliveryIdentity` 忽略 `Track N`/`Audio N`/`Song N`/`Title N`/`Untitled*`/`Unknown*`/`未知[歌曲|曲目|标题]`/`无标题`/`未命名*` 等通用占位歌名标签（不再把酷我 flac 周深《Something》`TITLE=Track 3` 误判错歌导致播放页「歌曲信息不匹配」），仍校验 `tagArtist`（不符仍 `SONG_MISMATCH`）、仍走 `identityStrict` 片段拒绝，真实错歌名仍拒；`20-race-first.waitLimitFor(rank)` 对 rank<=1（搜索精确/降档）统一只等 `min(matchWaitMs, searchDowngradeWaitMs=300ms)` 且短窗从竞速开始计时（搜索候选到达已超短窗立即结算），rank 2（ID 降档）仍等 `matchWaitMs`；`r165-quality-flow.js` **17/0**（R181-1~6）；产物 **578867 bytes / 12216 行**；契约不变 19/19/0、默认开启 16，端点 37 / HostKeeper 28）。上一版 `v10.20.0` 为音源本体上一版（**随机点歌秒播再优化：竞速首批排序/搜索降档短窗 + 去重探针 + 缓存验真分级**，2027-01-02，已推送并随 App v1.9.5-b10 发布（R180，含 v10.19.4）：`20-race-first` 首批稳定排序 ID 主源(0) > 搜索主源(1) > 后批源(+2)，搜索+降档候选 rank 0 等待 `min(matchWaitMs, 300ms)`、rank 1/2 仍等 `matchWaitMs`，候选 rank 提升时按首候选到达时间重算剩余窗口并重挂 waiter；`settleWithLog` 记录来源/rank/首候选耗时/等待耗时/原因；`suyinKuwo` 内层 410/假链预筛改 1 字节 Range + 1200ms（外层仍完整 32KB `verifyDelivery`，时长/片段判据不放松）；跨平台缓存与主链成功缓存写入 `verifiedAt`，刚验真 exact 同档 60s 内免二次探针（`verified=false`/`unknown`/非 exact/临近过期 30s 仍复验）；`r165-quality-flow.js` **11/0**（R180-1~4）；产物 **577977 bytes / 12204 行**；契约不变 19/19/0、默认开启 16，端点 37 / HostKeeper 28）。对应 App R180：后台升级可取消（`signal` 全链透传，abort 调 `canceleFn` 通知源仓 `cancelMusicUrl` 并返回 `CANCELED`）、下一首预热优先（升级等预热 idle）、启动延迟 300ms。上一版 `v10.19.4`（2027-01-02，随 v10.20.0 合并推送并随 App v1.9.5-b10 发布（R179）：**恢复手动随机点歌秒播 + 后台严格高音质升级窗口**，2027-01-02：`20-race-first` 撤回 v10.18.0「降档候选无限等慢主源」，恢复 `raceMatchWaitMs`（默认 600ms）有界等待——rank 3（ID+精确档）仍立即首胜，rank 2/1/0 在窗口内等更高 rank、到期立即用就绪候选开播；新增可选 `info.waitForExactMs`（上限 8000ms）后台升级参数：`42-action-router` 仅在 >0 时启用 `strictQuality`（不读/写跨平台缓存、不跨平台换歌、单飞键加 `|strict`），`13-chain-helpers`/`22-chain`/`19-dispatch`/`20-race-first` 按请求覆盖 `matchWaitMs`；普通点歌不传该参数，仍按 600ms 窗口秒播；`r165-quality-flow.js` 7/0（R165-1 窗口内慢速真无损反超、R179-1 慢主源不得拖住快降档、R179-2 窗口内仍优先精确档）；对应 App R179 起播后 700ms 后台请求严格精确档，拿到更高真实档位且当前歌仍在播放时保留进度切回）。上一版 `v10.19.3`（2027-01-02，已推送并随 App v1.9.5-b9 发布（R178）：**试听标记兜底拒绝 + flac24bit 单档预算收紧**：`bitrate$0/$1` 明确试听标记早拒记录 `fragmentKnownTrial`，`fragmentUrlMap` 记 `knownTrial`，`classifyFragmentCandidate` 一律 `too-short` 不参与 30s 试听版兜底；`raceBudgetPerQuality.flac24bit` 默认 6000→2500ms；`13-chain-helpers.js` 跨平台 grace 抢先失败不再覆盖主链 `PREVIEW_FRAGMENT`/`NOT_AUDIO` 等确定失败码；`nianxin-preview-floor` 27/0 新增 P21、`u-cross-platform` 16/0 新增 U16；对应 App R178 片段不交接 + 默认音质恢复 flac + 缓存记录真实交付档）。上一版 `v10.19.2`（2027-01-02，已推送并随 App v1.9.5-b5 发布）：**试听片段直链过期丢弃**——片段兜底记忆 `fragmentUrlMap` 新增 `parseUrlExpiresAt` 解析的 `expiresAt`，`classifyFragmentCandidate` 对已知过期时间且剩余 ≤5 秒按 `expired` 丢弃，不再把已过期签名片段链当试听版反复重试；片段兜底交付透传 `expiresAt`，App 按真实寿命刷新/收敛；`verdict-consolidation` 32/0；对应 App R171 下一曲预取内存交接/即时预热。上一版 `v10.19.1`（2027-01-02，已推送并发布 v1.9.5-b3：**未验真短缓存回归修复**——未验真交付保持 `verified=false/cacheable=true`，App 侧按 2 分钟短 TTL 落盘供下一曲预取接力，修复切歌后重复等待 1~3 秒「歌曲链接获取中」；片段/已过期仍 `cacheable=false` 禁止落盘；源侧成功缓存继续跳过未验真，跨平台缓存拒绝 `verified=false`；`playback-cache-repair` 13/0）。更早 `v10.19.0`（2027-01-01，已推送并发布 v1.9.5-b2，App R168）：**两轮框架审计汇总收口：短原曲验真 + 缓存契约/取消闭环 + manifest 数据化 + 质量证据与按缝拆层**：<90s 短原曲不再跳过片段判据；`finalizeDelivery` 输出 `expiresAt/verified/cacheable` 全链路透传并按过期时间收敛缓存；`cancelMusicUrl` 外部取消与单飞引用计数贯通到 HTTP；manifest 质量映射/有损守卫名单/跨平台搜索端点（HostKeeper 28）数据化 + `host-audit` 门禁；`__debug` 增 `canonicalQualityDescriptor`/`buildMatchEvidence`；按缝拆出 `11-quality-descriptor`/`18-url-guards`/`41-delivery`。更早 `v10.18.0`（2027-01-01，已推送并发布 v1.9.4-b71）：**音质全流程修复：严格同档缓存 + 降档候选等真无损 + 未验真未知置信度**，2027-01-01，已推送（源仓 v10.18.0，App v1.9.4-b71）：源仓 `22-chain` 成功/过期缓存严格同档、缓存验真 `realQ !== slotQ` 清条重取、未验真记 `unknown` 不写回，`admit` 对 `probe.unverified` 输出 `unknown`；`20-race-first` 降档候选按 rank 延迟结算（`ID+降档` 等主源批次结束、`搜索+精确` 等匹配窗口、`搜索+降档` 等全部主源），慢速真无损不被抢跑；`15-verify`/`19-dispatch` 无码率证据返回 `unknown`（仅总字节+时长 `estimated`），始终写 `deliveryConfidenceMap`；新增 `r165-quality-flow.js` 6/0、`playback-cache-repair.js` 改严格同档 6/0，`npm test` 73 脚本/76 入口，产物 572539 bytes / 11890 行。**App 侧同步改动**：播放器新增 `playQualityConfidence` 状态（初值 `unknown`，`onQuality` 写入 `meta?.qualityConfidence ?? 'unknown'`，`setMusicUrl` 置 `unknown`）；`online.ts`/`utils.ts` URL 缓存严格同档，缓存命中缺省 `unknown`；播放页竖/横 `PlayInfo`、`PlayerBar/Title` 与通知栏音质标签非 `exact` 追加「· 待确认 / · 估算」（三语新增 `quality_confidence_estimated`/`quality_confidence_unknown`，1046→1048 键）；`PlayHighQuality` 切换音质时同档不重复触发，跨档重取当前在线歌并保持原播放/暂停状态与进度；回归 `check_playback_flow_repair` 11/0、`check_playback_ownership_runtime` 21/0、`check_player_utils_runtime` 10/0、`check_player_core_runtime` 15/0）。
>
> **注**：`v10.16.0` 为音源上一版（**机制吸收：体积一致性校验 + 加密容器/试听早拒 + URL 过期感知缓存 TTL + 精确试听词根**，2026-12-29，本地提交未推送：①`verifyDelivery` 按实际时长与总字节校验 `<24kbps` 严重截断，并按实交付档从 `_qualitys`/`_types` 核对期望体积，低于 `expected - max(2MB,25%)` 判 `TRUNCATED_MEDIA`；②探针前早拒 `mflac*/mgg*/qmc*/tkm/mmp4/kgma?/ofl(_en)?`、`action=decrypt`（`NOT_AUDIO`）及 `previewUrlPreFilter=true` 时的 `trial`/`audition`/`_30`/`30s`/`short` 精确试听词根（`PREVIEW_FRAGMENT`）；③URL 显式 `expires/expire/exp/deadline` 或未来≤24h 的 `time/ts/t` 解析剩余有效期，缓存 TTL 收敛到 `min(档位 TTL, 剩余)`，≤30s/已过期不缓存；④`PREVIEW_URL_RE` 补精确试听词根；新增 `test/audit/v1016-mechanisms.js` 12/0；契约不变 19 登记 / 19 上链 / 0 观察、默认开启 16，端点 34 条 / HostKeeper 26 规则，产物 561032 bytes / 11696 行，`npm test` 71 脚本；App 侧无运行时改动，仅同步文档版本）。
>
> **注**：`v10.14.1` 为音源上一版（**ADTS AAC 12 秒试听识别修复**，2026-12-27，本地提交未推送：真机《后海里没有海(DJ河马版)》在「酷我音乐 · 念心 MCP / FLAC」实测念心 FLAC 档返回 76,766B / 12.04s 裸 ADTS AAC 试听（`audio/x-aac`、`.../lx/resource/...aac`），旧 `sniffAudioBytes` 不解析 ADTS 导致 `durationSec=null`，App `songInfo` 缺 `interval` 时验真全跳过并 `ok:true` 无「试听」标交付；修复：`08-media-parse.js` 新增 `parseAdtsAacInfo`（采样率/帧长/帧数→时长与码率），`08-media.js` 在 MP3 前识别 `format:"aac"`，`15-verify.js` 补 AAC 档位映射与「无原曲时长 + 无真实时长 + 总字节 <128,000」体积保底 `PREVIEW_FRAGMENT`；链路自动降档 320k/128k 交付整曲；`test/audit/nianxin-preview-floor.js` 新增 P12~P16 共 22/0；契约不变 19 登记 / 19 上链 / 0 观察、默认开启 16，端点 34 条 / HostKeeper 26 规则，产物 549676 bytes / 11488 行，`npm test` 72 入口；App 侧无运行时改动，仅同步文档版本；旧 12s 链接若已进 App URL 缓存（高音质 TTL 30min）需清缓存或等过期）。
>
> **注**：`v10.14.0` 为音源上一版（**provider handler 拆分与文档口径自动同步**，2026-12-26：`src/core/25-handlers.js` 1545→185 行只保留 provider 注册表/装配/兼容导出，19 个 provider 实现拆分到 `src/handlers/*.js`，`shared.js` 收口跨 provider 常量与助手，`runtime.js` 统一核心依赖；运行行为/链序/契约不变，19 登记 / 19 上链 / 0 观察、默认开启 16，端点 34 条 / HostKeeper 26 规则，产物 544810 bytes / 11393 行；新增 `v1014-structure` 5/0，`npm test` 68 脚本；`docs-audit` 规则 20 自动同步端点与 HostKeeper 计数及 ARCHITECTURE 产物头；App 侧无运行时改动，仅同步文档版本）。
>
> **v10.14.0 同版缓存修订（2026-12-26，已随 App v1.9.4-b23 发布，源仓 CI 51917800600 success，签名 manifest e19f127）**：源仓 `22-chain` 成功缓存支持跨档回退（请求档未命中时按 `flac24bit→flac→320k→128k` 查低于请求档的最高可用档并记 `[缓存跨档降档]`），缓存命中按 `cached.quality || quality` 验真，过期缓存兜底前强制走 `verifyDelivery`（总开关关闭时放行，失败或 `unverified` 丢弃兜底），`CANCELED` 原样上抛并按实际缓存档交付；新增 `test/audit/playback-cache-repair.js` 4/0 已进 `npm test`（69 脚本）；产物 546767 bytes / 11425 行。App 侧配套同期修复播放全流程审计问题（URL 缓存 `{url,ts}` TTL 高音质 30min / 128k 6h、旧裸字符串条目失效、子源停用清缓存、跨档缓存命中回传实际档位、取链取消/看门狗/重试/预加载/队列竞态），详见 `docs/CUSTOM_CHANGELOG.md` 2026-12-26 条目。

当前内置聚合源含多个后端，按需路由与降级：

- 后端（v10.2）：baimusic 网易候选（wy 链尾：128k/320k/flac 网易 CDN 直链，明文 HTTP 裸 IP）、酷狗官方直连（kg，免费曲 flac/320k/128k）、落月 tx 24bit（flac24bit）、汽水兜底（flac 原始 WAV + 五平台链尾 AAC）等，v9.13 起含念心MCP（wy/tx/kg，24bit）/ 咪咕官方（mg，PQ/HQ/SQ/ZQ24）/ 汽水兜底（星海 qs 通道，五平台链尾 AAC）/ 酷我高音质（kw master 192k/24bit + atmos）/ 星海后端（kw/wy/kg，wy master 192k/24bit、kg hires 44.1kHz/24bit，429→RATE_LIMIT）/ 长青海棠（原长青kw，kw/wy，wy sky 96kHz/24bit）/ 溯音酷我（五平台兜底；163/QQ/咪咕已于 v10.4.0 退役）/ 酷我官方 / helloworld(kw 备用) / 网易云 outer / 灰灰 等（juhe/ikun 已于 v10.4.0 退役）
- 特性：音质校验（探测歌曲实际可用音质）、双音质分域探测、探测歌曲池轮换、失败兜底降级、URL 有效期处理、健康探测自愈（休眠/自动关闭/复活）、子源透出（v6.0+）、沙箱兼容（v6.0）、试听片段检测（v8.0：helloworld 等源若返回酷我 VIP 5 秒试听链接（URL 含 preview/test/sample/试听/片段等关键词）自动判失败换源，且该源降为低优先级备用）；ikun 源复活（v8.1：域名 c.wwwweb.top + POST /music/url + 公益版免卡密，默认关闭开启即用）；ikun 探针与 POST 探测修复（v8.2：手动开启后自动监控健康，tier=secondary 每3轮一探；修复探测包装漏透传 method/body）；ikun 默认开启（v8.3：公益版免卡密，kw 链尾兜底 + 探测自动托管）；全源全接口深度巡检修复（v8.4：suyinKuwo 128k br=9 修正、xinghaiBackend 匿名调用适配，可用源 15→21/35）；巡检工具与监控口径升级（v8.5：新增 scripts/source-audit.js 源级取链巡检 + docs/SOURCE_AUDIT.md 基线，probe 端点巡检加取链可播二次校验治理假阳性）；huibq 默认开启（v8.6：A 方案——全平台全音质实测可用，进 kw/wy/tx/mg/kg 五平台链尾兜底，探针自动托管）；huibq 假成功治理（v8.7：上游「无法获取播放链接」仍返回 code=0 + 可播错链，按 msg 失败词判失败避免播错歌）；竞速引擎改造（v8.8：全链分批错峰并发替代"竞速3+串行rest"（kw 128k 最坏 31s→≤10.5s）、跨音质档共享 12s 总预算、档位短路（历史 0 成功的档跳过 + 每 6h 放行探路）、冷启动源预热与 8s 超时（huibq onrender）、gdWy 配额源降后批、verified 精确等待（无 verified 在飞立即交付））；v8.9 收尾修复：huibq 平台能力收窄——实测仅 kw/wy 可用（tx/mg/kg 返回「无法获取播放链接」必败），已按 handler `platforms` 声明移出三平台链尾，不再白耗 1~1.5s；档位短路判据拆分——排除 businessFail（404 无版权不误伤源该档），保留 linkExpired（410 VIP 死链仍短路）；巡检脚本支持 --strict 退出码；v8.10 分档预算与缓存分级：分档预算 flac6s/320k4s/128k4s + 末档保底 3s（防高音质吃满总预算饿死低档致点歌无声）；冷启动源探针超时放宽到 30s + 豁免自动关闭（onrender 冷态 30s 不再被 20min 误摘）；短路探路窗口 6h→1h；高音质缓存分级 TTL——flac/320k 30min（原 6h 链接已死仍返回死链），128k 保持 6h；历史快照 60→144（趋势图跨天不断）；v8.10.1 补修：缓存 LRU 缺 delete 方法（高音质缓存超 30min 重播必抛 TypeError），冒烟 T46/T47/T48 由空壳断言改为真行为验证；v8.10.2 记账顺序修复：`validateUrl` 与 `recordSuccess` 顺序倒置会让「URL 非法」既记成功又记业务失败（双记账），改为先验证后记账，并补齐半开试探的收口（业务失败/本地节流也要 half-open→open，否则该源永久不被调用）；v8.10.3 全覆盖审计 15 项修复：冷启动源探针的 `cfg` 形参遮蔽全局函数致 huibq 探针 100% TypeError、429 不再计入成功率分母、降档交付按实际音质入缓存槽、失败缓存还原代表性 code、平台分组改由竞速链生成、探针通过一并复位断路器与限流退避、末端预算显式钳在总预算+保底、`validateUrl` 返回 trim 后 URL、单档预算 4s→5s 对齐、删死键 `raceOverallTimeoutMs`（面板改暴露真键 `raceBudgetMs`）、假成功判据单点化、lingchuan 补 `platforms` 声明、A19 快照备注 20→144、冒烟补 T50–T55 共 55 组
- 音质优先级：`flac24bit → flac → wav → ape → 320k → 192k → 128k`（与 App 端 `core/music/utils.ts` 的 `FULL_QUALITYS_LIST` 对齐）

## 四b、音源健康面板与健康分（App 侧语义）

**真机摘要上报**：设置页最底部「真机摘要上报」区块（b147 起）——PAT 只存本机，启动/回前台且距上次成功 ≥20h 才上报一次；区块固定放页面末尾，不占健康状态首屏。

**数据流**：音源脚本（backend-api v4.0 起）注册 `health` action → 返回 `getHealthSnapshot()` 全源快照 → App 设置页「音源健康」子页（`src/screens/Home/Views/Setting/settings/Health.tsx`）消费展示，可刷新/单源开关/手动探测。

**v8.14 探测语义（2026-11-13）**：

- 全局「手动探测」保留整轮 `runHealthCheck` 并应用结果，但 App 先弹确认，文案明确“通过可能解除自动关闭、失败可能触发自动关闭”；用户取消则不发起探测。
- 行内单源探测仍是 `probeSource` 默认 `apply:false` 只读；结果返回后再弹确认，确认才 `apply:true` 落账；落账成功后立即 `loadHealth(true)` 刷新快照（不再等 30s 轮询）。
- 快照新增 `eligible/eligibilityReason/eligibilityCode/eligibilityUntilMs` 只读裁决，与源侧 `computeEligibility` 同源；App 不再维护旧状态桶，也不自行推断某源是否可用。
- 快照新增 `offReason/offAt`：`USER_OFF` 取手动关闭时间、`AUTO_OFF_PROBE` 取自动关闭时间、`SLEEPING` 取休眠时间、`DEFAULT_OFF` 为 0；App 不把 `enabled=false` 当唯一原因。控制态 `manualOffAt` 独立持久化，重启后 offAt 不丢。
- 快照新增 `qualityShortCircuit: {128k,320k,flac,flac24bit}` 只读布尔；健康页行内在源名下方显示“档位短路：FLAC/320K”，不再只把短路藏在链构建内部。
- 链项携带 `eligibility`；`wrapExecute` 发请求前重取一次结构资格，建链后用户关源/自动关闭/休眠/摘除的旧链项会被拦截。

**本地诊断闭环（2.4 方案，只本地不上传）**：

- 音源侧新增只读 `healthEvents` action：容量 500 的环形缓冲，返回 `{schema, capacity, dropped, events}`；事件只含 `traceId/event/sourceId/platform/quality/ok/code/latencyMs/reason`，不记歌名、URL、搜索词、账号、设备 ID、位置。
- **action 透传（P0 起）**：`user-api-preload.js` 不再维护按 source 的 `supportActions` 白名单，直接把源脚本声明的 `actions` 透传给 App；App 的 `normalizeSourceInfo` 只保留 `sourceContract.ts` 中 15 个合法 action（含 `probeSource/reportPlayback/exportHealthState/restoreHealthState/forceQualityProbe/cancelMusicUrl`），未知 action 不注册。契约 H10 看护。preload 同时透传 `fallbackOwner`，缺省由 `normalizeFallbackOwner` 归为 `host`。
- App 侧一次播放生成一个 `traceId`，经 `online.ts → music/utils.ts → init/userApi/index.ts → 5 个 musicSdk/*/index.js` 透传到 `musicUrl.info.traceId`；换源候选复用同一 `traceId`。
- 本地日志：`source_health_YYYYMMDD.jsonl` 按天滚动，失败 100% 记、成功 1/1 全量记录；缓存命中单独记 `cache_hit`，只说明本地已有 URL，不计入取链成功率；真实播放命中缓存另记 `play_result` 但不重复记链；单文件 2MB 封顶保留尾部；保留 7 天；失败时抓同 `traceId` 的源事件一起落盘。报告里的成功率按采样权重还原（历史成功样本 weight=5、失败 weight=1），新日志成功 weight=1，是本地实测而非服务端真值。
  面板表格的「源内成功率」来自音源快照，和「本地诊断」的播放成功率不是同一口径；前者看源自身探测，后者看 App 实际取链。
- 健康页「最近异常」默认折叠，点标题展开为四层：数据可信度（覆盖时长/是否截断）、近 24h 总体（取链/成功/失败/本地成功率）、错误码、其他线索；展开后仍展示异常规则（本地 0% 但快照健康、成功率跌 20pp、P95 翻倍、新错误码（仅在有前 24h 基线时判定）、最近 4 次快照成功率连续下降且累计 ≥15pp）；页面顶部趋势预警与报告共用同一条 `trend_decline` finding，不再维护第二套健康分阈值；同一错误码不会同时以“新错误码”和“近期失败”重复出现；取链/播放/探测按块分算，播放失败单列 `play_failure`、探测非 `UNKNOWN` 失败单列 `probe_failure`，`cache_hit` 与探测 `UNKNOWN` 不算异常；窗口覆盖不足时标记 `covered=false` 并提示实际覆盖时长；`new_code` 只写实际基线跨度，不宣称 7 天结论。趋势弹窗前端已下线，趋势历史仅进入诊断包与 `trend_decline` 判定；覆盖不足时错误码结论不展示。健康页的行内开关/单源探测会按源快照的 `platforms` 绑定到对应音源 API；不再对所有源统一取第一个声明 action 的 API。

诊断聚合按用户取链（`chain_result` + `context=user/refresh`，历史 `source_result` 兼容）/ 播放请求（`play_result`）/ 实际起播（`playback_start`）/ 探测（`probe_result`）/ 后台预加载（`chain_result` + `context=preload`）五块独立算成功率，`windows` 只代表用户取链；报告同时给出 `playWindows/playbackWindows/preloadWindows/probeWindows`，缓存命中单独计数。旧无 context 的 `chain_result` 归 `legacy`，只展示计数、不参与异常。健康页展开后按“取链 / 播放请求 / 实际起播 / 探测 / 后台预加载”五行分别展示近 24h 次数、成功数与成功率，禁止把播放成功或预加载混入用户取链口径。

「导出诊断」生成 `schema:2` 证据包：`manifest + report + events + snapshot + trend + logTail`；manifest 记录版本/计数/上限/截断标记/估算字节，事件最近 1000 条、趋势最近 200 条、日志尾部 UTF-8 64KB、总量 2MB 上限；快照与日志均递归脱敏 URL/歌名，手动分享/失败回退复制摘要，不自动上传、不自动关源。

**健康分语义（v1.9.2-b5 起，配套音源 v7.0）**：

| 项 | 值 |
|---|---|
| 量纲 | **0~10 分制**（一位小数，如 8.5）；内部评分 0~1 不变，快照输出 ×10 换算 |
| 颜色阈值 | **≥3 绿 / ≥−5 默认（黑） / <−5 红** |
| 负分 | 保留（严重异常源可为负）——配合 `closed 且成功率 0% 且健康分<0` → 状态显示「异常」红（v-b45 语义） |
| 无样本 | 显示 `-`（音源侧 successRate/avgTime 返回 null，v4.0 语义） |

**快照附加字段（v26.1 / v17.2 起）**：源条目除 `score`/`successRate`/`closed` 外还提供 `playDead`（播放死链标记）、`rateLimited`（连续多次 429 标记）与 `rateLimitActive`（当前仍在 429 退避期内）；App 的 `HealthItem` 已补这三个可选字段并在状态列展示，缺字段时按正常处理。`rateLimitActive` 一次 429 即可为真，`rateLimited` 需要连续多次被拒，两者不合并。

**面板分区排序（音源 v6.0 起）**：使用中 → 正常 → 待采样 → 休眠 → 已关（按 `lastUsedAt` 真实播放记录分组）。

> 评分公式与口径（成功率置信度收缩 / 均时惩罚 / 连败惩罚 / 版权失败不惩罚）见 [backend-api DEV_GUIDE §3.4b](https://github.com/luanmuc/backend-api/blob/master/docs/DEV_GUIDE.md)。

## 四c、音源配置面板（运行参数）

**入口**：设置 → 音源健康 → 「配置」按钮。面板只渲染音源 `config` 读模式实际返回的键；卡密（`ikunApiKey` / `lingchuanApiKey` / `xinghaiDeviceId`）和对象键 `raceBudgetPerQuality` 不渲染。

**持久化链路（v8.12.1，R95 更新）**：

1. 面板读取 `config` action 返回的当前值，按 `CONFIG_UNIT_CONFIG` 把 ms 自动换算成小时/分钟/秒/毫秒等直观单位。
2. 点「保存」先用 `buildConfigUpdates` 对 **32 个数字键 + 9 个布尔键（共 41 键）全量校验**；任一项非法则整次不提交，弹窗内逐项红字提示，不会出现“填错了却提示已保存”。
3. 校验通过后调用 `config` 写模式，再 `saveData('lx_source_config')` 写入本地存储。
4. App 下次启动时 `filterConfigForInjection` 只注入音源契约内的合法键（布尔必须真布尔、数字必须非负且在上限内、0 只允许 `verifyDurRatio` / `verifyDurGapSec`），再写入 `__lxSourceConfig`；旧死键、错误类型、超限值一律丢弃。

**唯一契约源**：`src/core/sourceConfig.ts`。健康面板、启动注入、保存校验都从这里读键表/默认值/上下限，不再各自维护白名单；新增音源配置键只改这一处。

### 数字参数（32 项）

| 键 | 名称 | 单位 | 默认 | 允许范围 |
|---|---|---|---|---|
| `cacheTtlMs` | 成功缓存有效期 | 小时 | 6小时 | — ~ 168小时 |
| `cacheTtlHighQualityMs` | 高音质缓存有效期 | 分钟 | 30分钟 | — ~ 10080分钟 |
| `failCacheNotFoundMs` | 404 失败缓存 | 分钟 | 60分钟 | — ~ 1440分钟 |
| `failCacheExpiredMs` | 过期/死链失败缓存 | 秒 | 60秒 | — ~ 3600秒 |
| `breakerThreshold` | 熔断阈值 | 次 | 3次 | — ~ 20次 |
| `breakerCooldownMs` | 熔断冷却时间 | 分钟 | 3分钟 | — ~ 30分钟 |
| `rateLimitBackoffMs` | 限速退避时间 | 秒 | 30秒 | — ~ 300秒 |
| `maxConcurrency` | 单源最大并发 | 个 | 2个 | — ~ 5个 |
| `rateWindowMs` | 限速窗口 | 秒 | 3秒 | — ~ 10秒 |
| `rateWindowMax` | 限速窗口最大请求数 | 次 | 5次 | — ~ 20次 |
| `healthCheckIntervalMs` | 健康探测间隔 | 分钟 | 10分钟 | 1分钟 ~ — |
| `raceBudgetMs` | 竞速总预算 | 秒 | 12秒 | — ~ 15秒 |
| `raceBudgetFloorMs` | 末档保底预算 | 秒 | 3秒 | 实际与总预算合计 ≤16秒 |
| `raceBatchSize` | 每批并发源数 | 个 | 3个 | — ~ 10个 |
| `raceBatchStaggerMs` | 批间错峰间隔 | 毫秒 | 300毫秒 | — ~ 2000毫秒 |
| `raceMatchWaitMs` | 竞速匹配等待 | 秒 | 0.6秒 | — ~ 5秒 |
| `coldStartTimeoutMs` | 冷启动源单源超时 | 秒 | 5秒 | 不得超过总预算；面板保存时高于总预算会直接拦截 |
| `coldStartProbeTimeoutMs` | 冷启动源探测超时 | 秒 | 30秒 | — ~ 60秒 |
| `coldStartWarmTtlMs` | 冷启动预热间隔 | 分钟 | 5分钟 | — ~ 60分钟 |
| `qualityShortCircuitSamples` | 档位短路样本门槛 | 次 | 3次 | — ~ 20次 |
| `qualityShortCircuitProbeMs` | 档位短路放行探路间隔 | 分钟 | 60分钟 | — ~ 1440分钟 |
| `verifyTimeoutMs` | 交付验真超时 | 毫秒 | 3000毫秒 | 500毫秒 ~ 10000毫秒 |
| `verifyMinOriginalSec` | 验真最短原曲时长 | 秒 | 90秒 | — ~ 3600秒 |
| `verifyDurRatio` | 验真时长比例阈值 | 倍 | 0.6倍 | — ~ 1倍（0 合法，表示关闭比例判定） |
| `verifyDurGapSec` | 验真时长差阈值 | 秒 | 15秒 | — ~ 300秒（0 合法，表示关闭差值判定） |
| `verifyDurMaxRatio` | 验真过长比例上限 | 倍 | 1.5倍 | 1 ~ 3倍（真实时长超过原曲该比例且差值超限判异常长音频） |
| `verifyDurMaxGapSec` | 验真过长差值上限 | 秒 | 180秒 | 1 ~ 1800秒（与比例同时满足才判异常长音频） |
| `allFailShortTtlMs` | 全失败短缓存 | 分钟 | 0.5分钟 | — ~ 10分钟 |
| `playDeadReviveMs` | 已摘除源复活试探 | 分钟 | 5分钟 | — ~ 120分钟 |
| `memoryMapMax` | 记忆表条目上限 | 条 | 2000条 | 1条 ~ 20000条 |

> 预设值也受同一张上下限表约束：`raceBatchStaggerMs` 的旧 `0` 预设和 `allFailShortTtlMs` 的旧 `15 分钟`预设已删除，因为它们在音源侧存不进去。

### 布尔开关（9 项）

| 键 | 名称 | 默认 |
|---|---|---|
| `verifyDelivery` | 交付前验真 | true |
| `truthfulQuality` | 音质标签回填真话 | true |
| `qualityFloor` | 128K 保底 | true |
| `verifyOnCacheHit` | 缓存命中再验真 | true |
| `previewUrlPreFilter` | 试听 URL 预筛 | false |
| `fragmentFallback` | 全档片段兜底 | true |
| `qualityShortCircuit` | 档位短路 | true |
| `coldStartWarmEnabled` | 冷启动预热 | true |
| `crossPlatformEnabled` | 跨平台兜底总开关 | true |

### 4 主状态 + reason（单一路径）

状态判定优先级：**USER_OFF / DEFAULT_OFF → AUTO_OFF_PROBE → SOURCE_SLEEPING → PLAYBACK_FAILED / RESOLVE_FAILED → 待采样 → 限流/熔断/半开/异常 → 可用**。页面只显示 4 个主状态：**可用 / 降级 / 暂停 / 已关闭**；reason 以本地化短标签显示在胶囊第二行，完整 reason 码保留在无障碍标签、诊断导出与本地日志中，排障时用 raw code 追溯。摘要只统计 4 主状态，合计等于音源数；页面不再展示旧状态桶，也不再维护第二套状态口径。

### 质量档矩阵（F16）

表格“音质”列可展开，按 128k / 320k / flac / flac24bit 四档分别显示请求数、成功、失败、业务失败、平均耗时、档位熔断/半开/限流；单位与“限流”文案走三语键，不再中英混排。无样本档显示 0 次并标记无样本，不把“未请求”误读成“0% 失败”；档位熔断只影响该档，源级成功率不再平均掩盖单档故障。

| 状态 | 含义 | 主状态 |
|---|---|---|
| 已关闭·用户 | 用户在 App 中关闭；`manualOff` 永久锁定，不竞速、不探测，只能由用户再打开 | `off` |
| 已关闭·默认 | 观察源或默认关闭源，未获得用户显式开启 | `off` |
| 暂停·探测自动关闭 | 探测连续失败自动关闭；不竞速，但**保留恢复探测**，探测通过自动开启；真实播放成功也可提前解除 | `paused` |
| 暂停·休眠 | 健康探测连续失败 3 轮，暂停探测、每 10 轮复活试探 | `paused` |
| 暂停·播放连续失败 | App 回传的真实播放连续失败 3 次，移出竞速链；默认约 5 分钟后只放一个半开试探，成功才恢复 | `paused` |
| 暂停·取链连续失败 | handler 连续返空/失败，进入恢复试探；不代表用户关闭 | `paused` |
| 可用·待采样 | 已启用但没有任何成功/失败/探测样本；不知道好坏，不是坏源 | `available` |
| 可用·正常 | 已启用且有样本，断路器闭合，可参与竞速 | `available` |
| 可用·使用中 | 最近 10 分钟有真实播放请求，排序置顶；仍归入可用 | `available` |
| 降级·连续异常 | 断路器闭合但成功率 0% 且健康分 <0，看着正常实际上游不可用 | `degraded` |
| 降级·限流退避 | 正在 429 退避期，当前不参与竞速，退避结束自恢复 | `degraded` |
| 降级·连续限流 | 连续多次 429，上游明显在限，比“限流退避”更重 | `degraded` |
| 降级·档位熔断 | 某源某音质档连续失败达阈值，冷却期不接该档请求 | `degraded` |
| 降级·半开试探 | 冷却后的试水态，只放一个请求；成功转正常，失败回熔断 | `degraded` |

## 五、如何测试音源

1. **本地替换**：手动用最新脚本覆盖 `assets/builtin_source.js`，`npm run dev` 跑 debug 包
2. **看日志**：设置 → 开启调试日志；或 `adb logcat | grep -i userApi`
3. **验证项**：搜索正常？播放返回的 URL 能播？音质降级链正确？歌词/封面正常？
4. **发布**：推到 `luanmuc/backend-api`，下次云编译自动带入

## 六、音源相关 FAQ

- **为什么音源不放在本仓库**：音源迭代频繁、与 App 发版解耦；App 每次构建自动拉最新，音源修复当天即可随新构建生效
- **为什么 App 里有多份「豆包定制」**：历史 bug 曾导致重复导入，当前版本启动时会自动清理旧的多余源
- **某首歌没音质可选**：聚合源对该歌探测到的实际音质有限，属正常；选择更低的音质即可
