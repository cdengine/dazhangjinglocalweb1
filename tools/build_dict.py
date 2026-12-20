#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建佛学词典数据(丁福保《佛學大辭典》)。

数据源:tools/dict-src/dingfubao.dila.tei.p5.xml.zip
  (DILA 佛學術語網站,TEI P5 版;正文公有领域,TEI 版 CC BY-SA 2.5 Taiwan)

解析 <entry><form>词条</form><sense>(<usg type="dom">分类</usg><def>释义</def><xr>参见</xr>)</sense>
输出:app/data/dict_dfb.json(+ .gz 预压缩)
  格式:{entries: [{n: 词条, c: 分类, d: 释义, x: [参见...]}], count: N}

用法: python tools/build_dict.py [zip路径, 缺省 tools/dict-src/dingfubao.dila.tei.p5.xml.zip]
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
NS = "{http://www.tei-c.org/ns/1.0}"

if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

WS_RE = re.compile(r"\s+")


def clean(s):
    """压缩空白:TEI 文本含大量换行/缩进"""
    return WS_RE.sub("", s or "").strip()


def main():
    zip_path = (sys.argv[1] if len(sys.argv) > 1
                else os.path.join(ROOT, "tools", "dict-src",
                                  "dingfubao.dila.tei.p5.xml.zip"))
    with zipfile.ZipFile(zip_path) as z:
        xml_name = next(n for n in z.namelist() if n.endswith(".xml"))
        print("解析: %s (%s)" % (xml_name, zip_path))
        root = ET.fromstring(z.read(xml_name))

    entries = []
    for entry in root.iter(NS + "entry"):
        form = entry.find(NS + "form")
        if form is None:
            continue
        name = clean("".join(form.itertext()))
        if not name:
            continue

        cats = []
        defs = []
        xrs = []
        for sense in entry.findall(NS + "sense"):
            usg = sense.find(NS + "usg")
            if usg is not None:
                c = clean("".join(usg.itertext()))
                if c and c not in cats:
                    cats.append(c)
            d = sense.find(NS + "def")
            if d is not None:
                t = clean("".join(d.itertext()))
                if t:
                    defs.append(t)
            for xr in sense.findall(NS + "xr"):
                t = clean("".join(xr.itertext()))
                if t and t not in xrs:
                    xrs.append(t)

        # 释义为空(纯参见类词条)也要保留:显示参见
        entries.append({
            "n": name,
            "c": cats[0] if cats else "",
            "d": "\n".join(defs),
            "x": xrs,
        })

    # 词条名去重(同名条目合并释义)
    merged = {}
    for e in entries:
        k = e["n"]
        if k in merged:
            old = merged[k]
            old["d"] = (old["d"] + "\n" + e["d"]).strip()
            old["x"] = list(dict.fromkeys(old["x"] + e["x"]))
        else:
            merged[k] = e
    entries = list(merged.values())
    entries.sort(key=lambda e: e["n"])

    os.makedirs(APP_DATA, exist_ok=True)
    out_path = os.path.join(APP_DATA, "dict_dfb.json")
    payload = {"count": len(entries), "entries": entries}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    with open(out_path, "rb") as f:
        with open(out_path + ".gz", "wb") as g:
            g.write(gzip.compress(f.read(), 9))

    print("词条数: %d (去重后)" % len(entries))
    print("大小: %.1f MB (json) / %.1f MB (gz)" % (
        os.path.getsize(out_path) / 1048576,
        os.path.getsize(out_path + ".gz") / 1048576))
    print("输出: %s" % out_path)

    # 抽样验证
    for probe in ["阿彌陀佛", "般若", "觀世音", "菩提"]:
        hit = merged.get(probe)
        print("  抽样 %s: %s" % (probe, (hit["d"][:50] + "…") if hit else "未找到"))


if __name__ == "__main__":
    main()
