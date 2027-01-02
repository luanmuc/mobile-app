# 上游播放机制对照与偏离审计（R178 · R179 · R180 · R181 · R182 · R183 补充）

> 对照基线：上游 `lyswhut/lx-music-mobile` **v1.9.5**（commit `ab57ea23`，本地只读克隆 `/tmp/upstream-lx`）。
> 本仓基线：`luanmuc/mobile-app`（底座 v1.9.5，R178 已推送并发布 v1.9.5-b9，提交 `7ff26540`；R179/R180 已推送并发布 v1.9.5-b10，提交 `72d8e06e`；R181–R183 已推送并发布 v1.9.5-b11，提交 `af9c4283`）+ 聚合音源 `luanmuc/backend-api`（v10.19.3 已发布提交 `b7f5c9d`；v10.20.0 已推送并随 v1.9.5-b10 发布，提交 `8066342`；v10.21.0 已并入 v10.23.0 推送：`15-verify` 通用占位歌名标签不误判错歌、`20-race-first` 搜索精确档同降档 300ms 短窗且从竞速开始计时；v10.22.0 已并入 v10.23.0 推送：身份判定统一与软拒绝记账、搜索候选 n=2/3 重试、MP4/OGG 标签与未知非文本类型放行；v10.23.0 已推送并随 v1.9.5-b11 发布（R183，提交 `cfe4642`）：质量置信度/未验真不抢跑 exact/取消贯通/URL 统一出口/探针期限/健康快照逐档资格/异步探测，App 侧联动健康模块 A1–A7 与 `cancelMusicUrl` 15 action 契约）。
> 目的：回答“本仓改了哪些播放机制、哪些改动引入了不必要的 bug、后续如何守住边界”。

## 1. 上游原版播放机制（事实）

| 环节 | 上游 v1.9.5 行为 | 代码位置 |
| --- | --- | --- |
| 默认音质 | `player.playQuality: '128k'`；`getPlayQuality` 要求 `musicInfo.meta._qualitys[q]` 与 `global.lx.qualityList[source]` 同时包含才可用 | `src/config/defaultSetting.ts`、`src/core/music/utils.ts` |
| 取链 | `getMusicUrl` 先按请求档 `targetQuality` 查缓存命中即返回；未命中调用 `handleGetOnlineMusicUrl` | `src/core/music/online.ts` |
| 缓存写入 | 用 handler 返回的**实际交付档** `quality` 写到 `saveMusicUrl(musicInfo, targetQuality, url)`（解构变量遮蔽了请求档）；无 TTL、无验真、无 `expiresAt` | `src/core/music/online.ts` |
| 源失败回退 | 主源抛错后 `onToggleSource()` → `getOtherSource()` 跨平台搜索 → `getOnlineOtherSourceMusicUrl` 逐候选尝试 | `src/core/music/utils.ts` |
| 下一曲预取 | 仅在进度 `duration > 10 && duration - now < 10`（最后 10 秒）且本曲尚未预取时触发；取链后用 `isCached(url)` + `checkUrl(url)` 检查，两者都失败才 `getMusicUrl({ isRefresh: true })` 重取；无内存交接、无滚动保鲜 | `src/core/init/player/preloadNextMusic.ts` |
| 切换音源 | 播放器优先使用 `musicInfo.meta.toggleMusicInfo` 取链（原版自动换源语义） | `src/core/player/player.ts` |

## 2. 本仓偏离项与处置

| # | 本仓改动 | 动机 | 实际副作用 | R178 处置 |
| --- | --- | --- | --- | --- |
| 1 | **R172** 默认音质改成 `flac24bit`，并用 v2.6 迁移无条件覆盖老用户设置 | 按用户截图预设播放设置 | 冷启动第一首按 `flac24bit` 现场跑完整高音质降档链（多档串行，最高单档 6s 预算），实测 15s 预算耗尽/9~10s 才降档；后续歌曲有预取接力才不卡。是“打开软件第一首很卡”的主因 | **已修**：默认恢复 `flac`；设置版本 2.6→2.7，仅把仍为 R172 强制值的用户恢复为 `flac`，不再覆盖用户显式选择 |
| 2 | **R170/R171** 预取从“最后 10 秒”扩成“起播即预热 + 滚动保鲜 + 内存交接”，`online.ts` 新增 `prefetchHandoffMap` | 解决切歌早于末尾 10 秒/短 TTL 过期导致切歌卡 1~2 秒 | 预取拿到 `fragment=true` 的 6 秒试听片段也直接交接给真实播放，导致试听版绕过完整取链被直接播成整曲 | **已修**：`takePrefetchHandoff` 遇 `fragment=true` 直接丢弃交接，真实播放强制重新走完整取链；整曲预热/保鲜保留 |
| 3 | **R165** App 缓存严格同档：请求 `flac24bit` 只查 `flac24bit` 槽，降档交付（如 320k）不写请求档槽 | 防止跨档冒充高音质 | 缓存里永远只剩实际交付档槽，下一次请求 `flac24bit` 仍 miss，每首都在重跑降档链（首曲卡顿的放大器）；与上游“按交付档写”同样存在请求/交付档错位 | **已修**：缓存条目新增 `quality` 元数据记录真实交付档；`online.ts`/`utils.ts` 读缓存按真实交付档回传与读子源；取链成功双写请求档槽与交付档槽，展示仍按真实档。取舍：同一首歌在缓存 TTL 内会复用已记录的降档结果而不再重试更高档（换取切歌/首曲速度）；切换音质走 `isRefresh` 立即重取，TTL 过期后重新尝试 |
| 4 | 音源仓 `raceBudgetPerQuality.flac24bit` 默认 6000ms | 给无损 24bit 更多竞速时间 | 第一档就吃掉 6s，后续降档预算被挤光；用户体感首曲 10s+ | **已修**：默认 6000→2500ms，保留降档余量；`02-config.js`/`22-chain.js` 双处一致 |
| 5 | 音源仓 `bitrate$0/$1` 早拒只记 `fragmentUrl` 不记确定时长，`classifyFragmentCandidate` 对 `dur=null` 直接放行 | 早期为“未知时长 handler 试听”保留的通道 | 酷我 `bitrate$1` 6 秒试听链被 B 方案当“试听版”兜底交付；该缺口自 v9.9.1 设 30s 下限就存在，不是 b6~b8 新增 | **已修**：`assertNotExactTrialUrl` 早拒标记 `fragmentKnownTrial=true`；条目写 `knownTrial`；`classifyFragmentCandidate` 明确试听标记一律 `too-short`，不参与 B 方案兜底 |
| 6 | 缓存 TTL（已验真按档位/`expiresAt`、未验真 2 分钟、片段禁落盘）与验真 | 上游永久缓存会复用失效直链；第三方音源链接普遍带签名过期 | 无（这是必要的安全偏离） | 保留；R178 仅纠正降档条目的交付档标记 |
| 7 | 自定义音源 `getAvailableQualitys` 不检查单曲 `meta._qualitys`，只看源级 `qualityList` | 自定义音源是聚合脚本，单曲声明常不完整 | 可能向源请求该曲并不支持的档位，交给源内降档 | 保留；R178 缓存按真实交付档后不再冒充 |
| 8 | `fallbackOwners[source] === 'source'` 时 App 跳过宿主侧 `getOtherSource` 跨平台搜索 | 音源仓已内置跨平台兜底/锚点，避免重复请求与两个预算体系打架 | 若脚本内部链全失败，App 不会再用上游的跨平台搜索兜底；目前未观测到因此产生的回归 | 保留并观察；若后续日志出现“脚本内全败但其它平台可播”再评估放开 |
| 9 | 播放器不再自动采用 `toggleMusicInfo`（始终用当前歌曲请求） | 定制版取消“自动切换音源/换歌”行为，避免播放中悄悄换曲 | 无直接 bug；依赖音源仓内部跨平台兜底保证可用性 | 保留（产品决策） |
| 10 | **R178 追加排查**：源仓 `13-chain-helpers.js` 跨平台兜底在 grace 抢跑且搜索超时后，会用先到的 `NETWORK_ERROR` 覆盖主链随后返回的 `PREVIEW_FRAGMENT`/`NOT_AUDIO` | 主平台慢时提前跨平台搜索 | 例如测试曲请求 320k 时，主链明确只有 6 秒试听，却被报成“网络错误”，App/日志误判为可重试网络失败 | **已修**：`primaryErr` 存在时统一以主链失败码收口；新增 `u-cross-platform` U16，16/0 |
| 11 | **R179 追加排查**：源仓 `20-race-first.js` 在 v10.18.0（`f69f1fe`）把降档候选改成无限等待慢速同档主源（rank 2 等全部同档主源结束、rank 0 等全部候选结束） | 想让慢速真无损反超快降档 | 无预热的随机手动点歌被星海解析 1.1~2.1s + 32KB Range 验真 1.4~1.6s 拖到约 3 秒；快源 5ms 已就绪也不能开播 | **已修**：源仓 v10.19.4 撤回无限等待，恢复 `raceMatchWaitMs`（600ms）有界窗口；App R179 起播后 700ms 后台严格请求精确档（`info.waitForExactMs` 4500ms），拿到更高真实档位且当前歌仍在播时保留进度切回；暂停后恢复同一首仍会继续升级（切歌/停止才清空）；`r165-quality-flow` 7/0、G29 |
| 12 | **R180 追加优化**：搜索+降档候选（rank 0）等待窗口固定 600ms 且慢源启动顺序不定；suyin 内层 2.5s 完整探针与后续 32KB 验真重复；刚验真 exact 缓存每次命中仍复验；后台升级不可取消、启动早于下一首预热、可能抢并发/限流 | 缩短随机点歌首播等待、减少双重探针与后台升级对首播/预热的干扰 | 首播可能被慢速搜索源拖满窗口；重复探针增加 1~2s；升级与预热并发抢额度；切歌后旧升级请求源侧仍跑到结束 | **已落地**：源仓 v10.20.0 首批 ID 主源优先、搜索+降档等待 300ms、rank 提升按首候选重算窗口、suyin 内层 1 字节 Range 1200ms 预筛、exact 缓存 60s 免重探（old/unknown/临期仍复验）；App R180 signal 全链透传 + 取消时调 `canceleFn` 通知源仓取消、后台升级让路下一首预热、启动延迟 300ms、补耗时日志；`r165-quality-flow` 11/0、G30、PF11、P1-CANCEL |

## 3. 结论

- **上述两个用户可见问题都与“偏离上游播放机制”直接相关，但不是上游本身的 bug**：
  1. 首曲卡顿主因是本仓 **R172 用迁移把默认音质强行改成 `flac24bit`**（上游默认 `128k` 且按单曲能力裁剪），再叠加音源仓 `flac24bit` 单档 6s 预算；
  2. 试听版回潮主因是音源仓**自 v9.9.1 就存在的 `bitrate$1` 未知时长通道**，被 R171 新增的**内存交接**直接消费放大。
- **R165 严格同档缓存**本身方向正确（防跨档冒充），但缺少“真实交付档”字段导致降档结果无法复用，是首曲卡顿的放大器，不是根因。
- **播放器核心（队列、播放状态、音频焦点、Media3 执行层）仍沿用上游/fork 实现**，R178 未改；R179/R180 仅在 `player.ts` 取链完成后追加后台升级（可取消/让路预热/延迟 300ms）与保留进度 `setResource` 替换，跑的还是既有 fork 播放原语；偏离集中在“音质选择、预取、缓存、源内裁决、后台升档”五层。
- **联动复核补充**：R178 实网复测测试曲《只为见你一面（合唱律动版）》默认 `flac` 已两次完整交付（`xinghaiBackend` 2.99s、`helloworldKw` 3.96s，均 `verified=true/exact`）；`320k` 也可由 `xinghaiBackend` 2.77s 完整交付。源站瞬态 503/只返回 6 秒试听时不再交付试听版，失败码保持 `PREVIEW_FRAGMENT` 而不被跨平台搜索超时改写成 `NETWORK_ERROR`（U16 护栏）。

## 4. 后续护栏（避免再次因偏离引入 bug）

1. **设置迁移只增不覆盖**：迁移可以补新增键和调整默认值，但不得把用户已有显式值（尤其 `player.playQuality`）无条件覆盖为更高档位。
2. **预取结果分层**：片段（`fragment=true`）永不直接交接给真实播放；内存交接只服务完整曲目，且保持单曲单档、队列/设置变更即失效。
3. **缓存键与交付档解耦**：任何“请求档槽位复用降档结果”的缓存必须同时记录并回传真实交付档；切换音质仍走 `isRefresh` 强制重取。
4. **预算分级**：高音质单档预算不得超过整体预算的一半，保证低档兜底有时间完成（当前 flac24bit 2500ms、其余 5000/6000ms）。
5. **音源仓兜底判据宁缺毋滥**：任何精确试听标记（`bitrate$0/$1` 等）不得进入试听版兜底；未知时长且无法验真的片段按失败处理。
6. **偏离集中、可回归**：新的偏离项必须同时补回归断言与文档；跨仓联动修改 App/源仓时要同步核对 `quality`/`fragment`/`verified`/`cacheable`/`expiresAt` 五个字段语义。
7. **秒播与高音质解耦（R179 起）**：普通点歌只用有限窗口（`raceMatchWaitMs=600ms`）保证秒播；任何“等更久拿高音质”的请求必须走独立后台升级（`waitForExactMs` 严格模式），不得阻塞首播，且切歌/暂停/停止必须按请求代际丢弃晚到结果；暂停只清定时器不丢任务，恢复播放仍是同一首时继续后台升级，切歌/停止才清空升级任务。
8. **首播优先级与去重探针（R180 起）**：首批竞速 ID 主源优先、搜索+降档 300ms 窗口；任何新增后台任务（升级/预热/巡检）不得抢在下一首预热之前占满源仓并发，发现预热在飞应让路；后台升级请求必须携带取消信号并能沿链通知源仓 `cancelMusicUrl`；缓存免重探仅适用于带 `verifiedAt` 的刚验真 `exact` 同档条目，`unknown/estimated/verified=false`/临期条目必须继续复验。
