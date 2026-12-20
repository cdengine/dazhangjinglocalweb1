#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建佛经注音兜底读音表(app/data/rare_pinyin.json)。

背景:
  pinyin-pro 默认词典覆盖现代汉语常用字,对佛经中的生僻字 / 异体字
  (如 䓁=等、䟽=疏、㝵=碍)返回原字本身,导致 <rt> 显示"㝹㝹"这类错误。
  本脚本从 **Unihan**(unicode.org 官方 CJK 读音数据库)直接生成一张覆盖
  **全部 CJK 汉字**的"字 → 普通话读音"查找表,前端仅在 pinyin-pro 不认识
  该字时查表兜底。表与佛经语料无关,任何 release 都通用,无需重建。

读音来源(按优先级):
  1. Unihan kMandarin  —— 现成的完整读音源,44348 个 CJK 字(取第一读音,
     多音字的语境读音由 pinyin-pro + 前端词级词典 BUDDHIST_PINYIN 处理)。
  2. CBETA gaiji 正字映射 —— 对 Unihan 无 kMandarin 的异体/俗字,经
     norm_big5_char 转正体后查 Unihan(䟽→疏→shū、㧞→拔→bá)。
  3. Unihan kDefinition  —— "X form of Y / same as X" 模式解析(㓛→功、
     䂓→規、䬸→餐 等由释义直接指认的正字)。
  4. MANUAL 语境表 —— 仅收录佛经语境下 Unihan 给错音或给不出音、但
     佛经必须注音的高频俗字(约 20 字)。数量极小,是任何方案都无法自动
     获得的特例(㝵 Unihan 标 dé"得之古字",佛经全读 ài"碍")。

输出:
  app/data/rare_pinyin.json       {"字": "拼音带声调", ...}(全部 CJK 汉字)
  app/data/rare_pinyin.json.gz    预压缩副本(serve.py 以 Content-Encoding: gzip 提供)

数据源(只读):
  tools/dict-src/unihan/Unihan_Readings.txt   (unicode.org,约 8.8MB)
  tools/dict-src/cbeta_gaiji/cbeta_gaiji.json (CBETA 缺字数据库,约 4.2MB)

用法: python tools/build_pinyin.py
"""
import gzip
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DICT_SRC = os.path.join(ROOT, "tools", "dict-src")
APP_DATA = os.path.join(ROOT, "app", "data")

if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr.encoding and "utf" not in sys.stderr.encoding.lower():
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

UNIHAN_FILE = os.path.join(DICT_SRC, "unihan", "Unihan_Readings.txt")
GAIJI_FILE = os.path.join(DICT_SRC, "cbeta_gaiji", "cbeta_gaiji.json")
OUT_JSON = os.path.join(APP_DATA, "rare_pinyin.json")

# ── 佛经语境读音表(优先级最高) ─────────────────────────────
# 仅收录 Unihan 无法正确给出的佛经高频俗字:
#  a) Unihan 给错音 —— 㝵 Unihan 标 dé(得之古字),佛经 1314 次全读 ài"碍"
#  b) Unihan 无 kMandarin、gaiji 无正字映射 —— 异体/俗字,读音按佛经正字定
MANUAL = {
    "㝵": "ài",       # 無㝵=無碍(Unihan 误标 dé)
    "䓁": "děng",     # = 等(1487 次,「無念䓁」「如䓁」)
    "㫆": "mí",       # = 弥(308 次,《论语》"仰之㫆高"即"仰之弥高")
    "﨟": "là",       # = 臘(170 次,「夏﨟」「上﨟」)
    "㘽": "zāi",      # = 栽(138 次,「重㘽竹」「夾道㘽杉」)
    "䘖": "xián",     # = 銜(119 次,「䘖感」「䘖涕」)
    "㕓": "chán",     # = 廛(42 次,「欲㕓戒」「色㕓」)
    "㲣": "qú",       # = 氍(32 次,「氍㲣」)
    "㢢": "bì",       # = 弊(27 次,「㢢心」「覆㢢」)
    "㩫": "zhì",      # = 質(15 次,「鈇㩫」)
    "㡤": "pà",       # = 帊(13 次)
    "㷌": "jiù",      # = 就(12 次,「㷌朝」)
    "䝉": "méng",     # = 蒙(11 次,「䝉益」)
    "䔩": "sù",       # = 蔌(10 次,「蔬䔩」)
    "䇄": "yì",       # = 屹(7 次,「䇄若枯株」)
    "㒬": "wāng",     # = 尫(8 次,「㒬弱也」)
    "㭦": "zhé",      # = 磔(8 次,「經文作㭦俗字也」)
    "䘲": "jìn",      # = 祲(8 次,「黑䘲」)
    "䢴": "hán",      # = 邗(4 次,「䢴關」)
    "桛": "lòng",     # 桛正弄音
    "㧝": "ná",       # = 拏(6 次)
    "䘯": "shāo",     # 篇海音梢
}

# kDefinition 中 "X form of Y" 的恢复模式(如 "(same as 鐫)" "(incorrect form of 功)")
_DEF_PAT = re.compile(
    r"\((?:incorrect|standard|corrupted|non-classical|alternative|variant|"
    r"same as|or same as|ancient|abbreviated|archaic|simplified|traditional|"
    r"used as|a variant of|an old|old|a corrupted|equivalent)"
    r"[^()]*?\b(?:of|as)\s+([一-鿿豈-﫿]+)\)",
    re.I,
)


def load_unihan():
    """返回 {字: {"kMandarin": [...], "kDefinition": str}}"""
    out = {}
    with open(UNIHAN_FILE, encoding="utf-8") as f:
        for ln in f:
            if ln.startswith("#"):
                continue
            m = re.match(r"(U\+[0-9A-F]+)\s+(k[A-Za-z0-9]+)\s+(.*)", ln.strip())
            if not m:
                continue
            cp = chr(int(m.group(1)[2:], 16))
            field, val = m.group(2), m.group(3)
            rec = out.setdefault(cp, {})
            if field == "kMandarin":
                rec["kMandarin"] = val.split()
            elif field == "kDefinition":
                rec["kDefinition"] = val
    return out


def load_gaiji():
    """返回 {异体字: 正体字}"""
    with open(GAIJI_FILE, encoding="utf-8") as f:
        data = json.load(f)
    out = {}
    for rec in data.values():
        u = rec.get("uni_char")
        n = rec.get("norm_big5_char")
        if u and n:
            out[u] = n
    return out


def main():
    unihan = load_unihan()
    gaiji_norm = load_gaiji()

    def reading(ch):
        """按优先级返回字读音(带声调),找不到返回 None。"""
        if ch in MANUAL:
            return MANUAL[ch]
        u = unihan.get(ch, {})
        if u.get("kMandarin"):
            return u["kMandarin"][0]  # 多音取第一读音
        zh = gaiji_norm.get(ch)
        if zh and zh != ch:
            u2 = unihan.get(zh, {})
            if u2.get("kMandarin"):
                return u2["kMandarin"][0]
        d = u.get("kDefinition", "")
        for m in _DEF_PAT.finditer(d):
            tgt = m.group(1)
            u3 = unihan.get(tgt, {})
            if u3.get("kMandarin"):
                return u3["kMandarin"][0]
        return None

    # 直接从 Unihan 全量构建:所有 CJK 汉字(含扩展区),与语料无关
    table = {}
    no_reading = 0
    for cp in set(unihan) | set(MANUAL) | set(gaiji_norm):
        r = reading(cp)
        if r:
            table[cp] = r
        else:
            no_reading += 1
    # 语料中有、但 Unihan 无 kMandarin 的异体字也尝试映射(不入表则忽略)
    print("Unihan 收录 CJK 汉字: %d" % len(table))

    os.makedirs(APP_DATA, exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(table, f, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_JSON, "rb") as f:
        with open(OUT_JSON + ".gz", "wb") as g:
            g.write(gzip.compress(f.read(), 9))

    sz = os.path.getsize(OUT_JSON) / 1024
    szg = os.path.getsize(OUT_JSON + ".gz") / 1024
    print("=" * 50)
    print("读音表: %d 字, %.0f KB (json) / %.0f KB (gz)" % (len(table), sz, szg))
    print("输出: %s(.gz)" % OUT_JSON)
    print("此表覆盖全部 CJK 汉字,与具体佛经语料无关,新 release 无需重建。")


if __name__ == "__main__":
    main()
