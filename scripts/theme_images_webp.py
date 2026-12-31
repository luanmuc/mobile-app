#!/usr/bin/env python3
"""主题图片 WebP 压缩脚本（R151）

用法：
  python3 scripts/theme_images_webp.py backup   # 把 src/theme/themes/images/*.jpg 原件复制到 assets-backup/theme-originals/
  python3 scripts/theme_images_webp.py convert  # 把备份原件转成同名 .webp（q85）写入 src/theme/themes/images/
  python3 scripts/theme_images_webp.py verify   # 检查每个原件都有对应 .webp

约定：assets-backup/theme-originals/ 不进 Metro 打包（metro.config.js blockList）；
src/theme/themes/index.ts 的键名保持 `xxx.jpg` 逻辑名、require 指向 `xxx.webp`。
"""
import glob
import os
import shutil
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src', 'theme', 'themes', 'images')
BACKUP = os.path.join(ROOT, 'assets-backup', 'theme-originals')
QUALITY = 85


def backup():
    os.makedirs(BACKUP, exist_ok=True)
    n = 0
    for f in sorted(glob.glob(os.path.join(SRC, '*.jpg'))):
        shutil.copy2(f, os.path.join(BACKUP, os.path.basename(f)))
        n += 1
    print(f'backed up {n} files -> {BACKUP}')


def convert():
    files = sorted(glob.glob(os.path.join(BACKUP, '*.jpg')))
    total = 0
    for f in files:
        im = Image.open(f).convert('RGB')
        out = os.path.join(SRC, os.path.basename(f)[:-4] + '.webp')
        im.save(out, format='WEBP', quality=QUALITY, method=6)
        total += os.path.getsize(out)
    print(f'converted {len(files)} files -> {total / 1e6:.1f} MB (q{QUALITY})')


def verify():
    files = sorted(glob.glob(os.path.join(BACKUP, '*.jpg')))
    missing = [os.path.basename(f) for f in files if not os.path.exists(os.path.join(SRC, os.path.basename(f)[:-4] + '.webp'))]
    print('missing:', missing if missing else 'none')
    return 1 if missing else 0


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'backup':
        backup()
    elif cmd == 'convert':
        convert()
    elif cmd == 'verify':
        sys.exit(verify())
    else:
        print(__doc__)
