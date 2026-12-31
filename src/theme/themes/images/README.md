# 主题图片命名区分

> **R151 起：本目录为编译用压缩版（WebP q85，分辨率与画面不变）；原 `.jpg` 原件备份在仓库根目录 `assets-backup/theme-originals/`（不参与打包）。** 下表文件名后缀 `.jpg` 指逻辑名（`src/theme/themes/index.ts` 的键名仍为 `.jpg`，`require` 指向同名 `.webp`），改图时先改备份原件再转 WebP。

- `theme_<id>`：**原图**（首页主背景），不改。
- `theme_<id>_thumb`：**原图缩略图**（主题选择页 180×320，R128 起由各主题原始图裁切，固定原始图，不再改）。
- `theme_<id>_play`：修改图（播放页，900×1920）。
- `theme_<id>_settings`：修改图（设置页，900×1920）。
- `theme_<id>_sidebar`：**原图**（侧边栏，直接用各主题未修改的原始图，R125；固定原始图，以后修改也不再改）。
- `theme_<id>_playerbar`：修改图（底部播放栏，1200×510）。

完整对照与接续修改约定见 `docs/THEME_IMAGE_SOURCES.md`。转换脚本：`scripts/theme_images_webp.py`。
