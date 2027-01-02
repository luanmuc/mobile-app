# 下载管理器技术设计（DOWNLOAD DESIGN）

定制版最大定制块。本文档说明实现原理、边界与扩展点，改下载相关代码前必读。

## 一、职责范围

| 代码 | 职责 |
|---|---|
| `src/core/downloadManager.ts`（1045 行） | 下载调度核心：任务状态机、并发、代次取消、断点续传、重试、音质降级、通知 |
| `src/core/download/` | 下载子模块：`downloadFs.ts`（目录/权限/空间/命名/标签/Range 分段合并）、`downloadStorage.ts`（持久化/失败归类/提示）、`downloadUiActions.ts`（清空/排序/播放/打开/分享）、`downloadErrors.ts`（失败原因分类） |
| `src/store/download/{state,action,hook}.ts` | Redux 风格状态管理（任务列表、进度、UI 联动） |
| `src/screens/Home/Views/Download/index.tsx` | 下载页 UI（单 `SectionList`：进行中/已完成分组 + 设置头） |
| `src/screens/Home/Views/Download/Settings.tsx` | 下载设置折叠卡（含目录写探针、启动自动继续开关） |
| `src/components/OnlineList/QualitySelect.tsx` | 音质选择弹窗（只显示歌曲实际支持音质，空列表禁用确认） |
| `src/core/music/download.ts` | 下载列表取链/本地回放桥（回放补发音质/子源/试听回调） |
| `src/utils/fs.ts` → `downloadDirectoryPath` | 下载目录解析（权限矩阵） |
| 原生 `UtilsModule.writeAudioTag` / `getFreeSpace` | 写音频标签（title/artist/album/封面）/ 目标目录所在卷剩余空间（StatFs） |
| 原生 `UtilsModule.shareFile` / `openFileInFileManager` + `file_paths.xml` | FileProvider 分享/打开，任意目录路径自动复制到 `cache/shared_files` 兜底 |

## 二、任务状态机

```
waiting ──→ run ──→ completed
   ↑         │
   │         ├─→ pause ──→ (保留 .part，Range 续传) ──→ run
   │         └─→ error（noWrite/noSpace/noSource/license/unknown）
   │         └─→ (仅 network，退避 1s/3s/9s，≤3 次) ──→ waiting → run
   └─────────── (重启恢复：run 状态回 waiting；关闭自动继续时恢复为 pause)
```

- 状态字段：`status` + `statusKey` + `statusParams`（推荐）+ `statusText`（旧数据兜底）
- **硬规则（b75 起）**：任何改 `status` 的地方必须同时写 `statusKey`。UI 优先读 `statusKey`，只改 `status` 会让界面继续显示上一轮的文案（典型：重启后一直显示「获取歌曲信息…」）
- **i18n（加固轮起）**：界面优先读 `statusKey` + `statusParams`（可选字段），由 UI 按当前语言渲染，避免把中文写进存储后切语言仍显示简体；`statusText` 只在没有 `statusKey` 时使用
- **失败原因**：`errorCode`（`network/cellular/noSource/noWrite/noSpace/license/unknown`）+ `error`（只存原始报错，如 HTTP 码），原因文案在 UI 侧翻译；只有 `unknown` 才把原始报错附在括号里
- 失败分类：`network / cellular / noSource / noWrite / noSpace / license / unknown`，失败立即 toast 提示原因；`SAVE_FAILED`、权限类 `EACCES/EPERM/EROFS` 归 `noWrite`；`ENOSPC` 归 `noSpace`；未授权 `LICENSE` 归 `license`（三语 `dl_fail_license`）；`HTTP 4xx` 归 `noSource`，`HTTP 5xx`/网络字面量/超时归 `network`
- **自动重试（本轮审计修复）**：只对 `network` 类错误自动重试，退避间隔 1s/3s/9s（≤3 次）；`noSpace/noWrite/noSource/license/unknown` 直接失败不无意义重试；暂停/删除/手动重试/继续会清掉退避定时器；手动重试/继续同时清 `retryCount`/`error`/`errorCode`
- **启动恢复（本轮审计修复）**：`download.autoStartOnLaunch`（默认 `true`）控制重启后是否自动继续；关闭时 `run` / `waiting` 未完成任务恢复为 `pause`，需用户点继续/全部继续

## 三、并发控制与取消语义

- `activeAttempts: Map<taskId, RunAttempt>`，并发数 = `activeAttempts.size`；`download.maxTask`（默认 2）限制并发
- 任务完成/失败/暂停后 `startNext()` 取队列中最早 `waiting` 且未在重试退避中的任务执行；`maxTask` 配置变更由 `configUpdated` 监听即刻触发调度
- **代次隔离（本轮审计修复，替代旧 `activeDownloadCount/cancelledJobIds`）**：
  - 每次下载尝试分配自增 `attemptId`；`RunAttempt` 持有本次 `jobIds`；`isAttemptActive(taskId, attemptId)` 同时校验 `activeAttempts` 指向与任务仍为 `run`
  - 暂停/删除/全部暂停先 `activeAttempts.delete(taskId)` 使旧代次失效，再 `RNFS.stopDownload`；旧 job 晚到的 progress/then/catch 只清理自己的临时文件并 resolve，不能改任务状态、不能触碰新 attempt 的文件
  - `runTask` 在 WiFi 检测、取链接、目录/空间检查、文件存在/替换确认等每个 `await` 后检查 `isAttemptActive`；暂停或删除发生在窗口期时直接退出
  - 每次 attempt 的临时文件独占 `${filePath}.${attemptId}.part`，避免旧清理删掉新下载；落盘移动后若代次已失效且没有新 attempt 接管才撤掉正式文件
- **授权门禁（本轮审计修复）**：`startNext` 先 `await isUnlocked()`，未授权不启动任何 job、不占并发；`startDownload` / `startBatchDownload` 未授权直接 toast `dl_fail_license` 不入队；已排队/恢复的 `waiting` 任务在激活成功后由 `core/license reloadSources` 调用 `resumeDownloadsAfterLicense()` 唤醒；下载取链遇到 `code=LICENSE` 立即失败为 `license`，不做音质降档重试
- **健康上下文（本轮审计修复）**：下载取链调用 `getMusicUrl({ recordPlay:false, context:'download', ... })`，不写 `play_result`/pending，只落 `chain_result` 并进入 `buildDigest.chain.by_context.download` 分桶，不污染用户/预加载取链口径
- **新任务与未完成任务排序**：`moveTask` 只在未完成任务段内交换，不跨越已完成任务；`pauseAllDownload` 只处理 `run/waiting`，不把 `error` 任务改成 `pause`

## 四、原子下载与文件处理

1. 先下载到稳定的 `<目标>.part` 前缀文件（`progressDivider: 10KB` 回调，5% 节流更新 UI）
   - 断点续传：暂停/网络失败/进程被杀后保留 `.part`；继续时请求头带 `Range: bytes=<part长度>-` 下载到独立 `<part>.<attemptId>.seg`，成功后用 RNFS 分块 base64 追加（512KB/块）并入 `.part`，再原子移动到正式路径；服务端忽略 Range 回 200 时丢弃旧前缀用整文件替换；`Content-Range` 起点与 offset 不符按失败处理；删除/手动重试/终态失败会清理 `.part`
   - `metadata.partPath` 持久化当前 `.part` 路径；启动恢复保留 `.part` 并按实际大小恢复 downloaded/progress，不再清空进度
   - 界面：6px 进度条 + 右侧百分比同行；速度与「已下载/总量」在下一行
   - **响应无 `Content-Length` 时 `total` 为 0**：不渲染空进度条（避免「永远 0%」的错觉），只显示「速度 · 已下载 x」
   - **批量汇总**：`activeCount ≥ 2` 时列表顶部显示「已完成 x/y · 下载中 n · 失败 m」
2. 完成后再 `moveFile` 原子移动到正式路径——中断只留残件，正式目录永远完整
3. 文件名冲突（本轮审计修复）：模板生成的基础文件名已存在时，不直接把它当成当前歌曲的文件；先追加基于 `source:id` 的稳定短 hash 后缀（如 `歌名 - 歌手 [a1b2c3].mp3`）再检查/询问替换或跳过，避免不同歌曲撞名导致 skip 错绑或删除时误删
4. 扩展名（本轮审计修复）：优先取 URL 路径扩展名（`flac/mp3/m4a/aac/wav/ogg/opus/ape`）；URL 无扩展名时按实际交付音质兜底（`flac/flac24bit→flac`，`wav→wav`，`ape→ape`，其余 `mp3`），不再固定 `.mp3`
5. 空间检查（本轮审计修复）：优先原生 `StatFs` 按目标目录所在卷取可用空间（SD 卡/自定义目录），失败回退 `RNFS.getFSInfo`；要求 `可用空间 ≥ 100MB 安全余量 + task.total`，防止已知大小的任务吃满剩余空间；读不到空间信息不阻断下载

## 五、音质降级链与标签

- 顺序：`flac24bit → flac → wav → ape → 320k → 192k → 128k`（`core/music/utils.ts` 的 `FULL_QUALITYS_LIST`）
- `getDownloadQuality`：按源实际支持能力降级；`getOnlineMusicUrl` 逐级尝试取播放链接
- **自定义源**的音质能力来自 `global.lx.qualityList`（源在 `inited.qualitys` 声明），不拿内置搜索结果的 `meta._qualitys` 裁剪；否则「设置 flac、源声明支持 flac、搜索结果只标 128k」会把请求档错误降成 128k。内置源仍保留 `qualityList + _qualitys` 双裁剪
- 弹窗选择（QualitySelect）通过 `getAvailableQualitys()` 取可用档，自定义源支持 flac 时可见可选，默认选最高；**没有可用档时显示 `dl_quality_empty` 并禁用「开始」**（本轮审计修复）
- 下载任务默认档跟随 `player.playQuality`；候选档按 `getAvailableQualitys()` 过滤，`onQuality` 回填源实际交付档，文件名/下载列表标签/metadata 均跟随实际档，不再固定使用 `flac24bit` 请求
- **交付源记录与本地回放联动（本轮审计修复）**：取链时捕获 `onSource`/`onQuality`/`onFragment` 写入 `metadata.source`（id/name/platform/fragment/lowBitrate/qualityConfidence）；下载完成本地回放时 `core/music/download.ts` 返回 `file://` 前补发 `onQuality`/`onFragment`/`onSource`（旧记录缺 `source` 时按 `metadata.musicInfo.source` 兜底），播放页/通知栏继续显示「平台 · 子源」与实际音质/试听标签；下载列表页 `core/music/index.ts` 透传 `onQuality/onFragment/onSource`；`metadata.fragment` 仍用于文件名 `[试听]` 与播放页标签

## 六、权限矩阵（getDownloadDir / 目录选择）

| Android 版本 | 行为 |
|---|---|
| <30（Android 5~10） | 走运行时 `WRITE/READ_EXTERNAL_STORAGE`；协议同意且授权激活后首启只说明一次存储权限，点「暂不」持久化跳过键；功能触发下载/扫描/保存公共目录时仍会按需申请，永久拒绝返回 `null` 并提示去系统设置 |
| 30+（Android 11+，含 13+） | 直接写公共盘必须拥有「所有文件访问」（`MANAGE_EXTERNAL_STORAGE`）；`isExternalStorageManager()` 未授权时弹说明，点「去开启」由原生 `openAllFilesPermissionSettings()` **直达本应用「所有文件访问」设置页**（`ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`，失败回退应用详情），`AppState` 回到前台延迟重查，已授权自动继续下载/导出/选择目录；取消则抛 `PERMISSION`。Manifest 不再声明未使用的 `READ_MEDIA_AUDIO/IMAGES/VIDEO` |
| 任意版本 | 应用私有目录无需存储权限；自定义 PUBLIC `/storage/...` 目录与默认公共下载目录共用 `ensurePublicStoragePermission()`；自定义目录/SAF 目录在保存前做 `.lxwrite` 写探针，不可写不保存并提示原因 |

权限语义（`tools.ts`）：`checkStoragePermissions()` 在 Android 11+ 查 `isExternalStorageManager()`、低版本查运行时写权限；`requestStoragePermission()` 返回 `true`=已授权 / `false`=用户拒绝或取消 / `null`=低版本永久拒绝（`NEVER_ASK_AGAIN`，toast 后由调用方弹 `showPermissionSettingsDialog` 直达应用详情）。`requestAllFilesAccessPermission()` 返回 `true/false`，内部完成说明→直达设置→返回重查；`requestStartupPermissions()` 仅 Android <30 生效且用 `@startup_permission_tip` 持久化避免反复弹；`requestUnknownAppSourcesPermission()` 在安装 APK 前说明并直达「安装未知应用」设置页，授权返回自动继续 `installApk`。

- **自定义目录（b75 + 本轮加固）**：`getDownloadDir`、`Download/Settings.tsx applyDir`、`ChoosePath`、本地扫描 `listAction.handleScanDownloadDir` 统一走上述权限口径；`/storage/...` 先取得权限再 `RNFS.mkdir` 与 `.lxwrite` 写探针，其他不可写提示 `dl_err_dir_not_writable`/`dl_toast_dir_invalid`，不把错误拖到真正下载时暴露；Android 11+ 在 `ChoosePath` 中直接弹所有文件访问引导，授权返回自动弹出目录列表
- **永久拒绝不卡死**：`ChoosePath` 低版本永久拒绝时保留说明弹窗并切换为「去设置」；`Download/Settings`、`downloadFs`、`listAction` 在 `requestStoragePermission() === null` 时调用 `showPermissionSettingsDialog()` 直达应用详情，不再只有 toast
- **SAF 目录**：`treeUriToPath()` 只认 `com.android.externalstorage.documents`（手机存储）；网盘/云端 provider 直接拒绝；转换出的物理路径同样受全文件权限与写探针约束
- **失败分类**：抛错统一用 `makeError(msg, code)`（`PERMISSION/NO_SPACE/NO_SOURCE/NO_URL/LICENSE`）或保留底层技术错误码（`EACCES/ENOSPC` 等）；分类只认 code/技术字面量，不再依赖中文子串（切语言不失效）

## 七、完成处理与分享/打开

- 写音频标签（title/artist/album/封面，失败不影响下载成功）
- 通知：toast + 安全震动（try/catch 防 Android 12+ SecurityException）
- 文件操作：点击播放（进下载列表）、分享（FileProvider）、打开文件位置、删除
- **FileProvider（本轮审计修复）**：`file_paths.xml` 增加 `<files-path name="files" path="/" />` 覆盖应用私有文件；`shareFile` / `openFileInFileManager` / `installApk` 先按原路径 `FileProvider.getUriForFile`，若自定义目录/外置路径不在声明根内抛 `IllegalArgumentException`，自动把文件复制到 `cache/shared_files/`（`cache-path` 已覆盖）再取内容 URI，分享/打开不再因目标目录变化失败
- **删除任务（`removeDownload`）**：先失效 attempt 并停止 job，再删当前 `metadata.partPath`、旧版 `<filePath>.part` 残件；已完成任务同时删除正式文件
- 「清空已完成」（`clearCompleted`）只清列表不删文件，入口语义不变

## 八、持久化与重启恢复

- 存储：AsyncStorage `@download_list`（任务列表 + 状态 + `metadata.partPath`/`metadata.source` 可选字段）
- 重启恢复：读取列表后保留稳定 `.part` 前缀，旧版带 attemptId 的临时文件删除；按 `.part` 实际字节恢复 `downloaded` 与 `progress`（total>0 时）；`run` 状态任务重置为 `waiting`（清 error/errorCode/speed）；若 `download.autoStartOnLaunch=false`，`run`/`waiting` 未完成任务都恢复为 `pause` 不自动开跑；默认 `true` 时恢复 `waiting` 并 `startNext()`
- 取消/重试清理：暂停/全部暂停保留 `.part`；删除/手动重试/终态失败清理 `.part` 并清重试定时器；暂停时若旧 job 仍在退出或有 `.seg` 待并入，通过 `pendingFinalizes` 串行收尾，同任务新 attempt 必须等收尾完成后再启动
- 断点续传：**已实现（2026-12-26，K1）**：稳定 `.part` + Range 206 分段并入；200 忽略 Range 自动整文件覆盖；无 Range/416 走失败清理；旧版残件不可复用时从 0 重下

## 九、扩展点（待实现）

| 扩展 | 方案 | 涉及 |
|---|---|---|
| 下载优先级 | 任务加 `priority` 字段，`startNext` 按优先级+时间排序 | state + startNext |
| 批量音质选择 | QualitySelect 支持"应用到所有选中" | QualitySelect + action |
| 按歌单批量下载 | 歌单详情页"全部下载" | 歌单页 + action |
| 下载历史/日志 | 复用 `logger.ts` 记录每个任务的关键节点 | downloadManager + logger |

## 十、设置入口（b71 + 本轮补充）

全部下载相关设置都在**下载页顶部「下载设置」折叠卡**里，不再占用设置页分组。折叠卡默认自动收起成一行摘要（`默认目录 · 仅WiFi关 · 并发N`），空列表/有任务一致；只有点击标题或「展开」才展开设置项（R178 起取消空列表默认展开）：

| 设置项 | 控件 | 落地位置 |
|---|---|---|
| `download.onlyWifi` | 开关 | `Download/Settings.tsx` |
| `download.autoStartOnLaunch` | 开关（默认开） | 同上 → `initDownloadList()` 决定恢复任务是否自动继续 |
| `download.maxTask` | 步进 1–5 | 同上 → `configUpdated` 监听立即调度 |
| `download.autoRetry` | 开关（仅网络类退避重试） | 同上 |
| `download.dir` | 默认 / 应用私有 / SAF 目录选择 / 手输路径 | 同上 → 保存前写探针 + `getDownloadDir()` |
| `download.fileName` | 3 预设 + 自定义模板 | 同上 → `buildFileName()`（`{title}` / `{artist}` 占位符；旧「歌名/歌手」自动迁移） |
| `download.notifyComplete` | 开关（原在基础设置，已迁移） | 同上 |

## 十一、国际化（b72 + 本轮补充）

下载页、下载设置、下载管理器层（弹窗/toast/异常文案）不再有硬编码中文，全部走 `useI18n()`，键前缀 `dl_`（三语对齐到 1048 键，`dl_*` 共 107 键；R107 新增权限设置页/启动权限/安装未知应用 7 个键并更新 `dl_alert_all_files_msg` 直达与自动继续说明）。

两类文字刻意保持中文原样，不做翻译：

| 文字 | 位置 | 原因 |
|---|---|---|
| `{title} - {artist}` / `{title}` / `{artist} - {title}` 三个预设 | `NAME_PRESETS` | 结构化占位符，界面文案三语化；旧的「歌名 - 歌手」在打开设置或构建文件名时迁移为 token |
| 占位符校验用的 `{title}` / `{artist}` | `applyName()` | 校验的是 token；旧「歌名/歌手」先归一化再校验，界面文案不再参与匹配 |

## 十二、破坏性操作约定（b75）

| 操作 | 行为 | 说明 |
|---|---|---|
| 「清空已完成」`clearCompleted` | **只从列表移除，不删文件** | 入口文案就是「清空已完成」，删文件属于用户预期外的数据丢失；b75 前会连文件一起删 |
| 「删除任务」`removeDownload` | 删除任务 + 删除已下载文件 + 清理 `.part` 残件 | 这是唯一会删文件入口，UI 用删除语义 |

## 十三、改代码注意事项

- 保持「正式目录永远完整」的原子性原则，不要在正式路径直接写流；所有临时文件必须带 attemptId 隔离
- 新状态/新字段必须同步 `state.ts` 默认值 + `@download_list` 兼容读取（`mergeSetting` 思路）
- 修改权限逻辑时同步更新 [FAQ.md](FAQ.md) 权限章节
- 改下载取链/本地回放回调时同步检查 `src/core/music/{online,download,index}.ts` 与播放页/通知栏标签消费方

> 片段兜底：下载文件名追加 `[试听]`，下载 metadata 记录 `fragment` 与 `source`，播放页/通知栏子源标签追加「试听」。
