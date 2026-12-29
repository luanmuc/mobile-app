# 主题图片：原图与修改图对照

> 目的：明确区分未修改的原图与 AI/合成后的分界面背景图，便于后续账号接续修改而不误覆盖原图。

## 文件命名

目录：`src/theme/themes/images/`

| 后缀 | 含义 | 状态 |
| --- | --- | --- |
| `theme_<id>.jpg` | **原图 / 首页主背景**，1080×1920 | 保留原图，不要覆盖（例外：`peach_summer` 按要求改为正面站姿新绘） |
| `theme_<id>_thumb.jpg` | 原图缩略图 | 保留原图，不要覆盖 |
| `theme_<id>_play.jpg` | 修改图：播放页背景，900×1920，上下双人物 | AI 重绘 |
| `theme_<id>_settings.jpg` | 修改图：设置页背景，900×1920 | R123 9 套为原图轻改构图；`peach_summer`（R124）为 AI 重绘新姿势；其余为 rotate/mirror 版 |
| `theme_<id>_sidebar.jpg` | 修改图：侧边栏背景，900×1920 | 同上 |
| `theme_<id>_playerbar.jpg` | 修改图：底部播放栏背景，1200×510 | AI 重绘 |

原图不是修改图：`theme_<id>.jpg` 与 `_thumb.jpg` 永远是基准；需要重新生成或回退时，始终以这两张为准。修改图只覆盖四个分界面后缀。

## 当前状态（R124 / 2026-12-30）

已做真实动作改造的 10 套（R123 9 套 + R124 `peach_summer`；R123 9 套设置页/侧边栏为原图轻改构图，`peach_summer` 四个分界面均为 AI 重绘新姿势；播放页/播放栏为 AI 重绘动作 + 透明薄纱/最小面积衣物或原服装）：

| id | 主题名 | play | settings | sidebar | playerbar |
| --- | --- | --- | --- | --- | --- |
| `cream_wolf` | 暖冬白绒 | AI 透明薄纱双姿 | 原图轻改 | 原图轻改 | AI 透明薄纱 |
| `twin_tide` | 双生海妖 | AI 原服装双姿 | 原图轻改 | 原图轻改 | AI 原服装侧卧 |
| `violet_night` | 紫夜微光 | AI 薄纱双姿 | 原图轻改 | 原图轻改 | AI 薄纱侧卧 |
| `sakura_bunny` | 粉樱兔梦 | AI 浅粉薄纱双姿 | 原图轻改 | 原图轻改 | AI 浅粉薄纱侧卧 |
| `violet_beach` | 紫霞海盐 | AI 原服装双姿 | 原图轻改 | 原图轻改 | AI 原服装侧卧 |
| `peach_candy` | 粉桃甜心 | AI 原服装双姿 | 原图轻改 | 原图轻改 | AI 原服装侧卧 |
| `sea_maid` | 海风女仆 | AI 薄纱双姿 | 原图轻改 | 原图轻改 | AI 薄纱侧卧 |
| `twin_pearl` | 双生珠光 | AI 白薄纱双姿 | 原图轻改 | 原图轻改 | AI 白薄纱侧卧 |
| `candy_ribbon` | 粉糖缎带 | AI 白薄纱双姿 | 原图轻改 | 原图轻改 | AI 白薄纱侧卧 |
| `peach_summer` | 粉桃晴夏 | AI 原服装双姿 | AI 原服装背手站姿 | AI 原服装遮阳站姿 | AI 原服装俯卧托腮 |

`peach_summer` 的首页主背景与缩略图（R124）也按要求改为正面站姿新绘（旧侧身原图见 git 历史）。

其余 10 套仍为 R121 旋转/镜像/微倾版（尚未做真实动作重绘，后续只替换四个分界面后缀即可）：

`milk_room`、`straw_hat`、`silver_lace`、`snow_cat`、`azure_noir`、`night_aqua`、`dusk_pink`、`pool_silver`、`starlight_cat`、`moon_velvet`

## 接续修改约定

- 原图：`theme_<id>.jpg`、`_thumb.jpg` 不改；只改 `_play` / `_settings` / `_sidebar` / `_playerbar`。
- 播放页安全区：上人物底边对齐 27.2% 窗沿，下人物胸像位于 61%–78.5%，中间 28%–60% 留给专辑封面；下人物只保留胸像，不压 79% 标签与 88%–91% 控制区。
- 底部播放栏：横图 1200×510（约 2.35:1），人物侧卧、头朝右，身体向左延伸。
- 设置页/侧边栏：900×1920；沿用原图轻改，保留原服装、体型与发型。
- 过审策略：先以头部参考保留人物，优先原服装与透明薄纱；被拦时只在必要位置加最小面积透明薄纱/短纱料，不改人物脸型与身材比例。
- 改完同步 `README.md`、`docs/CUSTOM_CHANGELOG.md`、`docs/AUDIT_PLAN.md`、`docs/STRESS_PLAN.md`，运行 `npm run preflight -- --fast`。
