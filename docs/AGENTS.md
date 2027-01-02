# AGENTS.md — 多账号/多智能体协作规范

> 本仓库由**多个豆包账号共同开发**。此文件供 GitHub Copilot / 豆包 / 任何智能体读取，避免互相踩踏。
> **核心原则：master 直推即发版，只推已验证的改动；核心逻辑与高冲突区改动先走实证验证链。**
> **健康数据（HDM-3）**：L0 用户控制意图永久、无 TTL、跨 sourceVersion；L1 健康元数据 7 天 TTL 且绑 sourceVersion；L2 事件 7 天滚动。v1 不迁移、不兼容。事件必须带 `context`：`chain_result` 是 URL 获取尝试，`play_result` 是播放请求/URL 就绪，`playback_start` 是播放器真实起播；`cache_hit` 单列，预加载/legacy 不参与用户异常。改健康统计前先读 `docs/AUDIT_PLAN_HEALTH_DIAGNOSTICS.md`。

## 项目一句话

洛雪音乐（mobile-app）**定制版** App：fork 自上游 lyswhut 原版 v1.9.1（fork 点 `fb848072`），已合并至上游 v1.9.5（`ab57ea23`）的共存包（`com.luanmuc.lxmusic`），内置豆包定制聚合音源（云编译时从 `luanmuc/backend-api` 自动拉取）。

## 目录结构

```
README.md                   用户视角：定制功能一览/默认设置差异/文档索引
docs/MERGE_GUIDE.md         开发协作：高冲突区/设置迁移规则/代码地图（合并上游前必读）
docs/FAQ.md                 定制版常见问题
docs/CUSTOM_CHANGELOG.md    定制历史（bN 随底座版本重置，底座升版即从 b1 计数）
docs/RELEASE_SOP.md         发布流程/版本号规则/测试清单（push 即发版）
docs/DEV_CONVENTIONS.md     多账号开发规范详情（分工/提交/评审裁决）
docs/DEV_SETUP.md           开发环境搭建
docs/DOWNLOAD_DESIGN.md     下载管理器技术设计（改下载代码前必读）
docs/MUSIC_SOURCE_GUIDE.md  音源体系与 QuickJS 契约
docs/KNOWN_ISSUES.md        已知缺陷/限制（编号化管理）
docs/UPSTREAM_LIFECYCLE.md  上游依赖生命周期管理（增/活/衰/替）
scripts/                    工具（check_ts_syntax.js / gen_change_log.py / check_docs_consistency.js）
publish/                    CI 生成的版本信息（勿手改，构建时自动覆盖）
```

## 常用命令

```bash
# 语法检查（524 个 TS/TSX，每次改动后必跑）
node scripts/check_ts_syntax.js

# 音源标签实际平台契约（9 条：preload→userApi→utils→online→PlayInfo/通知栏 + 拼装矩阵）
node scripts/check_source_platform_label.js

# 音源健康本地诊断契约（54 条，含 action 透传/日志回迁/缓存命中）
node scripts/check_health_diagnostics.js
# 音源健康本地诊断压力（10000 条聚合/5MB 日志/脏行容错/异常依赖不抛）
node scripts/check_health_diagnostics_stress.js
# 音源健康本地诊断深度审计（51 条：统计口径/窗口覆盖/异常正反例/隐私/多字节/10 万条）
node scripts/check_health_diagnostics_deep.js
# 本地诊断视图模型审计（24 条：折叠态/四层分组/缓存命中/空态/1 万次构建）
node scripts/check_health_diagnostics_view.js

# 门禁归属：健康契约 54 + 视图 24 + 日志目录 15 条在 release.yml 构建前阻塞；压力 14 + 深度 51 + 视图 24 + 日志目录 15 条在 health-stress.yml（每周/手动）
# 健康状态/文案/文档一致性：anomaly 8 + event 10 + persistence 9 + state 7 + status 10 + ui 11 + download 3 + docs 18 已在 release.yml 构建前阻塞
# 源仓 HEAD CI 闸门（构建前硬阻断；源仓最近一次 push CI 必须 success，且绿提交是当前 HEAD 祖先）
node scripts/check_source_ci_gate.js
# 本地 API 被 403 限流时的离线旁路复核（Actions 页面内嵌 JSON + 本地 merge-base）
node scripts/check_source_ci_gate_offline.js

# 文档一致性检查（推送前必跑：扫描文档中过时版本号/依赖引用，见「文档同步规范」）
node scripts/check_quality_request_runtime.js
# 推前一条命令跑完 CI 同判据（解析 release.yml 的 lint/checks 段，不会与 CI 漂移）
npm run preflight      # App 侧；双仓联调加 npm run preflight:all（含源仓 self-check/docs-audit/npm test）
                       # 检查项仍从 release.yml 解析（当前 58 项），但本地跑法已提速：8 路并发 + tsc 增量 + eslint 缓存；
                       # 纯文档改动会自动跳过 tsc/eslint（云端 paths-ignore 本就不触发），并发度用 PREFLIGHT_JOBS 调
node scripts/check_docs_consistency.js
# L4 文档一致性巡检（低风险自动修复：TS 文件数/底座 bN/track-player commit；--dry-run 只报告）
node scripts/docs-audit.js

# 提交 + 推送（push 即触发云编译发版 `vX.Y.Z-bN`；push 前必须先 fetch 检查远端，见协作规则第 8 条）
git add <文件> && git commit -m "<type>(<scope>): <中文描述>" && git push origin master
```

## 本地诊断报告口径（`healthDiagnostics.ts`）

- **成功全量记录 + 历史权重兼容**：失败 100% 落盘（`sampleWeight=1`）；成功 1/1 全量记录（`sampleWeight=1`），历史 1/5 样本仍按 `sampleWeight=5` 还原。窗口 `total/ok/failed/successRate` 一律按权重重算，`p95` 仍用原始延迟样本；历史无权重事件按 1 计。异常规则里的前后 24h 成功率也必须用同一加权口径，禁止直接拿落盘条数相除。
- **App 侧取链账本**：`recordPlayResult` 在成功/失败都从真实 `attempts` 落顶层 `chain_result`（无 attempts 时用结果本身一条），不再依赖源侧 `source_result`；失败仍额外保存嵌套 `source_events` 供证据包展开。预加载通过 `recordPlay:false` 只记取链、不伪造播放。
- **缓存命中与缓存播放**：缓存命中单独记 `cache_hit`，只说明本地已有 URL，不计入取链成功率；真实播放命中缓存时额外记一条 `play_result`（`recordChain:false`），既不让播放数为 0，也不重复放大取链数。预加载命中缓存不写任何播放/缓存事件。页面显示“24h 缓存命中 N 次（不计入取链）”，用于解释“听歌了但取链为 0”。
- **窗口覆盖 `covered`**：由**全量 outcomes 的最早时间戳**判定（`coversWindow(outcomes, now, ms)`），不是窗口内样本；`coverage` 额外给出事件数、首末时间、`coveredMs`、`truncated`。7 天未被覆盖时摘要必须写“本地日志仅覆盖最近 X，7 天结论仅供参考”。
- **按源拆分 `breakdown`**：按 `sourceKey|platform|quality` 加权聚合，按 `total` 降序截 10 行，用于回答“是哪个源/平台/音质坏了”，不再让 `platform` 单键把同源拆成两个身份。
- **证据包**：`attempts` 把 `source_events` 展开为 `traceId/sourceId/ok/code/latencyMs`（上限 50 条）；并带 `appVersion`、`sourceVersion`；`trend/logTail` 保留但日志尾部经 `redactDiagnosticText` 脱敏。
- **异常条目**：除 `traceIds` 外提供 `samples`（时间/源/错误码/耗时/traceId，最多 5 条），UI 点标题展开；分享不可用时回退复制摘要。快照趋势最近 4 次连续下降且累计 ≥15pp 时生成独立 `trend_decline`，不替代本地 `rate_drop`。


## 版本推进协议（任一账号说「发布」即按此执行）

1. 确认代码改动已完成 + 语法检查 0 错误 + 文档一致性检查通过；
2. push master 即触发云编译发版（`v1.9.5-bN`，bN 自动递增）；
3. 编译完成后 Release 自动创建 APK 附件；
4. 一次发布 = 一次 push = 一个 bN；用户说"重新编译"则直接 push 或 workflow_dispatch。

## 协作规则（多账号直推 master）

1. **小改动**（≤1 个缺陷、风险低、不碰高冲突区）：可直接 master 提交，但必须过语法检查 + 推送前 checklist。
2. **功能改动 / 高冲突区改动**（播放器 / 下载器 / 设置默认值 / 音源体系 / CI）：先本地验证并走实证验证链，确认无回归再直推（仓库无 PR 流程，靠验证链 + 发布后验证兜底）。
3. **提交信息**：Conventional Commits 风格 + 中文描述；一次提交一个主题，不混入无关改动。
4. **每次改动必须更新**：`CUSTOM_CHANGELOG.md` 顶部 + 涉及的功能文档（下载→DOWNLOAD_DESIGN、音源→MUSIC_SOURCE_GUIDE、CI→RELEASE_SOP）。
5. **改默认值必须走设置迁移机制**（见 `MERGE_GUIDE.md`），禁止静默改值，README「默认设置差异」表同步更新。
6. **合并上游**：按 `MERGE_GUIDE.md` 流程；高冲突区文件以本仓库为准人工评估；播放器核心以原版为准最小适配。
7. **禁止**：把令牌/密钥写入提交或文档；提交 node_modules/构建产物；未验证就宣称"应该能用"。
8. **推送前强制检查远端（多账号防覆盖）**：本仓库由多个豆包账号共用同一令牌开发，额度有限时可能中断或只推送了一部分。**每次 `git push` 前必须先 `git fetch origin` 并对比 `origin/master` 与本地 HEAD**：
   - 若远端领先（有其他账号的新提交），**必须先 `git pull --rebase origin master`**，以最新代码为基线；
   - rebase 后重跑语法检查（`node scripts/check_ts_syntax.js`）+ 文档一致性检查（`node scripts/check_docs_consistency.js` + `node scripts/docs-audit.js`），确认自己与对方的改动都存活；
   - 有冲突必须读对方实现再解决，**禁止整块覆盖**他人已实测的功能；
   - 推送被拒绝（non-fast-forward）时，立即 rebase 再推，**禁止 force push（`-f`）**；
   - 若其他账号已完成同一主题（如版本升级、健康分同步），直接复用其结论、合并到自己的文档行，不重复劳动；
   - **额度中断恢复时**：先 fetch 看远端状态，确认上次中断在哪一步（代码已改未推 / 文档未同步 / 自检未跑），从断点继续，不从头重做。
9. **未推送前，一仓只保留一个提交（用户口径，强制）**：本地可以边改边提交（便于断点/回滚），但**在用户明确说"推送"之前**，必须把这些本地提交 `git reset --soft origin/master` 合并成**一个**提交再推；一个推送 = 一个提交 = 一个 bN。禁止把开发过程的碎提交一起推上去。合并后用 `git rev-list --count origin/master..HEAD` 自检，结果必须是 `1`。


## 实证开发流程（强制）

> **铁律：没有实证依据的改动不进代码；没有走完验证链的改动不进 master。**

### 验证链（从轻到重，逐级通过）

| 层级 | 验证内容 | 方法 | 能发现 |
|---|---|---|---|
| L0 静态 | 语法/类型/lint/结构 | `node scripts/check_ts_syntax.js`（524 文件 0 错误）+ `node node_modules/typescript/bin/tsc --noEmit`（0 error）+ `node node_modules/eslint/bin/eslint.js . --ext .js,.jsx,.ts,.tsx`（0 error / 0 warning）+ `git diff` 自查 | 语法错误、类型错误、调试残留 |
| L1 逻辑 | 行为/状态流 | 代码走查、必要时补单测 | 逻辑缺陷、状态机错误 |
| L2 接口 | 依赖/音源 | curl/实测（音源接口、上游 API、npm 包） | 接口失效、协议不匹配 |
| L3 真机 | 端到端 | 装包实测（下载/播放/权限/更新） | 宿主差异、集成问题 |
| L4 回归 | 全量 | `docs/RELEASE_SOP.md` 发布前测试清单 | 回归破坏 |

> 发布构建（`release.yml` 的 `lint` / `checks` 前置 job，`Android` 依赖其全绿后构建）额外阻塞：`tsc --noEmit`（0 error）+ 全仓 `eslint`（0 error / 0 warning）+ 28 条只读/运行时门禁 `check_ts_syntax.js`（524 文件）、`check_source_config_contract.js`（36 条）、`check_source_contract.js`（17 条，15 action 含 R183 `cancelMusicUrl`、含 P1 fallbackOwner、P3 持久化 action、R89 au 默认下线、SF-02 缓存契约透传与 SF-09 外部取消）、`check_source_update_logic.js`（44 条，b131→b132 升级、在线高版本不被旧内置源覆盖、缺 @version 不覆盖、升级基线锚定内置源、pending 切源对账、@version 锚定文件头、二次读 assets 回填）、`check_source_health_persistence.js`（19 条，canonical key、旧键迁移、v2 拆分、存储异常降级、五平台并发、G5 动态源/版本）+ `check_health_persistence_v2.js`（9 条，control 独立 key、v1 兼容、迁移、TTL/64KB）+ `check_health_event_pipeline.js`（11 条，源事件白名单、去重、三块隔离、落盘脱敏）+ `check_health_state_v2.js`（7 条，4 主状态 + 本地化 reason）+ `check_health_ui_mapping.js`（16 条，主状态 UI、reason 本地化、质量矩阵三语、资格裁决、平台风险、凭据弹窗）、`check_source_platform_label.js`（13 条）、`check_playback_budget.js`（21 条，24s 预算、attempts、play_result 落盘与候选缓存）+ `check_quality_request_runtime.js`（13 条，自定义源按 qualityList 请求、内置源双裁剪、设置档不越级/不升档、端到端实收 type=flac/attempts、P1-CACHE 片段缓存回读、P1-CANCEL 中止信号调用 canceleFn 返回 CANCELED）+ `check_playback_ownership_runtime.js`（21 条，mock 外呼计数、16 源错误码全覆盖与候选竞速取消、英文界面无中文）+ `check_player_progress_runtime.js`（4 条，setProgress 以 totalTime 为分母）+ `check_release_state_contract.js`（6 条，tag/回写/push fail-closed + README 同步正则与文案不漂移）、`check_media_body.js`（6 条，base64 信封与 256KB 分片）、+ 健康诊断契约 `check_health_diagnostics.js`（61 条，含 H30 片段不冒充完整成功）+ 视图模型 `check_health_diagnostics_view.js`（25 条）+ 日志目录 `check_log_directory.js`（15 条）+ 健康状态/文案/文档一致性 8 条（`check_health_anomaly_v2` 8、`check_health_event_pipeline` 11、`check_health_persistence_v2` 9、`check_health_state_v2` 7、`check_health_status_refactor` 19、`check_health_ui_mapping` 16、`check_download_persistence` 3、`check_download_restore_runtime` 3、`check_player_core_runtime` 15、`check_player_service_runtime` 10、`check_player_hook_runtime` 7、`check_file_name_template_runtime` 11、`check_download_error_i18n` 7、`check_player_utils_runtime` 9、`check_docs_consistency` 20 文档、`check_license_system` 12 条（L1~L12 离线授权：真跑签发/吊销链路 + 两处门禁点 + 默认/默认/`--qr` 二维码签发 + 扫码激活桥/权限/依赖/UI 静态防回归 + L11 升级授权默认拒绝/默认列表/单版本覆盖 CLI 全流程 + L12 App 更新链路检查/下载双门禁与启动等待吊销静态防回归）、`check_permissions_flow` 16 条（权限流程：Manifest 移除未使用媒体权限、首启协议/授权后仅 Android 10- 说明一次、所有文件访问/安装未知应用直达设置页并返回自动继续、下载/选目录/扫描权限统一、相机拒绝设置按钮、电池提示旧隐藏迁移、三语 1056 键））。
> **跨仓往返门禁（仅双仓本地可用，故意不接 CI）**：`check_cross_repo_health_roundtrip.js`（4 条，X1/X1b/X2/X3）用**真实** App 持久化模块 + **真实**源仓 `lx-source.js` 跑「旧版本账本 → 升版音源 → 恢复 → 导出计数仍在」的端到端往返。CI 只检出 App 仓，跑起来只会 SKIP，接进去等于假绿，所以只在本地双仓联调时跑；只检出 App 仓时脚本显式打印 `⏭ SKIP` 并以 0 退出，不伪造通过。

### 任务类型分流

- **依据不足** → 标记「调研/实测」，先取证（读代码/读上游/实测），结论留档后再实现；
- **依据充足** → 「实现」，走验证链。

### 禁止项

- 凭"看着没问题 / 别人说能用"合入核心改动；
- 把"上次的经验"当"这次的依据"（上游/接口/依赖会失效）；
- 验证失败后带病合入、或静默降级交付标准。

### 证据链留档（提交说明 + 文档）

- **依据**：实测日期 / 对象 / 结果，或上游提交/文档链接；
- **验证**：跑过 L0-L4 哪些层、结果；
- **结论**：可用 / 不可用 / 降级 + 原因。

## 文档同步 Hook（提交时自动提示，新账号必装）

> 保证"任意账号任意提交，第一时间知道该更新哪些文档，并同提交更新"。机制：入库 git hook（`scripts/hooks/`）+ 映射脚本（`scripts/doc-sync-map.js`，改动文件 → 必同步文档清单）。

1. **新账号 clone 后安装一次**：`sh scripts/install-hooks.sh`（等价 `git config core.hooksPath scripts/hooks`）；
2. **prepare-commit-msg**：每次 `git commit` 自动打印「📋 必同步文档清单」+ 文档巡检红/黄项摘要——照单在同提交内更新文档（含跨仓库 action 提示，如音源能力变更 → 音源仓库侧同步）；
3. **commit-msg 强制校验**：改动含代码（`src/`）但提交不含任何文档更新 → 拒绝提交（确认无需文档时 `git commit --no-verify` 绕过）；
4. **pre-push 闸门**：推送前自动跑 `node scripts/docs-audit.js --dry-run`，存在 🔴（机器修不了的不一致）→ 拒绝推送（`git push --no-verify` 可绕）；
5. 清单中的「action」提示同样要处理：三语言同步、SYNC_POINTS 核对、MERGE_GUIDE 冲突点回填等；
6. 规则表维护：新增映射在 `scripts/doc-sync-map.js` 的 `RULES` 加一行即可（活文档原则）。

## 文档同步规范（强制，无需提醒）


> 原则：**文档是交付物的一部分**。代码 / 版本 / CI 每次变更，必须同步更新相关文档并随变更一起提交（或紧随其后的 docs 提交），**不得等用户提醒**。用户已明确要求"文档要及时自动更新"。

### 1. 触发场景与必同步文档

| 改动类型 | 必同步文档 |
|---|---|
| 底座版本 / 版本号变更 | `docs/RELEASE_SOP.md`（版本规则）、`docs/UPSTREAM_LIFECYCLE.md`（基线+合并记录）、`CUSTOM_CHANGELOG.md`（顶部补记）、`MERGE_GUIDE.md`（分叉点/提交数）、README / AGENTS / FAQ 版本引用 |
| track-player / 依赖升级 | `docs/UPSTREAM_LIFECYCLE.md` 依赖清单、`docs/KNOWN_ISSUES.md` K5、`CUSTOM_CHANGELOG.md` |
| 默认设置 / 设置迁移 | `MERGE_GUIDE.md` 迁移历史、`docs/KNOWN_ISSUES.md`、README「默认设置差异」表 |
| CI / 发布流程改动 | `docs/RELEASE_SOP.md`、AGENTS.md（常用命令 / 发布） |
| 功能新增 / 缺陷修复 | `CUSTOM_CHANGELOG.md` 顶部 + 对应功能文档（DOWNLOAD_DESIGN / MUSIC_SOURCE_GUIDE 等）+ `docs/KNOWN_ISSUES.md` 状态 |
| 内置音源升级（音源仓 `@version` 升版） | `docs/MUSIC_SOURCE_GUIDE.md` §四「聚合源内部结构」（版本号 + 新增特性行）；音源不在本仓迭代、构建时才由 CI 拉取，**最容易漏**——曾滞留 v8.10.1→v8.10.3 才被发现 |
| 上游合并 | 按 `MERGE_GUIDE.md` 合并后必查清单 + 上表版本行 |
| AGENTS.md / 协作规则变更 | `AGENTS.md` 自身（协作规则/命令段/流程改动）+ 紧随提交的 docs 说明 |

### 2. 推送前必跑

```bash
node scripts/check_docs_consistency.js
# L4 文档一致性巡检（低风险自动修复：TS 文件数/底座 bN/track-player commit；--dry-run 只报告）
node scripts/docs-audit.js   # 文档一致性检查：过时引用清零才可推送
```

脚本以 `package.json` 底座版本、track-player 锁定 commit、`publish/build-state.json` 为基准，扫描文档中残留的旧版本号 / 旧依赖引用。新增"易过时引用"时，在脚本 `RULES` 中登记一条即可。

### 3. 执行规则

1. **同提交或紧随提交**：文档改动与代码改动放同一笔提交，或紧随其后独立 docs 提交，不留到"以后"；
2. **文档即代码**：改默认值 / 版本号 / 依赖锁定 / CI 流程时，与代码同步改文档，避免代码先入库文档被遗忘；
3. **历史归档除外**：`CUSTOM_CHANGELOG.md` / `CHANGELOG.md` 的历史版本号记录不改写，只在其顶部补新条目；
4. **检查清单**：推送前跑一次一致性脚本 + 目视核对相关文档，全部清零才算完成。

## 发布

- push master 即触发云编译发版（`vX.Y.Z-bN`）；`publish/**`、`npm-version-info/**` 不触发。
- 构建前先跑源仓 HEAD CI 闸门：源仓最近一次 push CI 非 success、未完成、无 run，或绿提交不是当前 HEAD 祖先时，直接阻断取源。
- 本地打包：`npm run pack:android` / `pack:android:debug` / `clear` 都按 `process.platform` 选 `gradlew`(Unix) 或 `gradlew.bat`(Windows)，不再是单平台写死；版本号取自 `publish/build-state.json`（可用 `APP_VERSION_CODE` 覆盖）。
- CI 依赖缓存：`.github/actions/setup` 缓存 `node_modules`（key=package-lock.json+.nvmrc，命中跳过 npm ci）；`setup-java` 缓存 Gradle wrapper/依赖；`android/gradle.properties` 开启 `org.gradle.caching/parallel/workers.max=4`，构建命令 `./gradlew assembleRelease --build-cache --parallel --no-daemon`。改依赖锁定文件后缓存自动失效，无需手动清理。
- 完整流程、发布后验证清单与回滚方法见 `docs/RELEASE_SOP.md`。
- 音源版本独立发布，由 CI 构建时拉取（见 `docs/MUSIC_SOURCE_GUIDE.md`）。
