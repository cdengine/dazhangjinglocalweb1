/* 注音:懒加载 pinyin-pro;生僻字模式用构建脚本生成的常用字表(CBETA_COMMON)判断 */
let _ppProm = null;

/* ── 佛典多音字词典 ──────────────────────────────
   pinyin-pro 默认词典基于现代汉语,对佛典音译词的多音字常取错读音
   (如"般若"读 bān ruò、"南無"读 nán wú、"伽藍"读 jiā lán、"長者"读 cháng zhě)。
   用 customPinyin 注册词级正确读音覆盖;仅对命中整词生效,不影响其它语境。 */
const BUDDHIST_PINYIN = {
  /* 音译核心词:伽 / 闍 / 般若 / 南無 等 */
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
  /* 教法名相:乘(shèng 车辆义) / 藏(zàng) / 供(gòng) / 偈(jì) */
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
  /* 佛号 / 人名 / 国名:舍(shè) / 难(nán) / 给(jǐ) */
  "舍利": "shè lì",
  "舍利弗": "shè lì fú",
  "舍衛": "shè wèi",
  "舍衛國": "shè wèi guó",
  "阿難": "ā nán",
  "阿難陀": "ā nán tuó",
  /* 阿那律 Aniruddha 的音译字:「㝹」读 nóu、"駄"读 tuó,pinyin-pro 默认词典缺字 */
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
  /* 音译词:刹(chà) / 呗(bài) / 率(shuài) / 华=花(huā) */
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
  /* 寺院 / 幢幡 / 伎乐:幢(chuáng) / 乐(yuè) / 观(guān) */
  "寶幢": "bǎo chuáng",
  "法幢": "fǎ chuáng",
  "幢幡": "chuáng fān",
  "精舍": "jīng shè",
  "伎樂": "jì yuè",
  "觀世音": "guān shì yīn",
  "觀自在": "guān zì zài",
  /* 通用多音字词(佛典高频出现,默认词典易取错) */
  "銀行": "yín háng",
  "增長": "zēng zhǎng",
  "重慶": "chóng qìng",
};

/* 仅加载 pinyin-pro 脚本并注册佛典读音覆盖(不加载读音表/词表,供拼音搜索用) */
function loadPinyinPro() {
  if (!_ppProm) {
    _ppProm = loadScript("js/vendor/pinyin-pro.js")
      .then(() => {
        if (window.pinyinPro && typeof window.pinyinPro.customPinyin === "function") {
          try { window.pinyinPro.customPinyin(BUDDHIST_PINYIN); } catch (e) {}
        }
      })
      .catch(err => { _ppProm = null; throw err; });
  }
  return _ppProm;
}

function ensurePinyin() {
  return loadPinyinPro().then(() => Promise.all([loadRarePinyin(), loadBuddhistTerms()]));
}

/* 佛经生僻字读音表(tools/build_pinyin.py 生成):Unihan + CBETA gaiji + 手工语境表。
   pinyin-pro 对不认识的字返回原字本身,此处查表兜底;表懒加载(gz 由服务器解压)。 */
let _rareProm = null;
function loadRarePinyin() {
  if (window.CBETA_RARE_PINYIN) return Promise.resolve();
  if (!_rareProm) {
    _rareProm = fetch(appBase() + "data/rare_pinyin.json")
      .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(d => { window.CBETA_RARE_PINYIN = d; })
      .catch(e => { _rareProm = null; /* 表加载失败静默降级:生僻字不注音 */ });
  }
  return _rareProm;
}

/* 佛经词级读音表(tools/build_buddhist_terms.py 生成):NTI 佛经词汇 + 手工 BUDDHIST_PINYIN。
   词表覆盖"词级多音字语境"(般若 bō rě、南無 nā mó、伽藍 qié lán…),是 pinyin-pro
   默认现代词典给不出的佛经读音。懒加载,整词匹配注音,未命中退回 pinyin-pro 逐字。 */
let _termsProm = null;
function loadBuddhistTerms() {
  if (window.CBETA_BUDDHIST_TERMS) return Promise.resolve();
  if (!_termsProm) {
    _termsProm = fetch(appBase() + "data/buddhist_terms.json")
      .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(d => { window.CBETA_BUDDHIST_TERMS = d; })
      .catch(e => { _termsProm = null; /* 词表加载失败静默降级:pinyin-pro 逐字注音 */ });
  }
  return _termsProm;
}

/* 对汉字 run 做词表最长匹配:返回长度=run.length 的数组,元素为词表逐字拼音或 null。
   贪心取最长词(2..10 字),命中整词则整词覆盖,未命中位置置 null 交给 pinyin-pro。 */
function matchTerms(run, dict) {
  const out = new Array(run.length).fill(null);
  if (!dict) return out;
  let i = 0;
  while (i < run.length) {
    let hit = null, end = -1;
    for (let L = Math.min(10, run.length - i); L >= 2; L--) {
      const w = run.substr(i, L);
      if (Object.prototype.hasOwnProperty.call(dict, w)) {
        const parts = dict[w].split(" ");
        if (parts.length === L) { hit = parts; end = i + L; break; }
      }
    }
    if (hit && end > i) {
      for (let k = i; k < end; k++) out[k] = hit[k - i];
      i = end;
    } else i++;
  }
  return out;
}

const HAN_RE = /[㐀-鿿豈-﫿]/;
const RUN_RE = /[㐀-鿿豈-﫿]+/g;

/* 给 root 内所有汉字加 <ruby> 注音。mode: 'all' 全部 | 'rare' 仅生僻字 */
function annotate(root, mode) {
  if (!window.pinyinPro) return;
  const common = window.CBETA_COMMON || "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(node => annotateNode(node, mode, common));
}

function annotateNode(node, mode, common) {
  const txt = node.data;
  if (!HAN_RE.test(txt)) return;
  const frag = document.createDocumentFragment();
  let last = 0;
  RUN_RE.lastIndex = 0;
  let m;
  while ((m = RUN_RE.exec(txt)) !== null) {
    if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
    const run = m[0];
    let arr = null;
    /* 注:match() 在本版本 dist 中有 bug,改用 pinyin()(逐字注音) */
    try { arr = pinyinPro.pinyin(run, { toneType: "symbol", type: "array" }); } catch (e) {}
    /* 词表整词匹配:佛经词级读音(般若/南無/伽藍…)优先于 pinyin-pro 逐字 */
    const termPys = matchTerms(run, window.CBETA_BUDDHIST_TERMS);
    for (let i = 0; i < run.length; i++) {
      const ch = run[i];
      if (mode === "all" || common.indexOf(ch) === -1) {
        const rb = document.createElement("ruby");
        rb.appendChild(document.createTextNode(ch));
        /* 优先级:词表整词 > pinyin-pro 逐字;pinyin-pro 不认识的字返回原字本身
           (如 㝹→"㝹"),此时查佛经用字读音表(CBETA_RARE_PINYIN)兜底,避免 <rt> 显示原字。 */
        let py = (termPys && termPys[i]) || (arr && arr[i]) || "";
        if (!py || py === ch) {
          py = (window.CBETA_RARE_PINYIN && window.CBETA_RARE_PINYIN[ch]) || "";
        }
        if (py) {
          const rt = document.createElement("rt");
          rt.textContent = py;
          rb.appendChild(rt);
        }
        frag.appendChild(rb);
      } else {
        frag.appendChild(document.createTextNode(ch));
      }
    }
    last = m.index + run.length;
  }
  if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
  if (frag.childNodes.length) node.parentNode.replaceChild(frag, node);
}
