/* 搜索:懒加载索引(服务端 gzip),对查询做繁简双向变换后部分匹配;
   纯字母查询视为拼音(如 yujia → 瑜伽),按无调多音匹配经名/作者;支持藏别谓词过滤 */
const Search = {
  books: null,        // 索引 {id, ce, juan, title, author, folder, chapters[]}
  promise: null,

  ensureIndex() {
    if (this.books) return Promise.resolve(this.books);
    if (!this.promise) {
      this.promise = fetch("data/index_" + CBETA_RELEASE.name + ".json")
        .then(r => {
          if (!r.ok) throw new Error("索引加载失败 HTTP " + r.status);
          return r.json();
        })
        .then(data => { this.books = data.books; return this.books; })
        .catch(err => { this.promise = null; throw err; });
    }
    return this.promise;
  },

  normalize(s) {
    return (s || "").normalize("NFKC")
      .replace(/[\s　·．.、,，。;；:：()（）'"“”‘’「」『』《》\[\]【】\-–—]/g, "")
      .toLowerCase();
  },

  /* pred: 可选谓词,限定搜索范围(如当前藏别),对全部查询生效 */
  async run(query, pred) {
    const q = this.normalize(query);
    if (!q) return [];
    const books = await this.ensureIndex();
    const pool = pred ? books.filter(pred) : books;

    /* 拼音模式:纯字母(≥2)查询,加载 pinyin-pro 后按拼音匹配经名/作者。
       开关:settings.pySearch 关拼音搜索;settings.pyFuzzy 关模糊折叠与未输完半命中 */
    const settings = (typeof App !== "undefined" && App.settings) || {};
    const pyMode = q.length >= 2 && /^[a-z]+$/.test(q) && settings.pySearch !== false;
    if (pyMode) {
      try { await loadPinyinPro(); } catch (e) { /* 库加载失败:退化为普通匹配(经号仍可命中) */ }
    }
    const py = pyMode && window.pinyinPro;
    const fuzzy = py && settings.pyFuzzy !== false;

    /* 繁简变体:查询为简体时转成繁体再匹配(索引是繁体) */
    const variants = [q];
    if (window.OpenCC) {
      try {
        const t = s2t(q);
        if (t && t !== q) variants.push(t);
      } catch (e) {}
    }

    const results = [];
    for (const b of pool) {
      let hit = scoreBook(b, variants);
      if (py) {
        /* 精确 / 模糊 / 末尾半命中 同轮计算,靠分数排序:精确 −0,模糊 −10,半命中 −8(叠加 −18);
           「模糊拼音」关闭时只保留精确全音节一轮 */
        let ph = scoreBookPy(b, q, false, false);
        if (fuzzy) {
          const fh = scoreBookPy(b, q, true, false);
          if (fh && (!ph || fh.score > ph.score)) ph = fh;
          const rh = scoreBookPy(b, q, false, true);
          if (rh && (!ph || rh.score > ph.score)) ph = rh;
          const xf = scoreBookPy(b, q, true, true);
          if (xf && (!ph || xf.score > ph.score)) ph = xf;
        }
        if (ph && (!hit || ph.score > hit.score)) hit = ph;
      }
      if (hit) results.push(hit);
    }
    results.sort((a, b) => b.score - a.score || (a.book.id < b.book.id ? -1 : 1));
    return results;
  }
};

/* 顺序子序列匹配:查询字符按顺序(允许间隔)出现在目标中。如"法华"→"妙法蓮華經" */
function isSubseq(target, q) {
  let ti = 0;
  for (let i = 0; i < q.length; i++) {
    ti = target.indexOf(q[i], ti);
    if (ti < 0) return false;
    ti++;
  }
  return true;
}

/* 对单本书打分。返回最高分的命中点或 null。 */
function scoreBook(b, variants) {
  const title = b.title;
  const author = b.author;
  let best = null;

  for (const q of variants) {
    /* 经号 */
    const id = b.id.toLowerCase();
    if (q.length >= 2) {
      if (id === q) return { book: b, score: 110, hit: { field: "id", pos: 0, len: id.length, q } };
      if (id.startsWith(q)) {
        if (!best || best.score < 100) best = { book: b, score: 100, hit: { field: "id", pos: 0, len: q.length, q } };
      } else if (id.includes(q)) {
        if (!best || best.score < 60) best = { book: b, score: 60, hit: { field: "id", pos: id.indexOf(q), len: q.length, q } };
      }
    }

    /* 经名 */
    if (title) {
      if (title === q && (!best || best.score < 95))
        best = { book: b, score: 95, hit: { field: "title", pos: 0, len: q.length, q } };
      else if (title.startsWith(q) && (!best || best.score < 75))
        best = { book: b, score: 75, hit: { field: "title", pos: 0, len: q.length, q } };
      else if (title.includes(q) && (!best || best.score < 50))
        best = { book: b, score: 50, hit: { field: "title", pos: title.indexOf(q), len: q.length, q } };
    }

    /* 作者 */
    if (author && author.includes(q) && (!best || best.score < 30))
      best = { book: b, score: 30, hit: { field: "author", pos: author.indexOf(q), len: q.length, q } };

    /* 章节名:取第一个命中,得分 20+ */
    if (b.chapters && b.chapters.length && q.length >= 2) {
      for (const c of b.chapters) {
        if (c.t && c.t.includes(q) && (!best || best.score < 20)) {
          best = { book: b, score: 20, hit: { field: "chapter", pos: c.t.indexOf(q), len: q.length, ch: c.t, q } };
          break;
        }
      }
    }

    /* 顺序子序列(部分+部分):经名 30 / 作者 15 / 章节 10,低于连续包含 */
    if (q.length >= 2) {
      if (title && isSubseq(title, q) && (!best || best.score < 30)) {
        best = { book: b, score: 30, hit: { field: "title", pos: title.indexOf(q[0]), len: q.length, q, subseq: true } };
      }
      if (author && isSubseq(author, q) && (!best || best.score < 15)) {
        best = { book: b, score: 15, hit: { field: "author", pos: author.indexOf(q[0]), len: q.length, q, subseq: true } };
      }
      if (b.chapters && b.chapters.length && (!best || best.score < 10)) {
        for (const c of b.chapters) {
          if (c.t && isSubseq(c.t, q)) {
            best = { book: b, score: 10, hit: { field: "chapter", pos: c.t.indexOf(q[0]), len: q.length, ch: c.t, q, subseq: true } };
            break;
          }
        }
      }
    }
  }
  return best;
}

/* ───────────────── 拼音搜索 ─────────────────
   纯字母查询(如 yujia)按拼音匹配经名/作者:
   逐字取「无调多音」读音(伽→jia/qie/ga、長→chang/zhang,兼容一字符多读),
   查询串允许在任意字边界对齐(如 xian 可匹配 xi+an 跨字);
   同时做「模糊折叠」(zh/ch/sh→z/c/s、ng→n,查询与读音同折叠):
   不分平翘舌/前后鼻音的人输入 si 也命中 shi(an/ang 同理),精确命中排前;
   同轮还允许「末尾半命中」——查询串是末字读音的前缀,
   未输完也能匹配(yuj / yuji → 瑜伽)。四类命中同池打分排序。
   章节拼音不匹配(30 万条全量转换太慢),只匹配经名/作者。 */

/* 模糊折叠:zh/ch/sh→z/c/s(不分平翘舌),ng→n(不分前后鼻音)。
   拼音里 zh/ch/sh 只出现在音节头、ng 只出现在音节尾,对单字音节整体替换不误伤;
   查询串同样折叠后比对 → si↔shi、san↔shan 双向模糊。 */
function pyFold(s) { return s.replace(/zh/g, "z").replace(/ch/g, "c").replace(/sh/g, "s").replace(/ng/g, "n"); }

/* 打分:整名 90 / 前缀 70 / 包含 45 / 作者 28;模糊命中 −10,半命中 −8 */
const PY_PEN_FUZZY = 10, PY_PEN_PARTIAL = 8;

/* 读音音节归一:去声调符号;ü 展开为 u/v 两种写法(lü→lu+lv,兼容「律」输入 lv 或 lu) */
function pySyllVariants(raw) {
  let s = String(raw).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!/^[a-zü]+$/.test(s)) return [];
  if (s.indexOf("ü") < 0) return [s];
  const a = s.replace(/ü/g, "u"), b = s.replace(/ü/g, "v");
  return b === a ? [a] : [a, b];
}

/* 单字 → {r:[规范读音], f:[折叠形]}(全局缓存;多读保留;无声母/数字标点为空数组=透明) */
const _pyCharCache = new Map();
function pyCharReadings(ch) {
  let v = _pyCharCache.get(ch);
  if (v !== undefined) return v;
  const r = [];
  let arr = null;
  try { arr = pinyinPro.pinyin(ch, { toneType: "none", type: "array", multiple: true }); } catch (e) {}
  if (arr) for (const x of arr) for (const s of pySyllVariants(x)) if (r.indexOf(s) < 0) r.push(s);
  if (!r.length) {
    /* pinyin-pro 不认识的字返回原字;查生僻字读音表(带声调)去调兜底 */
    const rare = window.CBETA_RARE_PINYIN && window.CBETA_RARE_PINYIN[ch];
    if (rare) for (const part of String(rare).split(" ")) for (const s of pySyllVariants(part)) if (r.indexOf(s) < 0) r.push(s);
  }
  const f = [];
  for (const s of r) { const z = pyFold(s); if (f.indexOf(z) < 0) f.push(z); }
  v = { r, f };
  _pyCharCache.set(ch, v);
  return v;
}

/* 字符串 → 每字读音数组(结果缓存到书对象 b._pyTitle / b._pyAuthor) */
function pyStrReadings(str) {
  const out = [];
  if (str) for (const ch of str) out.push(pyCharReadings(ch));
  return out;
}

/* 从 reads[ci] 起尝试消费 q[qi..];成功返回 {ei, exact},失败 null。
   useFuzzy:用折叠形 f 比对(查询须同折叠);false 用规范读音 r。
   空读音(标点/数字)透明跳过;一个字多个读音逐个回溯尝试。
   allowPartial:查询串末尾允许「半命中」——余串是某字读音的真前缀
   (yuj / yuji → 瑜伽),此类命中 exact=false,打分更低。 */
function pyConsume(reads, ci, q, qi, useFuzzy, allowPartial) {
  if (qi === q.length) return { ei: ci, exact: true };
  if (ci >= reads.length) return null;
  const rd = reads[ci];
  const rs = useFuzzy ? rd.f : rd.r;
  if (!rs.length) return pyConsume(reads, ci + 1, q, qi, useFuzzy, allowPartial);
  for (let k = 0; k < rs.length; k++) {
    const r = rs[k];
    if (q.startsWith(r, qi)) {
      const e = pyConsume(reads, ci + 1, q, qi + r.length, useFuzzy, allowPartial);
      if (e) return e;
    }
  }
  if (allowPartial) {
    const rem = q.slice(qi);
    for (let k = 0; k < rs.length; k++) {
      const r = rs[k];
      if (r.length > rem.length && r.startsWith(rem)) return { ei: ci + 1, exact: false };
    }
  }
  return null;
}

/* 在 reads 中找 q 的最早匹配,返回 {si, ei, exact} 或 null */
function pyMatch(reads, q, useFuzzy, allowPartial) {
  for (let si = 0; si < reads.length; si++) {
    const e = pyConsume(reads, si, q, 0, useFuzzy, allowPartial);
    if (e) return { si, ei: e.ei, exact: e.exact };
  }
  return null;
}

/* 经名命中打分(整名 90 / 前缀 70 / 包含 45;模糊 −10,半命中 −8);章节不做 */
function pyTitleHit(b, q, m, useFuzzy) {
  const reads = b._pyTitle;
  let first = -1, last = -1;
  for (let i = 0; i < reads.length; i++) if (reads[i].r.length) { if (first < 0) first = i; last = i; }
  const whole = m.exact && first >= 0 && m.si <= first && m.ei > last;
  let score = whole ? 90 : (m.si === 0 ? 70 : 45);
  if (!m.exact) score -= PY_PEN_PARTIAL;
  if (useFuzzy) score -= PY_PEN_FUZZY;
  return { book: b, score, hit: { field: "title", pos: m.si, len: m.ei - m.si, q, py: true, fuzzy: !!useFuzzy, partial: !m.exact } };
}

/* 单本书拼音打分:经名优先于作者;查询按 useFuzzy 决定是否折叠 */
function scoreBookPy(b, q, useFuzzy, allowPartial) {
  const qf = useFuzzy ? pyFold(q) : q;
  const t = (b._pyTitle = b._pyTitle || pyStrReadings(b.title));
  const a = b.author ? (b._pyAuthor = b._pyAuthor || pyStrReadings(b.author)) : null;

  const tm = pyMatch(t, qf, useFuzzy, !!allowPartial);
  if (tm) return pyTitleHit(b, q, tm, useFuzzy);
  if (a) {
    const am = pyMatch(a, qf, useFuzzy, !!allowPartial);
    if (am) {
      const score = 28 - (am.exact ? 0 : PY_PEN_PARTIAL) - (useFuzzy ? PY_PEN_FUZZY : 0);
      return { book: b, score, hit: { field: "author", pos: am.si, len: am.ei - am.si, q, py: true, fuzzy: !!useFuzzy, partial: !am.exact } };
    }
  }
  return null;
}
