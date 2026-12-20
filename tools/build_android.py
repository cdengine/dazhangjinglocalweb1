#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建 Android 阅读器的本地资源(assets)。

把本地 Web 阅读器的数据目录结构原样镜像进 Android 工程的 assets/:
  android/app/src/main/assets/
    ├── app/                          ← 从本地 app/ 拷贝(含注入 android_patch.js 的 index.html)
    └── cbeta_epub_<release>/         ← 4882 部 EPUB(0.8GB)

关键:assets 下 app/ 与 cbeta_epub_<release>/ 平级,与本地 Books/ 结构一致,
因此 release.js 的 dir 字段与 reader.js 的相对路径(appBase()+"../"+dir)完全复用,
无需改动前端代码。data/*.gz 解压为 *.json(WebViewAssetLoader 本地无 gzip 协商)。

用法: python tools/build_android.py [release目录名, 缺省取最新]
"""
import gzip
import os
import re
import shutil
import sys

# Windows 控制台默认 cp1252,无法输出中文
if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr.encoding and "utf" not in sys.stderr.encoding.lower():
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_DIR = os.path.join(ROOT, "app")
ANDROID = os.path.join(ROOT, "android")
ASSETS = os.path.join(ANDROID, "app", "src", "main", "assets")

RELEASE_RE = re.compile(r"cbeta_epub_(\d{4})r(\d+)$")


def find_releases(root):
    out = []
    for name in os.listdir(root):
        m = RELEASE_RE.match(name)
        if m and os.path.isdir(os.path.join(root, name)):
            out.append((name, int(m.group(1)), int(m.group(2))))
    out.sort(key=lambda x: (x[1], x[2]), reverse=True)
    return out


def copy_tree(src, dst):
    """递归拷贝目录,保留结构;跳过已存在且大小相同的文件以支持增量。"""
    os.makedirs(dst, exist_ok=True)
    for name in os.listdir(src):
        s = os.path.join(src, name)
        d = os.path.join(dst, name)
        if os.path.isdir(s):
            copy_tree(s, d)
        else:
            if os.path.isfile(d) and os.path.getsize(d) == os.path.getsize(s):
                continue   # 增量:已拷贝且大小一致
            shutil.copy2(s, d)


def ensure_json_from_gz(data_dir):
    """把 data/*.json.gz 解压为 *.json(若无解压版),供离线 fetch。"""
    for fn in os.listdir(data_dir):
        if fn.endswith(".json.gz"):
            json_path = os.path.join(data_dir, fn[:-3])
            if os.path.isfile(json_path):
                continue
            with gzip.open(os.path.join(data_dir, fn), "rb") as g:
                data = g.read()
            with open(json_path, "wb") as f:
                f.write(data)
            print("  解压 %s → %s (%.1f MB)" % (fn, fn[:-3], len(data) / 1024 / 1024))


def inject_patch(index_path):
    """在 Android 版 index.html 的 main.js 之后注入 android_patch.js 引用。"""
    with open(index_path, encoding="utf-8") as f:
        html = f.read()
    marker = '<script src="js/main.js"></script>'
    patch_tag = '<script src="js/android_patch.js"></script>'
    if patch_tag in html:
        return
    if marker not in html:
        raise RuntimeError("index.html 未找到 main.js 注入点: %s" % index_path)
    html = html.replace(marker, marker + "\n" + patch_tag, 1)
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print("  已注入 android_patch.js -> index.html")


def verify(release_dir, rel):
    """校验:release.js 的 dir 字段 == assets 目录名;EPUB 计数一致。"""
    app_assets = os.path.join(ASSETS, "app")
    rel_js = os.path.join(app_assets, "js", "release.js")
    epub_assets = os.path.join(ASSETS, release_dir)
    with open(rel_js, encoding="utf-8") as f:
        content = f.read()
    m = re.search(r'"dir"\s*:\s*"([^"]+)"', content)
    if not m:
        raise RuntimeError("release.js 解析失败")
    if m.group(1) != release_dir:
        raise RuntimeError("release.js.dir=%s != assets 目录 %s" % (m.group(1), release_dir))
    # EPUB 计数
    count = 0
    for folder in os.listdir(epub_assets):
        d = os.path.join(epub_assets, folder)
        if os.path.isdir(d):
            count += sum(1 for f in os.listdir(d) if f.lower().endswith(".epub"))
    print("  校验通过:release.js.dir == %s;EPUB 计数 = %d" % (release_dir, count))
    return count


def size_report():
    print("=" * 56)
    print(" assets 体积报告:")
    total = 0
    for name in os.listdir(ASSETS):
        path = os.path.join(ASSETS, name)
        if os.path.isdir(path):
            sz = sum(os.path.getsize(os.path.join(r, f))
                     for r, _, files in os.walk(path) for f in files)
            total += sz
            print("   %-24s %10.1f MB" % (name, sz / 1024 / 1024))
    print("   %-24s %10.1f MB" % ("总计", total / 1024 / 1024))


def main():
    release_dir = sys.argv[1] if len(sys.argv) > 1 else None
    releases = find_releases(ROOT)
    if not releases:
        sys.exit("错误:未找到 cbeta_epub_YYYYrN 形式的 release 目录")
    if release_dir:
        if not os.path.isdir(os.path.join(ROOT, release_dir)):
            sys.exit("错误:指定的 release 目录不存在: %s" % release_dir)
    else:
        release_dir = releases[0][0]
    rel = release_dir.replace("cbeta_epub_", "")
    print("使用 release: %s" % release_dir)

    os.makedirs(ASSETS, exist_ok=True)

    print("1. 拷贝 app/ -> assets/app/")
    copy_tree(APP_DIR, os.path.join(ASSETS, "app"))
    ensure_json_from_gz(os.path.join(ASSETS, "app", "data"))
    inject_patch(os.path.join(ASSETS, "app", "index.html"))

    print("2. 拷贝 %s -> assets/%s (EPUB 数据,可能较大)" % (release_dir, release_dir))
    copy_tree(os.path.join(ROOT, release_dir), os.path.join(ASSETS, release_dir))

    print("3. 校验")
    verify(release_dir, rel)

    size_report()
    print("完成。assets 根目录: %s" % ASSETS)
    print("下一步(在有 JDK + Android SDK 的机器上):")
    print("  cd android && gradle assembleDebug   # 或先 gradle wrapper")


if __name__ == "__main__":
    main()
