#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建阅读器索引。

- 动态发现 release 目录(形如 cbeta_epub_YYYYrN,取版本最新者;也可用命令行参数指定目录名)
- 扫描 release 内全部 .epub,建立 经号 -> 子目录 的实际映射(ID 前缀与目录名并非总是一致,如 Ba001 在 B/ 下)
- 解析 filelist_<release>.txt(UTF-8,字段以 " , " 分隔)
- 解包每本书的 toc.ncx,提取章节标题与所在卷号
- 输出:
  - app/data/index_<release>.json  搜索索引(全书)
  - app/js/release.js              当前 release 信息(供前端加载)

用法: python tools/build_index.py [release目录名,缺省取最新]
"""
import gzip
import json
import os
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_DATA = os.path.join(ROOT, "app", "data")

# Windows 控制台默认 cp1252,无法输出中文
if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr.encoding and "utf" not in sys.stderr.encoding.lower():
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

RELEASE_RE = re.compile(r"cbeta_epub_(\d{4})r(\d+)$")
NCX_NS = {"ncx": "http://www.daisy.org/z3986/2005/ncx/"}
NCX_NAVPOINT = "{%s}navPoint" % NCX_NS["ncx"]
NCX_LABEL_TEXT = "ncx:navLabel/ncx:text"
NCX_CONTENT = "ncx:content"


def find_releases(root):
    """返回 [(名称, 年份, 版本号)] 按版本倒序。"""
    out = []
    for name in os.listdir(root):
        m = RELEASE_RE.match(name)
        if m and os.path.isdir(os.path.join(root, name)):
            out.append((name, int(m.group(1)), int(m.group(2))))
    out.sort(key=lambda x: (x[1], x[2]), reverse=True)
    return out


def parse_filelist(path):
    """解析 filelist,返回记录列表。字段:經號 冊數 卷數 經名 作譯者"""
    with open(path, encoding="utf-8-sig") as f:
        lines = f.read().splitlines()
    recs = []
    for ln in lines[2:]:  # 跳过表头行与分隔线
        if not ln.strip():
            continue
        parts = [p.strip() for p in ln.split(" , ")]
        if len(parts) >= 5:
            recs.append({"id": parts[0], "ce": parts[1], "juan": parts[2],
                         "title": parts[3], "author": parts[4]})
    return recs


def extract_chapters(epub_path):
    """
    从 toc.ncx 提取章节。返回 [{t: 章节标题, j: 卷号, a?: 卷内锚点(muluN)}]。
    只收录 href 指向 juans/NNN.xhtml 的导航点;跳过"章節目次"等框架条目。
    """
    try:
        with zipfile.ZipFile(epub_path) as z:
            ncx_name = next((n for n in z.namelist() if n.endswith("toc.ncx")), None)
            if ncx_name is None:
                return []
            root = ET.fromstring(z.read(ncx_name))
    except Exception:
        return []

    out = []
    seen = set()
    for np_ in root.iter(NCX_NAVPOINT):
        label = np_.find(NCX_LABEL_TEXT, NCX_NS)
        src = np_.find(NCX_CONTENT, NCX_NS)
        if label is None or src is None:
            continue
        t = "".join(label.itertext()).strip()
        # 过滤噪声条目:章節目次/卷目次/目錄、纯数字标题
        if (not t or t == "章節目次" or re.fullmatch(r"\d+", t)
                or re.fullmatch(r"卷?目次|目錄", t)):
            continue
        href = src.get("src", "")
        m = re.search(r"juans/(\d+)\.xhtml(?:#(\S+))?", href)
        if not m:
            continue
        j = int(m.group(1))
        a = m.group(2)
        key = (t, j, a)
        if key in seen:  # 去重(嵌套导航点可能重复)
            continue
        seen.add(key)
        item = {"t": t, "j": j}
        if a:
            item["a"] = a
        out.append(item)
    return out


def sample_common_chars(rel_path, limit=1500, sample_books=400):
    """
    抽样统计正文汉字频率,生成常用字表(供前端"生僻字注音"判断)。
    输出 app/js/common_chars.js: window.CBETA_COMMON = "佛經無…"
    """
    import collections
    import random
    random.seed(42)
    files = []
    for folder in os.listdir(rel_path):
        fdir = os.path.join(rel_path, folder)
        if os.path.isdir(fdir):
            files += [(folder, f) for f in os.listdir(fdir) if f.lower().endswith(".epub")]
    sample = random.sample(files, min(sample_books, len(files)))
    freq = collections.Counter()
    for folder, fn in sample:
        try:
            with zipfile.ZipFile(os.path.join(rel_path, folder, fn)) as z:
                juan = next((n for n in z.namelist()
                             if re.search(r"juans/\d+\.xhtml$", n)), None)
                if juan is None:
                    continue
                txt = z.read(juan)[:60000].decode("utf-8", "ignore")
                freq.update(ch for ch in txt if "㐀" <= ch <= "鿿")
        except Exception:
            pass
    common = "".join(ch for ch, _ in freq.most_common(limit))
    out = os.path.join(ROOT, "app", "js", "common_chars.js")
    with open(out, "w", encoding="utf-8") as f:
        f.write("/* 由 tools/build_index.py 生成:语料抽样高频汉字,勿手改 */\n"
                "window.CBETA_COMMON = %s;\n" % json.dumps(common, ensure_ascii=False))
    print("常用字表: %d 字 (%s)" % (len(common), out))
    return common


def main():
    release_dir = sys.argv[1] if len(sys.argv) > 1 else None
    release_root = os.path.join(ROOT, "release_root")
    releases = find_releases(ROOT)
    if not releases:
        sys.exit("错误:未找到 cbeta_epub_YYYYrN 形式的 release 目录")
    if release_dir:
        if not os.path.isdir(os.path.join(ROOT, release_dir)):
            sys.exit("错误:指定的 release 目录不存在: %s" % release_dir)
    else:
        release_dir = releases[0][0]
    print("使用 release: %s (可用: %s)" % (release_dir, ", ".join(r[0] for r in releases)))

    rel_path = os.path.join(ROOT, release_dir)

    # 1. 扫描磁盘:ID -> (子目录, 文件) 映射
    id_to_folder = {}
    for folder in os.listdir(rel_path):
        fdir = os.path.join(rel_path, folder)
        if not os.path.isdir(fdir):
            continue
        for fn in os.listdir(fdir):
            if fn.lower().endswith(".epub"):
                stem = fn[:-5]
                id_to_folder.setdefault(stem, folder)
    print("磁盘上 EPUB 文件数: %d" % len(id_to_folder))

    # 2. 解析 filelist
    rel = release_dir.replace("cbeta_epub_", "")
    fl_path = os.path.join(rel_path, "filelist_%s.txt" % rel)
    recs = parse_filelist(fl_path)
    print("filelist 记录数: %d" % len(recs))

    # 3. 组装索引
    books = []
    missing_files = []
    for i, r in enumerate(recs):
        fid = r["id"]
        folder = id_to_folder.get(fid)
        if folder is None:
            missing_files.append(fid)
            continue
        epub_path = os.path.join(rel_path, folder, fid + ".epub")
        chapters = extract_chapters(epub_path)
        books.append({
            "id": fid, "ce": r["ce"], "juan": r["juan"],
            "title": r["title"], "author": r["author"],
            "folder": folder, "chapters": chapters,
        })
        if (i + 1) % 1000 == 0:
            print("  已处理 %d/%d" % (i + 1, len(recs)))

    # 4. 磁盘上有而 filelist 缺失的书(供报告)
    listed_ids = {r["id"] for r in recs}
    extra = sorted(set(id_to_folder) - listed_ids)

    # 5. 输出
    os.makedirs(APP_DATA, exist_ok=True)
    rel = release_dir.replace("cbeta_epub_", "")
    index_path = os.path.join(APP_DATA, "index_%s.json" % rel)
    payload = {"release": rel, "dir": release_dir, "count": len(books), "books": books}
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    size_mb = os.path.getsize(index_path) / 1024 / 1024

    # 预压缩副本:serve.py 将以 Content-Encoding: gzip 提供,浏览器自动解压
    with open(index_path, "rb") as f:
        gz_path = index_path + ".gz"
        with open(gz_path, "wb") as g:
            g.write(gzip.compress(f.read(), 9))

    rel_js = os.path.join(ROOT, "app", "js", "release.js")
    with open(rel_js, "w", encoding="utf-8") as f:
        f.write("/* 由 tools/build_index.py 生成,勿手改 */\n"
                "window.CBETA_RELEASE = %s;\n"
                % json.dumps({"name": rel, "dir": release_dir, "count": len(books)},
                             ensure_ascii=False))

    # 6. 常用字表(生僻字注音判断依据)
    sample_common_chars(rel_path)

    print("=" * 50)
    print("索引书数: %d" % len(books))
    print("索引大小: %.1f MB (json) / %.1f MB (gz) (%s)" % (
        size_mb, os.path.getsize(gz_path) / 1024 / 1024, index_path))
    print("release.js: %s" % rel_js)
    if missing_files:
        print("filelist 中有记录但磁盘缺文件(%d): %s" % (len(missing_files), ", ".join(missing_files[:20])))
    if extra:
        print("磁盘上有文件但不在 filelist(%d): %s" % (len(extra), ", ".join(extra[:20])))


if __name__ == "__main__":
    main()
