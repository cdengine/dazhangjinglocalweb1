/* localStorage 持久化:设置 / 收藏 / 书签 / 高亮 / 阅读进度 */
const Store = {
  P: "cbeta.",
  get(k, def) {
    try {
      const v = localStorage.getItem(this.P + k);
      return v === null ? def : JSON.parse(v);
    } catch (e) { return def; }
  },
  set(k, v) {
    try { localStorage.setItem(this.P + k, JSON.stringify(v)); } catch (e) {}
    /* 跨设备同步:写入即标记脏键(由 Sync 去抖推送;拉取应用时 applying=true 跳过) */
    if (typeof Sync !== "undefined") Sync.markDirty(k);
  },

  /* 设置 {han, font, pinyinFont, pinyin, theme, fs, lh, filter, verseColor, sync, customColors}
     font: 正文字体 serif(宋体,缺省)/sans(黑体)/kai(楷体)/fang(仿宋)
     pinyinFont: 拼音字体 sans(西文无衬线,缺省)/serif(西文衬线)/follow(跟随正文) */
  getSettings() {
    return this.get("settings", { han: "繁", font: "serif", pinyinFont: "sans", pinyin: "off", theme: "sepia", fs: 20, lh: 19, filter: "T", verseColor: true, pySearch: true, pyFuzzy: true, customColors: null });
  },
  setSettings(s) { this.set("settings", s); },

  /* 搜索历史(最近在前,去重,上限 20)。
     增量输入收敛:若最新一条是新查询的「真前缀」(yu→yuj→yuji→yujia 逐字停顿),
     用新词替换旧条,只留最终词;是否记录由调用方按「搜到结果」决定(list.js runSearch),
     空结果多半是拼一半的中间态,不记录。 */
  getHistory() { return this.get("history", []); },
  addHistory(q) {
    if (!q) return;
    let arr = this.getHistory().filter(x => x !== q);
    if (arr.length && arr[0] && q.startsWith(arr[0])) arr.shift();
    arr.unshift(q);
    this.set("history", arr.slice(0, 20));
  },
  removeHistory(q) {
    this.set("history", this.getHistory().filter(x => x !== q));
  },
  clearHistory() { this.set("history", []); },

  /* 词典查词历史(最近查询,去重置顶,不限条数;随同步推送) */
  getDictHistory() { return this.get("dictHistory", []); },
  addDictHistory(w) {
    if (!w) return;
    const arr = this.getDictHistory().filter(x => x !== w);
    arr.unshift(w);
    this.set("dictHistory", arr);
  },
  removeDictHistory(w) {
    this.set("dictHistory", this.getDictHistory().filter(x => x !== w));
  },
  clearDictHistory() { this.set("dictHistory", []); },

  /* 收藏 {经号: 时间戳} */
  getFavs() { return this.get("favs", {}); },
  isFav(id) { return Object.prototype.hasOwnProperty.call(this.getFavs(), id); },
  toggleFav(id) {
    const f = this.getFavs();
    if (f[id]) delete f[id];
    else f[id] = Date.now();
    this.set("favs", f);
    return f[id] ? true : false;
  },

  /* 书签 {经号: [{j, ratio, title, date}]} */
  /* 同卷 + 进度差 <1% 视为同一位置(去重标准),避免重复/测试污染产生重复条目。
     注意:不能用 Math.round(ratio*100) 量化比较——0.5 与 0.505 量化后为 50/51 会被误判为不同。 */
  bmSame(a, b) { return a.j === b.j && Math.abs((a.ratio || 0) - (b.ratio || 0)) < 0.01; },
  getBookmarks(id) {
    const arr = this.get("bms." + id, []);
    if (arr.length < 2) return arr;
    /* 自愈去重:同位置保留 date 较新的一条,有变化才写回(避免无谓的同步推送) */
    const out = [];
    let changed = false;
    for (const bm of arr) {
      const i = out.findIndex(x => this.bmSame(x, bm));
      if (i >= 0) {
        if (bm.date > out[i].date) out[i] = bm;   /* 保留较新 */
        changed = true;
      } else out.push(bm);
    }
    if (changed) this.set("bms." + id, out);
    return out;
  },
  /* 全部书签(跨书),返回 [{book: 经号, bms: [...]}] 按经号排序 */
  getAllBookmarks() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf("cbeta.bms.") === 0) {
          const id = k.slice("cbeta.bms.".length);
          const arr = this.getBookmarks(id);
          if (arr.length) out.push({ book: id, bms: arr });
        }
      }
    } catch (e) {}
    return out.sort((a, b) => (a.book < b.book ? -1 : 1));
  },
  /* 返回 "dup" 表示同位置已存在(更新为最新),否则新增 */
  addBookmark(id, bm) {
    const arr = this.getBookmarks(id);
    const i = arr.findIndex(x => this.bmSame(x, bm));
    if (i >= 0) {
      arr[i].title = bm.title;
      arr[i].date = bm.date;
      this.set("bms." + id, arr);
      return "dup";
    }
    arr.unshift(bm);
    if (arr.length > 200) arr.length = 200;
    this.set("bms." + id, arr);
    return "added";
  },
  removeBookmark(id, idx) {
    const arr = this.getBookmarks(id);
    arr.splice(idx, 1);
    this.set("bms." + id, arr);
  },

  /* 高亮 [{uid, book, j, s, e, text, color, date}] */
  getHighlights() { return this.get("hls", []); },
  addHighlight(h) {
    const arr = this.getHighlights();
    arr.push(h);
    this.set("hls", arr);
  },
  removeHighlight(uid) {
    this.set("hls", this.getHighlights().filter(h => h.uid !== uid));
  },
  highlightsOfBook(id) { return this.getHighlights().filter(h => h.book === id); },

  /* 阅读进度 {经号: {j, ratio, t}} */
  getPos(id) { return this.get("pos." + id, null); },
  setPos(id, p) {
    this.set("pos." + id, p);
    /* 进度更新 = 最近阅读;recent 独立于 pos,"删除最近阅读"不影响进度恢复 */
    this.touchRecent(id, p && p.t);
  },

  /* 最近阅读 [{id, t}] 最多 50:独立列表,删除只清列表,不动 pos 进度。
     旧数据迁移:首次(无 recent 键)从 pos.<书> 按打开时间倒序生成。 */
  getRecent() {
    let rec = this.get("recent", null);
    if (!Array.isArray(rec)) {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf("cbeta.pos.") === 0) {
            const p = JSON.parse(localStorage.getItem(k));
            if (p && p.t) out.push({ id: k.slice("cbeta.pos.".length), t: p.t });
          }
        }
      } catch (e) {}
      out.sort((a, b) => b.t - a.t);
      rec = out.slice(0, 50);
      this.set("recent", rec);
    }
    return rec.slice().sort((a, b) => b.t - a.t);
  },
  touchRecent(id, t) {
    const rec = this.get("recent", []).filter(r => r.id !== id);
    rec.unshift({ id, t: t || Date.now() });
    this.set("recent", rec.slice(0, 50));
  },
  removeRecent(id) {
    this.set("recent", this.get("recent", []).filter(r => r.id !== id));
  },
  clearRecent() { this.set("recent", []); }
};

function uid() {
  return (crypto && crypto.randomUUID) ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
