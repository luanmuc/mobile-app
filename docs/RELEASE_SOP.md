# 发布 SOP（Release SOP）

本仓库采用 **push 即发版** 的云编译模式：任何对 `master` 的推送（`publish/**`、`npm-version-info/**`、`README.md`、`docs/**` 除外——CI paths-ignore）都会触发 GitHub Actions 自动编译并发布新版本。

## 一、版本号规则（必读）

| 项 | 值 | 说明 |
|---|---|---|
| `package.json` 的 `version` | **与底座同步（当前 `1.9.4`）** | 底座（官方原版）升版时随 merge 同步 bump；日常构建由 CI 注入构建号，**禁止手改** |
| 发布版本名 | `1.9.4-bN` | `N` = **底座版本内构建序号**，由 `publish/build-state.json` 状态文件驱动；底座升版后从 `b1` 重新计数（如 `1.9.1-b79` → `1.9.2-b1`） |
| `versionCode` | `build-state.json` 持续递增 | 每次构建 +1（持续递增，当前值见 publish/build-state.json），`android/app/build.gradle` 优先读环境变量、否则读 `publish/build-state.json`（`package.json` 已不保留 versionCode）；保证老用户可覆盖安装 |
| Release tag | `vX.Y.Z-bN` | 每次构建唯一，prerelease 标记 |
| 内置音源 | 每次构建自动拉取 | 来自 `luanmuc/backend-api` 最新版（`?ref=master`），与代码解耦；**仓库不内置音源副本**，由构建生成 `assets/builtin_source.js` |

> 版本号体系（v1.9.2 起）：`bN` 只在底座版本内递增，底座升版即重置回 `b1`；`versionCode` 永远持续递增，不与 `bN` 绑定。状态文件 `publish/build-state.json` 记录 `baseVersion` / `build` / `versionCode`，CI 每次构建读取并回写（见下）。禁止手改 version 与状态文件——要发版只需 push 代码。

## 二、发布流程（CI 自动执行）

```
push master（paths-ignore: publish/**、npm-version-info/**、README.md、docs/**）
  └─ Job lint（与 checks 并行）：全仓 ESLint 0 error / 0 warning，失败即停
  └─ Job checks（与 lint 并行）：
      ├─ TypeScript 类型检查（`tsc --noEmit` 0 error）
      ├─ 音源标签/配置/语法/action/升级/持久化契约门禁（标签 9 + 配置 29 + 升级 44 + 音源契约 14 + 持久化 17 + 播放预算 21 + 播放所有权运行时 21 + 播放进度 4 + 发布状态 5 + 桥媒体 6 + 音频 DSP 音高 30/淡入 40/均衡器 51 + TS 语法 541）
      ├─ 健康诊断契约门禁（60 条 + 视图 25 条 + 日志目录 15 条）
      ├─ 健康状态/文案/文档一致性门禁（anomaly 8 + event 10 + persistence 9 + state 7 + status 10 + ui 12 + download 3 + download-restore 3 + docs 17）
      └─ 热点行为断言（播放器/同步/文件名/错误标点）
  └─ Job Android（与 lint/checks **并行**，不再等待；发布门槛由 Release 把关）
      ├─ Setup Env：node_modules 命中 actions/cache（key=package-lock.json+.nvmrc）时跳过 npm ci；setup-java 缓存 Gradle wrapper/依赖
      ├─ 源仓 HEAD CI 闸门（`node scripts/check_source_ci_gate.js`）：源仓最近一次 push CI 必须为 success，且绿提交是当前 HEAD 的祖先；红/未完成/无 run/分叉均阻断，不再允许从红提交取源构建
      │    └─ 手动 `workflow_dispatch` 可选 `source_ref`：仅供红分支验证，留空默认 master；正常发布不要填
      ├─ 拉最新内置音源（GitHub Contents API ?ref=master → 生成 assets/builtin_source.js，>50KB + @name 校验；仓库不内置副本）
      ├─ Compute build number：读 publish/build-state.json → baseVersion 与 package.json version 不同则重置 build=0 → build+1、versionCode+1 → 回写状态文件，输出 outputs.build / outputs.versionCode
      ├─ 注入 APP_VERSION_NAME=1.9.2-b<build>、versionCode=<versionCode>、buildNumber.ts
      └─ ./gradlew assembleRelease --build-cache --parallel --no-daemon → 5 个 ABI APK → upload-artifact
  └─ Job Release（needs: [lint, checks, Android] —— 三绿才发布）
      ├─ 生成发布说明（scripts/gen_change_log.py：git log 自动生成本次变更 + APK MD5）
      ├─ softprops/action-gh-release：创建 tag v1.9.2-b<build>（target_commitish 固定到本次构建提交），上传 APK
      ├─ 更新 publish/version.json（版本+描述+最近历史）
      ├─ 更新并发布 npm 版本信息包（luanmuc-lx-music-version-info）
      └─ 提交 version.json + build-state.json + npm-version-info/package.json + README.md（底座 bN 同步）回 master（不再触发构建）；push 前先 fetch/rebase，push 失败必须让 job 红，不再用 `|| echo` 吞错
```

## 三、发布前测试清单（改动核心代码时必做）

> 健康契约与音源标签/配置/语法契约、全仓 `tsc --noEmit`、全仓 `eslint` 由 `.github/workflows/release.yml` 的 `lint` / `checks` 前置 job 自动阻塞（与 `Android` 构建并行编排，`Android` 与两 job 并行，`Release` 要求三者全绿）；压力/深度/视图/日志目录共 **14 + 51 + 22 + 15 = 102 条**不在发版阻塞链，挂 `.github/workflows/health-stress.yml`（每周一 UTC 周日 18:45 / 手动 dispatch）。

> 与 AGENTS.md「实证开发流程」配套：先过 L0-L4 验证链，push 前逐项自查。

0. **压力测试计划**：先读 `docs/STRESS_PLAN.md`；四组命令全部 rc=0 后，才进入发布预检。
0. **一条命令跑完（推荐）**：`npm run preflight`（App 侧，等价 release.yml 的 `lint:`+`checks:` 段，共 58 条）；双仓联调改 `npm run preflight:all`（追加源仓 `build-source` / `self-check` / `docs-audit` / `verify:bundle` / `npm test`）。**不要**只挑「相关的几条」跑——2026-11-16 那次 50 分钟推送，两个 CI 红点（脚本数 39≠40、横幅字面量）都跑在这条命令里，本地 4.6 分钟就能拦住。下面 1~N 条是逐项细则，preflight 已覆盖的部分不必重跑。
1. **类型/语法/lint**：`node node_modules/typescript/bin/tsc --noEmit` 0 error；`node scripts/check_ts_syntax.js` 0 错误（558 个 TS/TSX）；`node node_modules/eslint/bin/eslint.js . --ext .js,.jsx,.ts,.tsx` 0 error / 0 warning
2. **源仓 CI 闸门**：`node scripts/check_source_ci_gate.js` 必须 exit 0；源仓最近一次 push CI 非 success、尚未完成、无 run，或绿提交不是当前 HEAD 祖先时，构建会硬阻断。本地匿名 API 被 403 限流时，可用 `node scripts/check_source_ci_gate_offline.js` 做发布预检旁路证据（不得替代 runner 内的正式闸门）。
3. **设置迁移**：若改默认值，确认已走迁移机制（见 MERGE_GUIDE），本地清 App 数据模拟老用户验证迁移生效
4. **播放**：URL 刷新不卡死、切换音源、下载列表播放、通知栏歌词/按钮
5. **下载**：并发任务、暂停/恢复、失败自动重试、仅 WiFi 开关、音质降级链、标签写入、下载目录权限
6. **音源**：搜索、播放 URL 可播、音质降级、歌词/封面、健康探测
7. **权限**：Android 5~10 首启（协议同意且授权激活后）存储说明一次、可暂不再问；Android 11+ 公共存储/「所有文件访问」直达设置页并返回自动继续；扫码相机/安装未知应用/通知/悬浮窗缺权限有说明与直达入口；应用私有目录免权限；`check_permissions_flow` 16/0
8. **更新**：多源版本检查、`bN` 版本号比较、启动自动更新
9. **回归**：原版核心功能抽查（播放列表/收藏/设置页/榜单）

## 四、发布后验证清单（每次推送后必查）

在 [Actions](https://github.com/luanmuc/mobile-app/actions) 页面确认：

1. ✅ `Android` Job 编译成功（5 个 APK）
2. ✅ `Release` Job 全部步骤绿
3. ✅ 新 Release 已生成：tag `vX.Y.Z-bN`，发布说明 = 本次真实变更，包含 5 个 APK + MD5
4. ✅ `publish/version.json` 已更新并提交回 master（最新提交为 "chore: 更新版本信息 v1.9.2-bN"），`README.md` 的「当前底座 vX.Y，已发布至 bN」已同提交更新（`R-01-S3` 保证 Release job 里的同步正则与 README 实际文案不漂移），且 `publish/build-state.json` 已被回写（baseVersion/build/versionCode 递增）
5. ✅ npm 包 `luanmuc-lx-music-version-info` 版本已发布（若 NPM_TOKEN 失效会有 `::error::` 提示，需更换 secret）
6. ✅ 全部通过后才通知用户

## 五、回滚方法

**场景 A：编译失败（Android Job 红）**

- 若原因在最近的代码改动：`git revert <提交>` 后推送，触发下一次构建
- 若原因在 CI 配置：修复 `.github/workflows/release.yml` 或 `scripts/` 后推送
- 若原因在音源拉取：检查 `luanmuc/backend-api` 仓库最新脚本是否损坏（>50KB + @name 校验失败），修复后重跑

**场景 B：Release 已发但 version.json 未回写（Release Job 部分失败）**

- 手动触发 `workflow_dispatch` 重跑 `Release` Job（无需重新编译，artifacts 可复用）
- 或手动编辑 `publish/version.json` 提交（格式参考历史记录，注意版本号与已发 tag 一致）

**场景 C：发布了错误版本（用户已安装）**

1. `git revert` 出问题的提交，推送触发新构建（底座内 bN+1）
2. 在新版本发布说明中注明"回滚了 X 行为"
3. 无需删除旧 Release（保留审计记录）

## 六、npm 版本信息包机制

- 包名：`luanmuc-lx-music-version-info`（npm registry）
- 用途：App 在线更新检查的版本数据源之一（与 `publish/version.json`、jsdelivr 多源并行，取最高版本）
- 维护：CI 每次构建自动发布（`scripts/publish_npm_info.py`）；仓库内 `npm-version-info/package.json` 由 CI 更新并提交回
- 若发布失败：App 会从其它源获取版本信息，不影响更新；但需尽快更换 GitHub secret `NPM_TOKEN`

## 七、开发侧注意

- 改 **README.md / docs/ 下文档不触发构建**（release.yml paths-ignore）；改 **.github/、.github/workflows** 等会触发构建发版（注：`CUSTOM_CHANGELOG.md` 在 `docs/` 下，属 paths-ignore，改它**不会**触发构建）——这是预期行为，正好让发布说明反映文档变更
- 只更新版本信息（`publish/**`、`npm-version-info/**`，含 `publish/build-state.json`）不会触发构建，不会产生新版本号
- 合并上游（含底座升版）后推送同样走本流程：`package.json` version 随底座 bump，CI 检测到 baseVersion 变化后自动从 `b1` 重新计数
