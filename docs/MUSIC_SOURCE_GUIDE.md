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
| `actions` | 提供的接口：`musicUrl`（取播放链接）、`lyric`（歌词）、`pic`（封面）、`health`（健康快照，v4.0 起）、`toggle`/`probe`（单源开关/整轮手动探测，v4.0 起；全局探测 App 先确认再应用）、`probeSource`（单源探测，默认只读；用户确认后可 `apply:true` 落账，v8.14 起）、`reportPlayback`（App 真实播放回传，v8.14 起）、`config`（配置热更新）、`trend`（健康趋势，v8.0 起）、`healthEvents`（只读事件环形缓冲，2.4 方案）、`exportHealthState`/`restoreHealthState`（健康持久化，v8.13.0 起）、`forceQualityProbe`（强制高质探路，v8.13.1 起） |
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

## 四、聚合源内部结构（豆包定制 v10.4.0）

> 每次构建自动拉取音源仓库 master 最新版，以下为当前结构；随音源迭代会更新。
> **产物状态**：`v9.0.0` 为**模块化拆包 + 发布签名 + 版本区间语义**（2026-11-18：`src/legacy.js` 由 6272 行拆到 **1290 行**，逻辑迁入 **33 个 `src/core` 模块**，`06-binding.js` 的 `bindDep/dep` 做依赖注入、legacy 注册 110 条，只留 3 个启动期求值定义；发布包支持 **ed25519 验签**（源仓 `scripts/sign-release.js` 签名，App 内置 `k1` 公钥验签后才采用）；health 快照改**版本区间判定**（撤掉 7 元素白名单）。产物 **7071 行 / 362008 bytes**；**App 侧验签能力（`src/core/sourceUpdate/verify.ts`）在 B2 后挂到手动「更新音源」路径：同一通道拉 `lx-source.js` + `.manifest.json`，过 size / sha256 / ed25519 三道闸（fail-closed）后才导入；启动期自动更新已下线**）。此前 `v8.16.4` 为播放摘除档位归因版（2026-11-17：修疑-31——真实播放失败按「触发档」归因，三次失败同档则不摘整源、其他有真实成功史的档（含 128k 保底）继续可用；跨档失败仍按源级摘除；归因档随健康快照 `playDead.quality` 持久化（旧快照按源级）。产物 **6083 行 / 320161 bytes**；**App 侧无需改代码**——`playDead.quality` 只是源侧快照里的新字段，App 透传恢复即可，`playDead.streak/deadline` 与健康面板消费字段均未变）。此前 `v8.16.3` 为本地拦截码收口版（2026-11-17：按源仓 `docs/archive/READTHROUGH_v8.16.2.md` 结论修 R-13——`skipReason()` 改走 `peekRuntime:true` 只读分支（旧实现会把冷却已满的 `open` 档推进 `half-open` 并占掉唯一半开名额）；`PLAYBACK_FAILED` 升一等错误码（新增 `PLAYBACK_DEAD` 裁决：不交付 / 不记账 / 不写失败缓存，日志不再被兜底成 `NETWORK_ERROR`）；`PROVIDER_SPECS` ↔ `SOURCE_HANDLERS` 逐字段交叉断言进 `y-provider-contract` Y16。产物 **6060 行 / 318733 bytes**；**App 侧无需改代码**，消费字段（`successRate`/`byQuality`/`reqCount`/`qualityShortCircuit`/`state`/`offReason`/事件码）均未变，`PLAYBACK_FAILED` 只是源侧内部码，不新增 App 可见码）。此前 `v8.16.2` 为逐行通读缺陷全修版（按源仓 `docs/archive/READTHROUGH_v8.16.1.md` 第六节顺序修完 R-01~R-12：档位熔断随快照持久化、按**真实交付音质**入账并记降级样本、播放失败与取链账本分账、快照 `eligible` 走运行期资格、半开试探键清理命中、半开名额后置消费、`gateErr` 带 `code`/`sourceId`、跨平台兜底可取消、兜底判据结构化、失败缓存 `ttl=0` 死分支删除、provider 不再回写调用方对象等；产物 6045 行 / 317403 bytes；**App 侧无需改代码**，消费字段 `successRate`/`byQuality`/`reqCount`/`qualityShortCircuit`/`state`/`offReason` 均未变）。此前 `v8.16.1` 为健康态跨版本恢复版（源仓已推送 master 并建 tag `v8.16.1`：健康快照版本判定由「严格白名单」改为「数值 ≤ 当前源版本即接受」，旧版本账本（熔断/档位短路/播放摘除）不再随音源升版被整包丢弃；未来版本与非法结构仍拒绝。App 侧同步：`compareSourceVersion()` 旧版本接受、未来拒绝，交源前把 `sourceVersion` 归一为当前版本）。此前 v8.15.1 为契约与死配置收口版（源仓已推送 master 并建 tag `v8.15.1`：健康态源版本 8.15.1 兼容 8.14.1、删除 2 个未登记键/4 个死模板/未消费 timeoutMs、429 退避统一由 rateLimitBackoffMs 决定）；v8.15.0 为预算边界与归因版（`BUDGET_EXHAUSTED` 不摘源、总预算+末档保底硬顶 16s、冷启动不得超总预算、单链预算 0 宽限；已推送 master、建 tag `v8.15.0`，并随 App b133 发布）。此前 v8.14.1 为 HDM-3 健康数据分层版（L0 用户控制意图永久化、controls-only 去 7 天 TTL、未知 control 源跳过；已随 b129 发布）。v8.14.0 为音质优先与 CI 编排版，随 App `v1.9.2-b126` 发布（内置源 `8.14.0`）；v8.13.1 此前随 b125 发布。源仓 tag `v8.14.0` @ `f3a3e75`（已并入 `qualityCeilingApplied` 与第 14 个 action 声明），App Build `43619278134`（b126）success，5 个 APK 已上传；上一版 b125 Build `43605546128`。
>
> **P3 持久化 v2（v8.13.0，2026-11-13）**：Redis 无关的宿主侧健康持久化。源侧 `exportHealthState`/`restoreHealthState` 升 schema v2：健康元数据（`breaker/byQuality/playDead/qualityShortCircuit`）与用户控制（`controls`）分离；**v1 不再接受**（b117 起删除，旧 v1 快照首次读取即被清理，2026-11-16 复核确认设备上已无可恢复对象），健康态跨音源版本恢复改为按 `x.y.z` **数值比较**——旧版本快照接受、同版本接受、未来版本拒绝；controls-only（`sources:{}` + `controls`）不绑 `sourceVersion`，用户开关不因源升版丢失；`healthV2Enabled=false` 回旧 v1 导出。健康态仍 7 天 TTL、256KB，禁止 `url/successUrl/cache/name/singer/account/cookie/token/headers/body` 等键，**不恢复** `successCache/failCache/fragmentUrlMap/qualityCeilingMap`。App `src/core/sourceHealthPersistence.ts` 健康快照写单一 canonical key `@___SOURCE_HEALTH___global`，控制独立写 `@___SOURCE_CONTROL___global`（v2、64KB、7 天 TTL）；旧平台键 `kw/wy/tx/mg/kg` 首次读取迁移并清理。`getMusicUrl/getHealth` 首个请求前等待 restore，控制先于健康恢复；`getHealth` 成功后异步 save，失败只降级不阻断播放。跨平台目标收敛为 `tx→wy→kw`；mg/kg 保留直连，但 `suyinKuwo` 实际交付酷我 CDN 时 `sourcePlatform` 回填 `kw`。源仓 `aa-p3-persist` 10/0、`health-persistence-v2` 8/0、`u-cross-platform` 15/15（U15 先红后绿）；App `check_source_health_persistence` 17/0、`check_health_event_pipeline` 10/0（源事件白名单/去重/三块隔离，`sourceEvents` 落盘前脱敏）（canonical key A12/A13、v2 拆分 B1/B2、v1 兼容 B4、存储异常 A10、五平台并发 A11、G5 动态源/版本 G5-A1）、`check_health_persistence_v2` 9/0（Q1~Q9）。G5 已关闭：不再维护 12 个 provider 固定名单，`sourceVersion` 取源快照自带值，宿主只校验源 ID 形态；增源/升版不再需要改 App 常量。
>
> **注**：`v10.4.0` 为音源本体当前版本（**凭据治理与生命周期收口**，2026-12-23：公开 bundle 移除 4 个硬编码凭据（`huibqRequestKey`/`cxzjaWyToken`/`yunmgeKwToken`/`suyinQQKey`，改由宿主 `__lxSourceConfig` 注入，`config` 读模式脱敏）；`cxzjaWy`/`yunmgeKw` 默认关闭、缺凭据报 `CONFIG_ERROR`；退役 `suyin163`/`huibq`/`juheTx`/`ikun`（4 active）与 `suyinQQ`/`suyinMigu`（2 probation），`55-probation.js` 空清单；新增共享基础设施快照 `shared-infrastructure.data.js` 与 `scripts/shared-infra-audit.js`（`112.84.131.0/24`、`154.219.110.116/32` 关联源与域名到期预警，进入健康快照/provider `sharedInfrastructure`）；`source-inventory` 增 `ACTIVE_ALLOWLIST` 一进一出与 probation≥7 天断言；契约 **19 登记 / 19 上链 / 0 观察、默认开启 17**；端点 **31 条 / HostKeeper 23 规则**；产物 **540154 bytes / 10970 行**；App 运行时契约零改动，4 个凭据键为 source-only 不注入，`cxzjaWy`/`yunmgeKw` 默认关闭）。上一版 `v10.3.0` 为（**酷我补源**，2026-12-23：新增第 25 个登记源 `yunmgeKw`（云萌阁酷我，kw 链位次 11，`https://api.yunmge.com/api/song_kuwo?token=…&name={歌名 歌手}&n=1&num=10`，仅接 128k/320k/flac；按歌名+歌手查询并校验返回 `song_id` 与请求 rid 一致、歌名/歌手/时长 ±5s；flac 只取 `2000kflac` 且 `.flac` 结尾项；上游 `code 511/429` 归一 `RATE_LIMIT`；token 来自拾光音源公开脚本；`flac24bit` 明确 `PARAM_ERROR`）；契约 **25 登记 / 23 上链 / 2 观察、默认开启 19**；产物 551132 bytes / 11375 行；端点登记 39；HostKeeper 域名规则 29；App 同步三语言 `health_source_yunmgeKw` 文案，运行时/配置契约零改动）。上一版 `v10.2.0` 为（**网易补源与限流修复**，2026-12-22：① 新增第 24 个登记源 `baimusicWy`（wy 链位次 14，`http://106.55.0.102/baimusic/musicurl.php?source=wy&musicId={id}&quality=128k|320k|flac`，仅接 128k/320k/flac，`flac24bit` 实测回退 128k mp3 不映射，前置校验仅接受 `music.126.net` 并拒绝 `d1.music.126.net/dmusic/`，明文 HTTP 裸 IP 仅作链尾候选）；② `cxzjaWy` 将 429/511/514 统一归一 `RATE_LIMIT`；契约 24 登记 / 22 上链 / 2 观察、默认开启 18；产物 543098 bytes / 11223 行；端点登记 38；App 同步三语言 `health_source_baimusicWy` 文案，运行时/配置契约零改动）。上一版 `v10.1.0` 为（**三源扩展**，2026-12-22：① `luoyueTx` 增加 QQ `flac24bit`（`api.vkeys.cn` quality `14`，实测 192kHz/24bit FLAC）；② 新增酷狗官方直连源 `kugouOfficial`（`kg` 链位次 2，免费曲 `songsearch` + `trackercdn` 直链，付费曲明确 `NOT_FOUND`，`flac/320k/128k` 三档）；③ `qishuiFallback` 扩展 `flac` 分支（汽水原始 WAV `track_v2` → `vehicle data.video_list`，失败不回落 320k AAC，`faultDomain:qishui`）；契约 23 登记 / 21 上链 / 2 观察、默认开启 17；产物 537653 bytes / 11099 行；App 同步三语言 `health_source_kugouOfficial` 文案，运行时/配置契约零改动）。上一版 `v10.0.0` 为（**源接入引擎 v2**，2026-12-21：Provider 清单 v2 收口 `meta + handler + probe + endpoints + faultDomain + deliveryPlatform` 单一真源，`scripts/generate-manifest.js` 生成注册表/开关/探针/契约计数/HostKeeper 清单并由 `--check` 守漂移；新增按故障域跨源熔断（同域 2 个不同源基础设施失败/60s → 冷却 5min，业务失败不计）；跨平台交付统一 `finalizeDelivery` 输出 `crossPlatform`/`fallback.mode`；K32 播放失败清 successCache/跨平台缓存并写最近健康样本、不改累计账本；`__debug` 由 89 增至 101 个验证钩子；契约 22 登记 / 20 上链 / 2 观察、默认开启 16；产物 514514 bytes / 10529 行；App 契约/运行时零改动，无需改代码或文案）。上一版 `v9.15.0` 为（**可信调度修复版**，2026-12-21：移除静态 `verified` 排序/竞速偏置；搜索匹配源 `suyinKuwo`/`qishuiFallback`/`kuwoOfficial` 只作候选等待 ID 匹配源并启用 `identityStrict`；健康分增加最近 20 条 / 6h 半衰窗口；契约 22/20/2、默认开启 16；产物 488236 bytes / 9600 行；App 契约/运行时零改动）。上一版 `v9.14.0` 为（**洛雪音源包反混淆补查版**，2026-12-20：全量反混淆 29 份夸克脚本 + VM 抓隐藏请求，新增 `cxzjaWy`（wy11，128k/320k/flac）、`bileizhenWy`（wy12，直出流，hires 部分真 24bit 由验真判档）、`nanorockyWy`（wy13，999000 实测 192kHz/24bit）三条独立网易云线路；契约 22 登记 / 20 上链 / 2 观察、默认开启 16；产物 483823 bytes / 9524 行；App 侧同步三语言 `health_source_cxzjaWy` / `health_source_bileizhenWy` / `health_source_nanorockyWy` 文案，运行时/配置契约零改动）。上一版 `v9.13.0` 为（**洛雪音源包接入版**，2026-12-20：`xinghaiBackend` 从 kw 扩到 kw/wy/kg——wy `flac24bit→master` 192kHz/24bit、kg `flac24bit→hires` 44.1kHz/24bit 且用 `mainHash`、kw 上限仍 flac、429 归一 `RATE_LIMIT`；`changqingVip` 更名长青海棠并从 kw 扩到 kw/wy——wy 走 `/music/wy_song_kw.php` 主备主机（`musicapi.haitangw.net` / `music.haitangw.cc`），`standard/exhigh/lossless/sky` 四档，`flac24bit→sky` 实测 96kHz/24bit；不新增登记源，契约仍 19 登记 / 17 上链 / 2 观察、默认开启 13；产物 473772 bytes / 9292 行；App 侧仅同步三语言 `health_source_changqingVip` 文案为「长青海棠（酷我/网易）」，运行时/配置契约零改动）。上一版 `v9.12.0` 为（**架构收口版**，2026-12-19：`dep()` 隐式依赖显式化——354 次/74 名收敛到 4 处/2 名（`admit`×3、`computeEligibility`×1，全在 `19-dispatch.js`），legacy `bindDep` 111→2 条；新增 `26-handler-registry` / `36-runtime-state` / `37-health-constants` 单一持有运行态、健康常量与处理器注册表；`legacy.js` 1214→229 行纯装配入口（`sourceConfig`→`41-source-config`、14-action 分发→`42-action-router`），公共导出 27 项 / `__debug` 89 项不变；`25-handlers` 抽 `assertProviderPlatform`/`previewFragmentError`/`resolveTxSongMid`/`suyinPlatformProvider` 取链适配器收敛样板；兼容 re-export 标注 `[compat-reexport-frozen]` 冻结，配置键白名单/上下限集合冻结并由 `g-meta` M6 固化回归；App 契约/运行时零改动；产物 468792 bytes / 9223 行，core 45 模块，契约仍 19 登记 / 17 上链 / 2 观察、默认开启 13）。上一版 `v9.11.0` 为（**框架续作版**，2026-12-19：新增源发现/复活/转正/维护统一流水线 `scripts/source-pipeline.js`（manifest 真源 + ecosystem 候选 → discover/resurrect/promote/maintain/rejected 队列，`--json`/`--ecosystem`/`--now`）；新增源×档位统计驱动排序 `computeQualityHealthScore` 与 `sortChainByHealth(chain, quality)`（有效样本 ≥2 时源级分与档位分 0.5/0.5 混合，无样本/未传 quality 保持旧排序），`22-chain` 主路径显式传 `selectedQuality`；配置热更新白名单/校验/脱敏抽离 `src/core/40-config-admin.js`（legacy 1320→1214 行，core 40 模块）；新增回归 `quality-chain-sort` 7/0 与 `source-pipeline` 7/0；App 契约/运行时零改动；产物 468938 bytes / 9212 行，契约仍 19 登记 / 17 上链 / 2 观察、默认开启 13）。上一版 `v9.10.0` 为（**架构收口版**，2026-12-19：供应商元数据单一真源迁移到 `src/providers/*`，`25-handlers` 只登记实现函数并由契约校验 `SOURCE_TOGGLES`/锚点/复核日一致；按职责拆出 `08-media-parse` / `17-health-score` / `17-health-snapshot` / `20-race-first` / `23-chain-state` / `32-suyin163`（父模块仅再导出，导出面零变化）；K30 资格层锚点剔源补回归并收口文档；产物 467276 bytes / 9159 行）。上一版 `v9.9.1` 为（**念心 12 秒试听闸门加固版**，2026-12-18：交付前真实性闸门补三条——无原曲时长时 45s 整曲可信下限 `verifyMinPlausibleSec`、探针无结论 8s 重试 `verifyRetryTimeoutMs`、放行带 `unverified` 且跳过 6h 成功缓存；另给全档片段兜底加时长下限 `fragmentFallbackMinSec=30`（source-only，短于 30s 的已知片段宁可报 `PREVIEW_FRAGMENT` 失败也不标「试听版」交付，0=关闭，时长未知不设限）；产物 462685 bytes / 8919 行；2026-12-19 源侧裁决层收口（零行为变更：纯策略统一归口 05-verdict，App 契约/运行时零改动，回归 verdict-consolidation 32/0）；念心 kg 上游仍可能给 12s 试听；App 配置契约 40 数字键 = 32 暴露 + 8 source-only）。上一版 `v9.9.0` 为（**四新源接入版**，2026-12-18：新增 `nianxinMcp`（念心MCP，wy/tx/kg，wy 96k/24bit、tx 24bit、kg 基础 hash）、`miguOfficial`（咪咕官方 PC listen PQ/HQ/SQ/ZQ24，mg 首源）、`qishuiFallback`（星海 qs 通道五平台链尾兜底，真全曲 AAC ~260kbps，不改 App 平台枚举）、`kuwoStream`（kw master 192k/24bit + atmos）；FLAC STREAMINFO 位深判 flac24bit，`REPORT_QUALITIES` 补 `flac24bit`；契约 **19 登记 / 17 上链 / 2 观察，默认开启 13**；产物 454162 bytes / 8770 行；App 联动见 R95 变更）。上一版 `v9.8.0` 为 R93 全量审计修复版（2026-12-17：调度/裁决、媒体验真、suyinKuwo 动态档位、changqingVip 三档映射、晴亮备用、suyin163 默认暂停（默认开启 10→9），15 登记 / 13 上链 / 2 观察；App 联动见 R94 变更）。上一版 `v9.7.0` 为（**R92 m4a 码率分档版**：K48 结案。旧映射只有 `>=256kbps → 320k` 一条线，193kbps 的 AAC-LC 真身（晴亮 `C600…m4a`，6,519,764B / 269.8s）被低报成 128k，48kbps 的 HE-AAC 串烧被高报成 128k。现按 AAC 主观等效分带：`>=160kbps → 320k`、`96~160 → 128k`、`<96 → 128k`，且 `<96` 在验真结果里打 `lowBitrate` 标记（只写日志与返回值，不进任何持久化 schema，App 侧零改动）；`ogg` 单独留一支仍按 `>=256k → 320k`，未知码率保留请求档。回归 `R87b`（193k → 320k/exact/low=false）与新增 `R87c`（48k → 128k/low=true）红绿双向，R 组 27/0；`equiv-snapshot --fast` 差异 0；契约仍 **15 登记 / 13 上链 / 2 观察**（默认开启 10）；产物 409666 bytes / 7812 行）。此前 `v9.6.1` 为（**R88 m4a 真时长与过长护栏版**：真网络取证发现点《晴天》(269s/tx) 时 `suyinKuwo` 交付的是《晴天+告白气球》串烧——506.4s / 3,085,464B / HE-AAC 48kbps，文件标签 `title=晴天+告白气球` 已写明；旧实现两处失守：①m4a 分支不解析时长（`durationSec` 恒 null），时长比例判据对 m4a 整条失效；②比例判据只看「更短」，ratio 1.88 / gap +237s 一路放行。现补 ①`parseMp4Duration` 读 `moov/mvhd`（实测 mvhd 在文件头 44 字节处，1KB 探针足够；v0/v1 两种版式），m4a 由此拿到真实时长并按 `字节×8÷时长` 回填码率；②`verifyDelivery` 增「过长」护栏：真实时长 > 原曲 150% 且多出 > 180s 判 `MISMATCH`。回归 `R87a/R87b` 双向红绿；真网络复测同一请求改由 `luoyueTx` 交付 M800 320k。另登记 K48：m4a 码率→音质档只有 256k 一条线，193kbps AAC 记 128k（低报）、48kbps HE-AAC 也记 128k（高报），分档待定。契约仍 **15 登记 / 13 上链 / 2 观察**（默认开启 10）；产物 408960 bytes / 7800 行）。上一版 `v9.6.0` 为（**R87 失效源清理版**：①`juheTx` 关源——`api.music.lerd.dpdns.org` 全域（`/tx`、`/kw`、`/init.conf`、根路径、`/v1/tx`）一律 `HTTP 429` + `error code: 1027`（Cloudflare「website has been suspended」，站点挂起而非限流），上游 v3 仅单域名无备用，`SOURCE_TOGGLES.juheTx=false` 保留 handler 与 tx:3；②`qingliangTx` 主线路 `music.lzmhhh.com/api/music/url` 恒 `401 NEED_PASS`，按上游 v2.1.0 `qq-dedicated` 移植备用 `api.xunhuisi.store/API/QQMusic/Song.php`（实测 `code 200` + `music_url`，`Range 206 audio/mp4 6519764B`、magic `ftypmp42`），主线路结构化失败才切、取消/超时原样上抛；契约仍 **15 登记 / 13 上链 / 2 观察**（默认开启 10）；产物 406019 bytes / 7769 行）。上一版 `v9.5.0` 为（**R86 ikun 关源版**：上游 `pdone/lx-music-source` 2026-12-05 commit `a7bead4`「chore: 归档失效音源 ikun 与 sixyin」已删除本源；2026-12-10 实测 `POST https://c.wwwweb.top/music/url` → `HTTP 404` + `{"code":404,"message":"接口不存在"}`（GET 同 404），备域 `api.ikunshare.com` / `www.ikunshare.com` / `ikunshare.com` 均 `NXDOMAIN`；本仓 `SOURCE_TOGGLES.ikun: true → false`，保留 handler 与 `kw:7 / wy:5` 链位次（复活改回 `true` 即可），巡检与健康表按既有「关闭源跳过取链、不计失败分母」逻辑自动剔除；契约不变 **15 登记 / 13 上链 / 2 观察**（默认开启 11）；产物 402230 bytes / 7730 行）。上一版 `v9.4.0` 为（**R85 星海域名迁移版**：上游 v3.2.23（2026-12-07）公告「旧域名已被注册局封禁」，primary/middle/backup 三域统一为 `yy.kxwa.top`；本仓 `XINGHAI_BACKEND_APIS` 由 `yy1/yy.zddyr.top` 改为 `yy.kxwa.top`，保留有序候选结构且末位候选给完整重试；巡检端点表 23→22 条、`PAYLOAD_CHECKS`/`probe-identity` 同步；2026-12-10 实测 kw 128k/320k/flac 三档 code 200、链 `206 audio/x-flac 55397039B`，产物 401023 bytes / 7725 行）。上一版 `v9.3.3` 为（**R83 治理版**：①Provider Contract 复核日改按源滚动窗口——每项声明 `reviewEveryDays` 7~365 天，15 个登记项到期日由全员 2026-12-07 摊到 12-23 / 01-22 / 02-21，上链源只要登记 `reviewAt` 也纳入校验；②启动期 `probeEngineCapabilities()` 自检 Date.now / new Date / `Date["parse"]` 可读性 / Object.freeze / Proxy，结果只写日志，不扩 digest schema；③App「更新音源」新增 manifest `size+sha256` 完整性校验：同版本 manifest 拿得到就逐字节校验、不符拒绝覆盖，拿不到则 fail-open（K36 前提不变）；④新增六平台落库字段矩阵门禁 `check_builtin_sdk_contract.js`（M1~M6，14 条）；产物 400561 bytes）；上一版 `v9.3.2` 为（**R82 注释归因订正版**：`src/core/35-source-switch.js` 里「runtimeToggles 的 Proxy 是 R80 真机根因」的旧注释按 K41/K42 更正为 Date-Proxy（真根因是 `Date` 被包成 Proxy + 宿主 preload 冻结 `Date.parse`）；同版登记 K43（`reviewAt` 集中 2026-11-23，14 天宽限到 2026-12-07 集体过期，需提前复核）；运行行为零改动，产物 397273 bytes）；上一版 `v9.3.1` 为（**R81 真机 Proxy 兼容版**：复核日校验的 `Date.parse` 换纯算术 `parseYmdToMs` —— 真机 QuickJS 2024（`wrapper-android 2.4.0`）把 `Date` 包成 Proxy、宿主 `user-api-preload.js` 的 `freezeObjectProperty(globalThis)` 冻结 `Date.parse`，读取即抛 `proxy: inconsistent get`，v9.2.0/v9.3.0 真机初始化必挂；V8/Node/旧版 QuickJS 都不校验这个 invariant。src 内 `Date.parse` 调用归零，新增 `r81-proxy-compat` 6 条守卫）；此前 `v9.3.0` 为（**R80 Audius 新平台版**：① 音源侧新增第 6 个平台 `au` 与源 `audius`（`api.audius.co/v1`，免 key）——`/v1/tracks/{id}` 校验 `is_streamable`（false 的曲 `/stream` 实测 404，如 qRgvP），通过后返回 `/stream` 链（302 → `creatornode.audius.co`，跟随得 `206 audio/mpeg` 8.49MB）；au 只有 mp3，128k/320k 两档同文件，不参与 tx/wy/kw 跨平台兜底；② App 侧同步新增 `au` 平台类型、Audius 搜索适配（`src/utils/musicSdk/au/musicSearch.js`，按 `is_streamable` 过滤、`offset` 分页）与 `source_real_au` 三语言文案；③ 登记口径 **15 登记 / 13 上链 / 2 观察**；产物 395641 bytes）。此前 `v9.2.0` 为（**R79 新源与主备双域版**：① 新增 `luoyueTx`（落月 tx，`api.vkeys.cn/music/tencent/song/link`）——128k 4.31MB / 320k 10.79MB / flac 55.39MB 三档实测真音频（`fLaC` 魔数命中），只接 v3 `song/link`（同站 `/v2/music/tencent/geturl` 只给 960KB 试听片段）；tx 链变四源 `suyinKuwo → qingliangTx → luoyueTx → juheTx`，tx 风险档 **high → medium**；② `xinghaiBackend` 改主备双域：`yy1.zddyr.top`（新主域，避开部分地区 DNS 拦截）→ `yy.zddyr.top`（旧备域），仅网络错误/超时/5xx 切换、4xx 与业务码不切；③ **mg 零源结论纠正**：`suyinMigu` 经 11-21 与 R79 两次复测均为 `code 502`（上游 IP 被咪咕限），`xinghaiBackend` 的 mg 分支对任意 mid 恒定返回同一首（`name` 传「晴天」「演员」返回完全相同的 URL，3.9MB ID3v2.3）→ 无法证明交付的是点的那首，**不可接入**，mg 仍无可用源；登记口径 **14 登记 / 12 上链 / 2 观察**；产物 392277 bytes）。此前 `v9.1.7` 为（**R76 全量通读修复版**：恢复对称——sanitized 携带 `playDead.quality`（白名单档位枚举或 `*`，非法拒整包）、FLAC VORBIS_COMMENT 长度改小端 + ID3v2.2（3 字符帧/3 字节尺寸/TT2·TP1·TAL）标签解析、快照只读化（gate/资格/链构建三处 `setProbe:false`，不再布防短路探路）、时长字段 `interval` 回退（App 只发 `mm:ss`）、G9 缓存 key 含时长分槽（无时长时与旧 key 完全一致）、`verifyDurRatio` 配置吃进字节保底启发式、解析先原串后清洗（含撇号歌名不洗坏）、探测 PASS 复位档位熔断器（展示与资格同口径）、冷启动预热锚点按平台分表（`COLD_START_ANCHORS`）、探针曲池轮换同步清 singer/duration（不再拿错配身份探测）、契约复核日 14 天宽限门禁（`validateProviderContracts(nowMs)` 时间可注入，过期必红）+ reviewAt 收口为**真实复核日 2026-11-23**（R78 增反向判定 `REVIEW_FUTURE_TOLERANCE_MS=24h`：写未来日期即契约失败，堵住「用未来日历绕过 14 天宽限」）；新增门禁 `test/audit/r77-fixes.js`（**27 条**：G12 往返全字段等价 / G13 真实字节夹具 / G14 快照纯度 / R78 B10 reviewAt 未来日期，红绿双向 7 轮旧形态重演）；`npm test` 48→49 脚本、审计合计 589→**615**；产物 379380→**386202 bytes**。**R78 真复核结论（2026-11-23，App 侧须知）**：`oiapi` 的 `Kuwo_Music`/`QQ_Music`/`163_Music` 三接口均 `404 code -13001`「接口不存在或已下线」→ `suyinKuwo`（kg/mg 唯一上链源）失效、`juhe` 全域 `429`、仅 `qingliangTx` 与 `suyinMigu` 可出链；**kg / mg 当前零可用源**，App 侧表现为这两平台取链会走跨平台兜底；拓扑与产物行为未改（v9.1.7 不含源启停变更，外部失效登记为源仓 K34）；源仓待推，manifest 待 CI `sign-release` 重签）。此前 `v9.1.6` 为（**源级能力备档 K03 + 交付身份校验 K31 + `anchors` 一致性门禁**：`provider()` 的 `anchors` 由死字段变成被逐键验证的约束，七处与实现不符的声明全部对齐（`suyinKuwo`/`kuwoOfficial`/`suyinMigu` 按名搜索 → 声明 `[]`；`huibq`/`ikun` 去掉 `rid` 补 `hash`；tx 家族去掉 `musicId` 只留 `songmid`/`id`；`songId` 认清为**函数第二参数**而非 `songInfo.songId`）；`getUrlWithFallback` 入口新增 `flattenSongInfo`，把 App 侧 `meta` 摊平到顶层（顶层优先、只补空缺），源可按自己真实字段工作；交付前新增 `checkDeliveryIdentity` 直接读 ID3/FLAC 标签判身份（有标签且歌名不匹配 → 任何源都拒 `SONG_MISMATCH`；无标签只在 `identityStrict` 源且被判片段时拒，避免误杀真实现场版）；链空改抛 `PARAM_ERROR` 不再落成 `NETWORK_ERROR` 被 App 当网络抖动无限重试；新增门禁 `test/audit/anchors-contract.js`（13/0 + 并集 5/5，负向注入 `rid` 立刻红）。产物 367386→**378819 bytes**、sha `9681214e`，源仓 `bfeca32`，manifest 已由 CI `sign-release` 重签（`f79472e`））。此前 `v9.1.5` 为失效源退役标记（**失效源退役标记**：`suyinQQ` 端点级下线（`oiapi.net/api/QQ_Music` 返 `404` + `code -13001`「接口不存在或已下线」，`br=4/5/7` 三档响应完全一致）、`suyinMigu` 真实上游 `api.xcvts.cn/api/music/migu` 返 `200` + body `code 502`「服务器 IP 可能被咪咕限制」（**`oiapi.net/api/Migu` 也已 404 但不在该链路上，不据此定案**）、`huibq` kw/wy 双档 `HTTP 503` 保留默认关闭待复活；**只改 `src/core/35-source-switch.js` 注释、行为零变化**，产物 366678→**367386 bytes**，源仓 `adf38da`）。此前 `v9.1.4` 为按平台音质上限版（`ikun` 新增 `maxQualityByPlatform`（kw=flac / wy=320k），链层三处按档位过滤改为「平台上限优先、否则回落全局 `maxQuality`」；`juheTx` 能力声明 flac→320k（交付闸门早已识别 flac 档实返 mp3 并记 `deliveryQualityMap`，真正问题是声明虚高、进 flac 候选却永远给不了）；wy 探测曲目由《晴天》改为《海阔天空》/Beyond（id 347230、326s）——网易云无周杰伦版权，原 `id=2652820720` 实为翻唱版，`probe-songs.js` 新增 `expectSecOf(platform)`。产物 366678 bytes、sha `82ac6458`；源仓已推 master `dd72710`、CI 全绿、`sign-release` 回写 `dd9e421`（ed25519 已重签）；门禁：provider 契约 16/0、冒烟 67 组、QP 12/0、f-repo 57/0、`source-audit --quick` 15/15）。此前 `v9.1.2` 为 telemetry 阶段 2 的云端聚合补丁（`play.bySource`/`byQuality`/`sourceVersions`、窗口重叠合并）；此前 `v9.1.1` 为音源本体版本（**模块化拆包 + 发布签名 + 版本区间语义**：6272 行单文件拆为 1290 行装配层 + 33 个 `src/core` 模块；发布包 ed25519 签名、App 内置公钥验签；health 快照按版本区间判定；源仓门禁 `v9-gate[core]`、新增 `layer-check`/`cross-repo-version`/`schema-parity`；当前为源仓本地单提交，推送后随下一次 App 构建进包）。此前 `v8.16.4` 为播放摘除档位归因版（疑-31，一档播放死不连坐同源其他档；`readthrough-fixes` RF1~RF21、`y-provider-contract` Y16；源仓本地单提交）。此前 `v8.16.3` 为音源本体版本（本地拦截码收口：R-13 `skipReason` 只读副作用修复、`PLAYBACK_FAILED` 一等码 + `PLAYBACK_DEAD` 不记账裁决、`PROVIDER_SPECS` 交叉断言；新增/扩写源仓回归 `readthrough-fixes` RF19~RF20 与 `y-provider-contract` Y16；当前为源仓本地单提交，推送后随下一次 App 构建进包）。此前 `v8.16.2` 为音源本体版本（逐行通读缺陷全修：R-01~R-12 全修，新增源仓回归门禁 `readthrough-fixes` RF1~RF18；当前为源仓本地单提交，推送后随下一次 App 构建进包）；此前 `v8.16.1` 为音源本体版本（健康态跨版本恢复：`isAcceptedSourceVersion()` 数值比较，旧版本快照可恢复、未来版本拒绝；已推送 master 并建 tag `v8.16.1`，随 App b142 起进包）；此前 `v8.16.0` 为音源本体版本（新增 `qingliangTx`（晴亮 tx 线路）：登记 13 / 上链 11 / 观察 2，tx 变三源 `suyinKuwo → qingliangTx → juheTx`；晴亮取链必带 Referer，超时/竞速/取消全走我方框架；已推送 master 并建 tag `v8.16.0`（2026-11-16 00:19，源仓 `1edc6df`），随 App b135 起进包）；此前 `v8.15.1` 为音源本体版本（仅源仓发版、建 tag `v8.15.1`，**未随任何 App 包发布**：b133/b134 内置 8.15.0，b135 起内置 8.16.0）；此前 `v8.15.0` 为音源本体版本（预算边界与归因；健康态 schema 仍为 8.14.1，升级不清健康账本）。此前 `v8.14.1` 为音源本体版本（在 v8.14.0 音质优先播放 + 真实交付档回填/片段标记/置信度 + K08 唯一高质源 10min 探路 + K07 `forceQualityProbe` + 源仓 CI 并行编排；在 v8.13.1 审计修复版之上）。此前 `v8.13.1`（v8.13.0 代码修复 + 补升版本串，确保 App `Source.tsx` 能识别更新；2026-11-12 源完全体基线 + 2026-11-13 P3 持久化/矩阵）。此前 `v8.12.5`（2026-11-12 死代码清理：删除未被任何路径调用的 `getFailCached` 包装与 `safeConsole.error`，运行行为不变；源仓 25 个测试入口全量回归（核心 19 + 压测 3 + 专项 3））｜v8.12.4（P2 负向归因：缺片返回 `TRUNCATED_MEDIA`、`byteLength`/base64 不符返回 `BAD_ENVELOPE`，probe/admit 均保留错误码；`x-media-envelope` X1~X12 先红后绿）｜v8.12.3（P2 桥媒体信封：App 对声明 `inited.mediaEnvelope=2` 的脚本，把 binary 响应改为 `{__lxMedia:2,encoding:"base64",byteLength}`，>256KB 按 256KB 分片；源侧 `toBytes` 识别信封并按片独立解码，`byteLength` 不符返回 null；`x-media-envelope` X1~X8 先红后绿）｜v8.12.2（P1 降级所有权：5 个平台显式声明 `fallbackOwner="source"`，App 对声明源不再重复换源；v8.12.1 跨平台缓存失效 + 面板开关：`toggleSource` 关闭/开启子源时清 10min 跨平台结果缓存、成功缓存命中若来源已被手动关闭则丢弃重解析、`crossPlatformEnabled` 总开关已暴露到 App 配置面板、`u-cross-platform` 10 条；v8.12.0 跨平台兜底：主平台 `NOT_FOUND`/同名错歌/网络超时时按 `tx→wy→kw` 换平台，严格歌名归一 + 歌手分词 + 时长 ±5s，命中后用目标平台自己的 songmid/id/rid 走目标源链；确定性失败立即回退、`NETWORK_TIMEOUT` 等 6s grace；10min 跨平台缓存 + `cross_platform` 事件；`juheTx` 默认开启。跨平台 3 个配置键中，`crossPlatformEnabled` 已暴露到 App 配置面板（默认 true）；`crossPlatformGraceMs`/`crossPlatformSearchTimeoutMs` 仍只读（面板不可写））。此前的 `v8.11.7`（2026-11-10 健康面板配置可管：`config` 写模式开放 8 个布尔开关并严格校验类型，数字白名单补齐高音质缓存/验真/竞速批/冷启动/档位短路共 13 键，`verifyDurRatio`/`verifyDurGapSec` 允许 0；`e-extra` 94 条）。此前的 `v8.11.6`（2026-11-10 收尾加固：`buildSourceChain` 过滤改用无副作用 `structuralSkipReason`、`toggleSource` 开/关都清账、`fallbackRace` 改 `attempts+admit`（交付类码优先）、`probeByHeaders` HEAD 补证；`r-admission` 23 条）。此前的 `v8.11.5`（2026-11-10 **L4 裁决层落地**：把散在六处的「判定 + 记账」收成 `admit()` 单一入口 + `ADMISSION_POLICY` 策略表 + 三个调用点；新增 L0 归一层 `toBytes`/`kindOf`/`headerEvidence`，修 App 桥 `JSON.stringify(Buffer)` 导致的全源 `NOT_AUDIO`；代表码改为交付类优先，`NOT_AUDIO` 不再被 `NOT_FOUND` 吞成 1h 歌级锁；`clearSourceLedger` 统一清账治「关源/重开无效」；弱证据 TTL 一律 ≤60s；`r-admission` 18 条先红后绿）。此前的 `v8.11.4` 为 2026-11-10 云端真测 F-01 **错歌兜底修复**：`xinghaiBackend` 缺 `songmid` 时旧实现兜底成 1 号歌（该源只按 mid 出链、歌名不参与校验）→ 必交付别人的音频；片段兜底（B 方案）又只判「是不是 5 秒音频」不判「是不是这首歌」，不存在的歌会被标成「试听版」交付。现改为缺 id 直接 `PARAM_ERROR`，且 B 方案以「有 hash/mid 锚点」为前提，无锚点报错不猜歌；`q-dfix` Q5 先红后绿）。此前的 `v8.11.3`（源开关失败缓存失效：`toggle` 开启某源时按该源 `platforms` 前缀清 `fail_<平台>` 失败缓存，旧实现只重置熔断/探测状态、开启后仍命中「歌不存在 1h」；`v8.11.2` 通读缺陷修复：Juhe `code` 字符串/数字归一、303 重定向校验宽松比、`flac24bit` 起跑补齐 320k 档、`CONFIG_ERROR` 失败缓存按 5 分钟过期；`v8.11.1` **交付真实性闸门**：交付前 1KB 字节验真、标签按实交付音质回填、128k 保底、片段标「试听版」不缓存；`v8.11.1` 另修非法协议误报 `LINK_EXPIRED`、同歌同档并发合并、星海备按映射表过滤平台、审计脚本接入 CI）。此前巡检脚本侧迭代（`v8.10.5`~`v8.10.11`）已并入本版基线；`gdWy` 已于音源仓 `39a0fa8` 默认关闭。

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
- **action 透传（P0 起）**：`user-api-preload.js` 不再维护按 source 的 `supportActions` 白名单，直接把源脚本声明的 `actions` 透传给 App；App 的 `normalizeSourceInfo` 只保留 `sourceContract.ts` 中 14 个合法 action（含 `probeSource/reportPlayback/exportHealthState/restoreHealthState/forceQualityProbe`），未知 action 不注册。契约 H10 看护。preload 同时透传 `fallbackOwner`，缺省由 `normalizeFallbackOwner` 归为 `host`。
- App 侧一次播放生成一个 `traceId`，经 `online.ts → music/utils.ts → init/userApi/index.ts → 5 个 musicSdk/*/index.js` 透传到 `musicUrl.info.traceId`；换源候选复用同一 `traceId`。
- 本地日志：`source_health_YYYYMMDD.jsonl` 按天滚动，失败 100% 记、成功 1/1 全量记录；缓存命中单独记 `cache_hit`，只说明本地已有 URL，不计入取链成功率；真实播放命中缓存另记 `play_result` 但不重复记链；单文件 2MB 封顶保留尾部；保留 7 天；失败时抓同 `traceId` 的源事件一起落盘。报告里的成功率按采样权重还原（历史成功样本 weight=5、失败 weight=1），新日志成功 weight=1，是本地实测而非服务端真值。
  面板表格的「源内成功率」来自音源快照，和「本地诊断」的播放成功率不是同一口径；前者看源自身探测，后者看 App 实际取链。
- 健康页「最近异常」默认折叠，点标题展开为四层：数据可信度（覆盖时长/是否截断）、近 24h 总体（取链/成功/失败/本地成功率）、错误码、其他线索；展开后仍展示异常规则（本地 0% 但快照健康、成功率跌 20pp、P95 翻倍、新错误码（仅在有前 24h 基线时判定）、最近 4 次快照成功率连续下降且累计 ≥15pp）；页面顶部趋势预警与报告共用同一条 `trend_decline` finding，不再维护第二套健康分阈值；同一错误码不会同时以“新错误码”和“近期失败”重复出现；取链/播放/探测按块分算，播放失败单列 `play_failure`、探测非 `UNKNOWN` 失败单列 `probe_failure`，`cache_hit` 与探测 `UNKNOWN` 不算异常；窗口覆盖不足时标记 `covered=false` 并提示实际覆盖时长；`new_code` 只写实际基线跨度，不宣称 7 天结论。趋势弹窗支持 1h/24h/7d 窗口切换，按历史时间戳过滤，并显示播放/探测近 24h 分块；覆盖不足时错误码结论不展示。健康页的行内开关/单源探测会按源快照的 `platforms` 绑定到对应音源 API；不再对所有源统一取第一个声明 action 的 API。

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
