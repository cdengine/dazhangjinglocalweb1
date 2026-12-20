#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
构建佛经词级读音表(app/data/buddhist_terms.json)。

背景:
  佛经注音的核心难点是**词级多音字语境**——"般若"读 bō rě(非 bān ruò)、
  "南無"读 nā mó(非 nán wú)、"伽藍"读 qié lán(非 jiā lán)。此前靠
  pinyin.js 里手工列举的 BUDDHIST_PINYIN(约 60 词)覆盖,远不完整。
  本脚本基于 **NTI Buddhist Text Reader** 数据(CC BY-SA 3.0,可自由复用)
  生成全量佛经词汇读音表,覆盖 2 万余佛经术语/人名/地名。

数据源(只读):
  tools/dict-src/nti/buddhist_terminology.txt   佛经术语(佛光山·丁福保·CC-CEDICT)
  tools/dict-src/nti/buddhist_named_entities.txt 佛经人名地名(音译词多)
  tools/dict-src/unihan/Unihan_Readings.txt     收集合法带调音节集(用于切分)

处理流水线:
  1. 提取 (繁体词, 词级拼音),过滤为纯汉字 2-8 字词(去掉标点/长短语)。
  2. NTI 拼音是"词级、不分段"(如 阿耨多羅三藐三菩提 → anouduluo sanmiao sanputi),
     用 Unihan 音节集做**贪心最长匹配**切成逐字音节;切分失败或音节数≠字数的词丢弃。
  3. 合并手工 BUDDHIST_PINYIN(前端 pinyin.js 导出,含佛经特读音如 南無 nā mó),
     **优先级最高**——覆盖 NTI 不符合佛经语境的读音(南無/迦葉/楞伽/給孤獨 等)。
  4. 繁/简两键并存:NTI 提供 simplified/traditional 两列;正文经 OpenCC 转简后
     简体词也能命中。
  5. 输出 {"词": "拼 音 逐字空格分隔"}(词=繁体或简体)。

输出:
  app/data/buddhist_terms.json      词级读音表(约 4 万键)
  app/data/buddhist_terms.json.gz   预压缩副本(serve.py 以 gzip 提供)

前端使用:annotateNode 先对汉字 run 做词表最长匹配(Trie),命中整词按表逐字注音,
未命中退回 pinyin-pro 逐字 + rare_pinyin 兜底。词表 > pinyin-pro > rare 表。

用法: python tools/build_buddhist_terms.py
"""
import gzip
import json
import os
import re
import sys

try:
    from pypinyin import lazy_pinyin, Style
except ImportError:
    print("需要 pypinyin:pip install pypinyin")
    sys.exit(1)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DICT_SRC = os.path.join(ROOT, "tools", "dict-src")
APP_DATA = os.path.join(ROOT, "app", "data")

if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr.encoding and "utf" not in sys.stderr.encoding.lower():
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

NTI_TERMS = os.path.join(DICT_SRC, "nti", "buddhist_terminology.txt")
NTI_NAMES = os.path.join(DICT_SRC, "nti", "buddhist_named_entities.txt")
UNIHAN_FILE = os.path.join(DICT_SRC, "unihan", "Unihan_Readings.txt")
OUT_JSON = os.path.join(APP_DATA, "buddhist_terms.json")

WORD_RE = re.compile(r"^[㐀-鿿豈-﫿]{2,8}$")

# ── 手工佛经词读音表(pinyin.js BUDDHIST_PINYIN 同步导出) ─────────────
# 优先级高于 NTI:佛经语境特读音 / NTI 标错或缺失的词。
# 键为繁体(注音源正文)或简体(OpenCC 转换后),值为逐字空格分隔的带调拼音。
MANUAL = {
    "般若": "bō rě",
    "般若波羅蜜": "bō rě bō luó mì",
    "般若波羅蜜多": "bō rě bō luó mì duō",
    "南無": "nā mó",
    "伽藍": "qié lán",
    "伽陀": "qié tuó",
    "伽耶": "qié yé",
    "伽樓": "qié lóu",
    "伽羅": "qié luó",
    "阿伽陀": "ā qié tuó",
    "阿蘭若": "ā lán rě",
    "耆闍崛": "qí shé jué",
    "阿闍梨": "ā shé lí",
    "闍梨": "shé lí",
    "阿闍世": "ā shé shì",
    "摩訶": "mó hē",
    "摩訶迦葉": "mó hē jiā shè",
    "薄伽梵": "bó qié fàn",
    "僧伽": "sēng qié",
    "楞伽": "léng qié",
    "楞伽經": "léng qié jīng",
    "迦葉": "jiā shè",
    "大迦葉": "dà jiā shè",
    "目犍連": "mù qián lián",
    "摩睺羅伽": "mó hóu luó qié",
    "頻婆娑羅": "pín pó suō luó",
    "地藏": "dì zàng",
    "地藏經": "dì zàng jīng",
    "應供": "yìng gòng",
    "多陀阿伽度": "duō tuó ā qié dù",
    "釋迦": "shì jiā",
    "牟尼": "móu ní",
    "釋迦牟尼": "shì jiā móu ní",
    "長者": "zhǎng zhě",
    "大乘": "dà shèng",
    "小乘": "xiǎo shèng",
    "三乘": "sān shèng",
    "一乘": "yī shèng",
    "佛乘": "fó shèng",
    "聲聞乘": "shēng wén shèng",
    "緣覺乘": "yuán jué shèng",
    "三藏": "sān zàng",
    "大藏": "dà zàng",
    "藏經": "zàng jīng",
    "供養": "gòng yǎng",
    "供佛": "gòng fó",
    "偈頌": "jì sòng",
    "偈曰": "jì yuē",
    "舍利": "shè lì",
    "舍利弗": "shè lì fú",
    "舍衛": "shè wèi",
    "舍衛國": "shè wèi guó",
    "阿難": "ā nán",
    "阿難陀": "ā nán tuó",
    "阿㝹樓駄": "ā nóu lóu tuó",
    "阿㝹楼駄": "ā nóu lóu tuó",
    "阿㝹楼驮": "ā nóu lóu tuó",
    "阿㝹": "ā nóu",
    "㝹": "nóu",
    "駄": "tuó",
    "給孤獨": "jǐ gū dú",
    "給孤獨園": "jǐ gū dú yuán",
    "文殊師利": "wén shū shī lì",
    "維摩詰": "wéi mó jié",
    "維摩詰經": "wéi mó jié jīng",
    "剎那": "chà nà",
    "梵唄": "fàn bài",
    "兜率": "dōu shuài",
    "蓮華": "lián huā",
    "般舟": "bō zhōu",
    "優婆塞": "yōu pó sāi",
    "乾闥婆": "qián tà pó",
    "緊那羅": "jǐn nà luó",
    "迦樓羅": "jiā lóu luó",
    "忉利": "dāo lì",
    "寶幢": "bǎo chuáng",
    "法幢": "fǎ chuáng",
    "幢幡": "chuáng fān",
    "精舍": "jīng shè",
    "伎樂": "jì yuè",
    "觀世音": "guān shì yīn",
    "觀自在": "guān zì zài",
    "銀行": "yín háng",
    "增長": "zēng zhǎng",
    "重慶": "chóng qìng",
    # 额外:佛经特读音(区别于 NTI 现代音)
    "阿耨多羅三藐三菩提": "ā nòu duō luó sān miǎo sān pú tí",
    "般若波羅蜜多心經": "bō rě bō luó mì duō xīn jīng",
    # NTI 按现代词典标 ē/NTI 无佛经修正,佛经通行 ā:手工覆盖
    "阿彌陀佛": "ā mí tuó fó",
    "阿彌陀": "ā mí tuó",
    "南無阿彌陀佛": "nā mó ā mí tuó fó",
    # NTI 把"僧伽藍"标 qiē lán(佛经应为 qié),手工覆盖
    "僧伽藍": "sēng qié lán",
}


def load_syllables():
    """从 Unihan 收集全部合法带调音节(含多音字全部读音)与每字读音表。

    返回 (全部音节集合, 每字读音列表 {字: [读音...]})。每字读音用于约束切分:
    优先按该字真实读音切分,避免贪心最长匹配吞掉字首(如 "ānòu" 被错切成 ān+òu)。
    """
    s = set()
    char_readings = {}
    for ln in open(UNIHAN_FILE, encoding="utf-8"):
        m = re.match(r"U\+([0-9A-F]+)\s+kMandarin\s+(.*)", ln.strip())
        if m:
            ch = chr(int(m.group(1), 16))
            readings = m.group(2).split()
            s.update(readings)
            char_readings[ch] = readings
    return s, char_readings


def load_nti():
    """提取 {(繁体词, 简体词): 词级拼音}。过滤纯汉字 2-8 字。"""
    out = {}
    for path in (NTI_TERMS, NTI_NAMES):
        for ln in open(path, encoding="utf-8"):
            if ln.startswith("#") or not ln.strip():
                continue
            p = ln.rstrip("\n").split("\t")
            if len(p) < 4:
                continue
            simp, py = p[1], p[3].strip().lower()
            trad = p[2] if p[2] != r"\N" else simp
            # 拼音里的撇号(隔音符 ' )与多余空格去掉,便于切分
            py_clean = py.replace(" ", "").replace("'", "")
            if not WORD_RE.match(trad) and not WORD_RE.match(simp):
                continue
            key = trad if WORD_RE.match(trad) else simp
            out.setdefault(key, (simp, trad, py_clean))
    return out


def build():
    syl, char_readings = load_syllables()
    # 贪心最长匹配切分:每次取最长可匹配音节前缀
    syl_sorted = sorted(syl, key=len, reverse=True)

    def split_syl(s):
        out = []
        i = 0
        while i < len(s):
            for sy in syl_sorted:
                if s.startswith(sy, i):
                    out.append(sy)
                    i += len(sy)
                    break
            else:
                return None
        return out

    def split_word(word, pystr):
        """约束切分:按每字读音切分;该字读音不匹配时回退全局贪心。
           修复贪心吞字首问题(阿耨 → ā nòu,而非 ān òu)。"""
        out = []
        i = 0
        for ch in word:
            cands = sorted(char_readings.get(ch, []), key=len, reverse=True)
            used = None
            for rd in cands:
                if pystr.startswith(rd, i):
                    used = rd
                    break
            if used is None:
                for sy in syl_sorted:  # 回退:全局贪心
                    if pystr.startswith(sy, i):
                        used = sy
                        break
            if used is None:
                return None
            out.append(used)
            i += len(used)
        return out if i == len(pystr) else None

    table = {}

    def std_pinyin(w):
        """pypinyin 标准普通话读音(带声调,逐字空格)。"""
        return " ".join(lazy_pinyin(w, style=Style.TONE))

    # 1. NTI 词条:切分成功且音节数=字数才收录;
    #    且读音与标准普通话不同才收录——读音相同的词 pinyin-pro 已能正确读,
    #    收进来反而会覆盖 pinyin-pro 的语流变调(一念→yí、不生不滅→bú miè)。
    nti_words = load_nti()
    ok = dropped = redundant = 0
    for key, (simp, trad, py) in nti_words.items():
        n_char = len(key)
        sl = split_word(key, py)
        if sl is None or len(sl) != n_char:
            dropped += 1
            continue
        seq = " ".join(sl)
        if seq == std_pinyin(key):
            redundant += 1
            continue
        table[trad] = seq
        if simp != trad:
            table[simp] = seq
        ok += 1

    # 2. 手工表:优先级最高,直接覆盖(含 NTI 标错 / 特读音)
    manual_added = 0
    for w, py in MANUAL.items():
        # 手工表按空格逐字对齐,校验音节数与字数一致
        parts = py.split()
        if len(parts) != len(w):
            print("警告: 手工词 %s 拼音与字数不符 %s" % (w, py))
            continue
        if w not in table or table[w] != py:
            table[w] = py
            manual_added += 1

    # 3. 去重排序写出
    os.makedirs(APP_DATA, exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(table, f, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_JSON, "rb") as f:
        with open(OUT_JSON + ".gz", "wb") as g:
            g.write(gzip.compress(f.read(), 9))

    sz = os.path.getsize(OUT_JSON) / 1024
    szg = os.path.getsize(OUT_JSON + ".gz") / 1024
    print("=" * 50)
    print("NTI 词: %d 收录 / %d 丢弃(切分失败) / %d 冗余(读音=标准,交 pinyin-pro)" % (ok, dropped, redundant))
    print("手工表: %d 词(覆盖 NTI)" % manual_added)
    print("词表: %d 键, %.0F KB (json) / %.0F KB (gz)" % (len(table), sz, szg))
    print("输出: %s(.gz)" % OUT_JSON)


if __name__ == "__main__":
    build()
