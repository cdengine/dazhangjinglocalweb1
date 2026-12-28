/* 首页:经书列表 / 收藏 / 最近阅读 + 搜索结果显示 */
const List = {
  PAGE: 60,
  view: "all",            // all | fav | recent
  results: null,          // 搜索命中数组(搜索状态)
  shown: 0,
  searchShown: 0,
  initialized: false,     // init() 完成标志(供 applySettings 安全调用 render)

  el: {
    list: () => document.getElementById("book-list"),
    status: () => document.getElementById("list-status"),
    input: () => document.getElementById("search-input"),
    favCount: () => document.getElementById("fav-count"),
  },

  init() {
    const input = this.el.input();
    input.addEventListener("input", () => {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.onQuery(), 250);
      if (input.value.trim()) this.hideHistory();
    });
    input.addEventListener("search", () => this.onQuery());
    input.addEventListener("focus", () => this.renderHistory());
    input.addEventListener("blur", () => {
      setTimeout(() => this.hideHistory(), 150);   // 留时间让点击生效
    });
    document.querySelectorAll("#home-tabs .tab").forEach(t => {
      t.addEventListener("click", () => this.switchTab(t.dataset.tab));
    });
    /* 藏别筛选(默认 T 大正藏,持久化) */
    const sel = document.getElementById("filter-select");
    this.filter = (App.settings.filter || "T");
    sel.value = this.filter;
    sel.addEventListener("change", () => {
      this.filter = sel.value;
      App.settings.filter = this.filter;
      App.saveSettings();
      this.shown = 0;
      /* 搜索进行中:切换藏别按新范围重跑搜索;否则仅重渲染列表
         (Search 是顶层 const,不挂在 window 上,须用 typeof 判断) */
      const q = this.el.input().value.trim();
      if (q && this.view === "all" && typeof Search !== "undefined") this.runSearch(q);
      else this.render();
    });
    this.renderFavCount();
    this.switchTab("all");
    this.initialized = true;
  },

  /* 藏别筛选:仅对「全部」标签生效 */
  passesFilter(b) {
    const f = this.filter || "T";
    const id = b.id;
    switch (f) {
      case "all": return true;
      case "T": return /^T\d/.test(id);        /* T 大正藏(排除 TX 等) */
      case "X": return /^X\d/.test(id);
      case "B": return /^B\d/.test(id);
      case "J": return /^J\d/.test(id);
      case "ZW": return /^ZW/.test(id);
      case "other": return !/^(T\d|X\d|B\d|J\d|ZW)/.test(id);
      default: return true;
    }
  },

  /* 藏别显示名(用于搜索空结果提示) */
  filterLabel() {
    return ({ T: "大正藏", X: "卍續藏", B: "補編", J: "J", ZW: "藏外", other: "其他" })[this.filter] || "";
  },

  /* ───── 搜索历史 ───── */
  panel: () => document.getElementById("history-panel"),

  renderHistory() {
    const panel = this.panel();
    const q = this.el.input().value.trim();
    if (q) { panel.hidden = true; return; }
    const hist = Store.getHistory();
    if (!hist.length) { panel.hidden = true; return; }
    panel.innerHTML = "";
    const title = document.createElement("div");
    title.className = "history-title";
    const tt = document.createElement("span");
    tt.textContent = "搜索记录";
    title.appendChild(tt);
    /* 顶部「清空全部」:打开面板即可见,长列表不必滚到底 */
    const clearTop = document.createElement("button");
    clearTop.className = "history-clear-top";
    clearTop.textContent = "清空全部";
    clearTop.setAttribute("aria-label", "清空搜索记录");
    clearTop.addEventListener("click", ev => {
      ev.stopPropagation();
      Store.clearHistory();
      this.hideHistory();
    });
    title.appendChild(clearTop);
    panel.appendChild(title);
    hist.forEach(qs => {
      const row = document.createElement("div");
      row.className = "history-item";
      const qe = document.createElement("span");
      qe.className = "hq";
      qe.textContent = qs;
      const del = document.createElement("button");
      del.className = "hd";
      del.textContent = "删除";
      del.setAttribute("aria-label", "删除记录");
      del.addEventListener("click", ev => {
        ev.stopPropagation();
        Store.removeHistory(qs);
        this.renderHistory();
      });
      row.appendChild(qe);
      row.appendChild(del);
      row.addEventListener("click", () => {
        this.el.input().value = qs;
        this.hideHistory();
        this.runSearch(qs);
      });
      panel.appendChild(row);
    });
    const clear = document.createElement("button");
    clear.className = "history-clear";
    clear.textContent = "清空搜索记录";
    clear.addEventListener("click", () => {
      Store.clearHistory();
      this.hideHistory();
    });
    panel.appendChild(clear);
    panel.hidden = false;
  },

  hideHistory() { this.panel().hidden = true; },

  switchTab(tab) {
    this.view = tab;
    document.querySelectorAll("#home-tabs .tab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));
    this.results = null;
    this.el.input().value = "";
    this.shown = 0;
    this.render();
  },

  async onQuery() {
    const q = this.el.input().value.trim();
    if (!q) {
      this.results = null;
      this.shown = 0;
      this.render();
      return;
    }
    await this.runSearch(q);
  },

  async runSearch(q) {
    /* 搜索依赖 OpenCC 做查询的繁简变换,首次搜索时加载 */
    if (!window.OpenCC) {
      this.setStatus("正在加载搜索支持…");
      try { await ensureOpenCC(); } catch (e) { this.setStatus("搜索组件加载失败,请刷新重试"); return; }
    }
    this.setStatus("搜索中…");
    try {
      /* 「全部」标签下按当前藏别限定搜索范围(如选 T 只搜大正藏) */
      const pred = this.view === "all" ? b => this.passesFilter(b) : null;
      const res = await Search.run(q, pred);
      this.results = res;
      this.searchShown = 0;
      /* 有结果才写搜索记录(空结果多为拼一半的中间态);增量前缀在 addHistory 内合并 */
      if (res.length) Store.addHistory(q);
      this.render();
    } catch (e) {
      console.error(e);
      this.setStatus("索引加载失败:" + e.message);
    }
  },

  renderFavCount() {
    const n = Object.keys(Store.getFavs()).length;
    this.el.favCount().textContent = n ? n : "";
    const bm = Store.getAllBookmarks().reduce((s, g) => s + g.bms.length, 0);
    const bmEl = document.getElementById("bm-count");
    if (bmEl) bmEl.textContent = bm ? bm : "";
  },

  /* 整体重渲染(返回首页 / 同步拉取后)。
     keepPos:从阅读页返回时消费 saveScroll 存的位置——先补齐分页游标再渲染,
     渲染完成后恢复窗口滚动(阅读页期间 window 滚动已丢失,回来必须还原)。
     注意:render() 的分页是「换页」语义(清空后 slice(shown, shown+PAGE)),
     shown 是已加载总数;恢复须把游标拨回当前页起点,渲染的才是离开时那一页。 */
  refresh(opts) {
    const saved = opts && opts.keepPos ? this.savedPos : null;
    this.savedPos = null;
    const pageStart = n => (n > 0 ? Math.floor((n - 1) / this.PAGE) * this.PAGE : 0);
    if (saved && saved.view === this.view) {
      this.shown = pageStart(saved.shown);
      this.searchShown = pageStart(saved.searchShown);
      this.render();
      window.scrollTo(0, saved.y);
    } else {
      this.shown = 0;
      this.searchShown = 0;
      this.render();
    }
  },

  /* 进入阅读页前记录列表状态(会话级内存变量,刷新页面即失效,不持久化) */
  saveScroll() {
    this.savedPos = {
      y: window.scrollY || window.pageYOffset || 0,
      shown: this.shown,          /* 已加载总数(换页式分页),恢复时换算回当前页 */
      searchShown: this.searchShown,
      view: this.view,            /* 标签变了(如书签跳书)则不恢复 */
    };
  },
  savedPos: null,

  render() {
    this.renderFavCount();
    const list = this.el.list();
    const status = this.el.status();
    list.innerHTML = "";
    Scrubber.update(0);          // 先清零,各分支渲染完再按条目数更新
    this.setStatus("");

    if (this.results) {
      const items = this.results.slice(this.searchShown, this.searchShown + this.PAGE);
      if (!items.length && this.searchShown === 0) {
        let msg = "没有找到相关经书。可尝试更短的关键词或拼音(如 yujia)。";
        if (this.view === "all" && this.filter !== "all")
          msg += "当前仅搜索「" + this.filterLabel() + "」,可切换藏别或选「全部藏别」。";
        this.setStatus(msg);
        return;
      }
      this.searchShown += items.length;
      items.forEach(r => list.appendChild(this.itemEl(r.book, r.hit)));
      if (this.searchShown < this.results.length) this.moreBtn(list, () => { this.render(); });
      else if (this.searchShown >= this.PAGE) this.setStatus("共 " + this.results.length + " 条结果");
      return;
    }

    /* 书签标签:集中显示,按书分组,可折叠/展开 */
    if (this.view === "bm") {
      this.renderBookmarkTab(list);
      return;
    }

    /* 索引未加载时,先加载再渲染 */
    if (!Search.books) {
      this.setStatus("正在加载书目…");
      Search.ensureIndex().then(() => { this.shown = 0; this.render(); })
        .catch(e => this.setStatus("书目加载失败:" + e.message));
      return;
    }

    let books;
    if (this.view === "fav") {
      const favs = Store.getFavs();
      books = Search.books.filter(b => favs[b.id]);
    } else if (this.view === "recent") {
      const recent = Store.getRecent();
      const byId = {};
      Search.books.forEach(b => byId[b.id] = b);
      books = recent
        .filter(r => byId[r.id])
        .map(r => byId[r.id]);
    } else {
      books = Search.books.filter(b => this.passesFilter(b));
    }

    if (!books.length) {
      this.setStatus(this.view === "all" ? "没有找到经书" :
        (this.view === "fav" ? "还没有收藏的经书" : "还没有阅读记录"));
      return;
    }

    /* 分页策略:收藏/最近阅读、或"全部藏别"(近 5000 部)分页;
       按藏别浏览(如默认 T,2457 部)一次全量渲染,无需"加载更多" */
    const paginate = this.view === "fav" || this.view === "recent" || this.filter === "all";
    if (paginate) {
      if (this.view === "recent" && this.shown === 0) list.appendChild(this.recentHead(books.length));
      const items = books.slice(this.shown, this.shown + this.PAGE);
      this.shown += items.length;
      items.forEach(b => {
        const item = this.itemEl(b, null);
        if (this.view === "recent") this.recentDelBtn(item, b.id);
        list.appendChild(item);
      });
      if (this.shown < books.length) this.moreBtn(list, () => { this.render(); });
    } else {
      books.forEach(b => list.appendChild(this.itemEl(b, null)));
      this.setStatus("共 " + books.length + " 部");
    }
    Scrubber.update(list.querySelectorAll(".book-item").length);
  },

  /* ───── 书签集中管理 ───── */
  renderBookmarkTab(list) {
    if (!Search.books) {
      this.setStatus("正在加载书目…");
      Search.ensureIndex().then(() => { this.shown = 0; this.render(); })
        .catch(e => this.setStatus("书目加载失败:" + e.message));
      return;
    }
    const byId = {};
    Search.books.forEach(b => byId[b.id] = b);
    const groups = Store.getAllBookmarks().filter(g => byId[g.book]);
    if (!groups.length) {
      this.setStatus("还没有书签。阅读时点底部「书签」按钮添加。");
      return;
    }
    const total = groups.reduce((n, g) => n + g.bms.length, 0);
    this.setStatus("共 " + total + " 个书签(点击书名展开/折叠)");
    groups.forEach(g => list.appendChild(this.bmGroupEl(byId[g.book], g.bms)));
  },

  bmGroupEl(book, bms) {
    const box = document.createElement("div");
    box.className = "bm-group";

    const head = document.createElement("div");
    head.className = "bm-group-head";
    const chev = document.createElement("span");
    chev.className = "bm-chev";
    chev.textContent = "▸";
    const gt = document.createElement("span");
    gt.className = "bm-gtitle";
    gt.textContent = book.id + "　" + disp(book.title || "");
    const gc = document.createElement("span");
    gc.className = "bm-gcount";
    gc.textContent = bms.length + " 个";
    head.appendChild(chev);
    head.appendChild(gt);
    head.appendChild(gc);

    const body = document.createElement("div");
    body.className = "bm-group-body";
    body.hidden = true;                       // 默认折叠
    /* 按位置顺序(卷号 → 进度比例)排列;保留原始存储索引供删除 */
    const sorted = bms.map((bm, idx) => ({ bm, idx }))
      .sort((a, b) => (a.bm.j - b.bm.j) || ((a.bm.ratio || 0) - (b.bm.ratio || 0)));
    sorted.forEach(({ bm, idx }) => {
      const it = document.createElement("div");
      it.className = "bm-gitem";
      const pct = Math.round((bm.ratio || 0) * 100);
      const b = document.createElement("b");
      b.textContent = disp(bm.title || "第 " + bm.j + " 卷");
      const meta = document.createElement("span");
      meta.className = "bm-meta";
      meta.textContent = "第 " + bm.j + " 卷 · " + pct + "% · " +
        new Date(bm.date).toLocaleString();
      const del = document.createElement("button");
      del.className = "bm-del";
      del.textContent = "删除";
      del.addEventListener("click", ev => {
        ev.stopPropagation();
        Store.removeBookmark(book.id, idx);
        this.render();                       /* 重渲染书签 tab */
      });
      it.appendChild(b);
      it.appendChild(meta);
      it.appendChild(del);
      it.addEventListener("click", () => {
        Reader.pendingJump = { j: bm.j, ratio: bm.ratio || 0 };
        location.hash = "#/read/" + book.id;
      });
      body.appendChild(it);
    });

    head.addEventListener("click", () => {
      body.hidden = !body.hidden;
      chev.textContent = body.hidden ? "▸" : "▾";
    });
    box.appendChild(head);
    box.appendChild(body);
    return box;
  },

  moreBtn(list, cb) {
    const b = document.createElement("button");
    b.id = "load-more";
    b.textContent = "加载更多";
    b.addEventListener("click", cb);
    list.appendChild(b);
  },

  setStatus(t) {
    const el = this.el.status();
    el.textContent = t || "";
  },

  /* 渲染一个条目。hit: 搜索命中信息(用于高亮) */
  itemEl(book, hit) {
    const el = document.createElement("div");
    el.className = "book-item";

    const main = document.createElement("div");
    main.className = "book-main";

    const title = document.createElement("div");
    title.className = "book-title";
    let t = disp(book.title || book.id);
    if (hit && hit.field === "title") t = hlHit(t, hit);
    title.innerHTML = t || "　";

    const meta = document.createElement("div");
    meta.className = "book-meta";
    let m = book.id + " · " + (book.juan || "?") + " 卷";
    if (book.author) m += " · " + disp(book.author);
    if (hit && hit.field === "author") {
      const a = disp(book.author || "");
      m = book.id + " · " + (book.juan || "?") + " 卷 · " + hlHit(a, hit);
    }
    meta.innerHTML = m;
    main.appendChild(title);
    main.appendChild(meta);

    if (hit && hit.field === "chapter" && hit.ch) {
      const ch = document.createElement("div");
      ch.className = "book-ch";
      ch.innerHTML = "章节: " + hlHit(disp(hit.ch), hit);
      main.appendChild(ch);
    } else if (book.chapters && book.chapters.length && !hit) {
      const ch = document.createElement("div");
      ch.className = "book-ch";
      ch.textContent = "章节: " + disp(book.chapters[0].t) + (book.chapters.length > 1 ? " …" : "");
      main.appendChild(ch);
    }

    el.appendChild(main);

    const star = document.createElement("button");
    star.className = "star-btn" + (Store.isFav(book.id) ? " on" : "");
    star.textContent = Store.isFav(book.id) ? "★" : "☆";
    star.setAttribute("aria-label", "收藏");
    star.addEventListener("click", ev => {
      ev.stopPropagation();
      const on = Store.toggleFav(book.id);
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
      this.renderFavCount();
      if (this.view === "fav" && !on) this.render();
    });
    el.appendChild(star);

    el.addEventListener("click", () => { location.hash = "#/read/" + book.id; });
    return el;
  },

  /* 最近阅读列表头:标题 + 清空全部(清 recent 列表,不影响 pos 进度) */
  recentHead(count) {
    const head = document.createElement("div");
    head.className = "recent-head";
    const title = document.createElement("span");
    title.className = "recent-title";
    title.textContent = "最近阅读 · " + count + " 本";
    const clear = document.createElement("button");
    clear.className = "recent-clear";
    clear.textContent = "清空全部";
    clear.setAttribute("aria-label", "清空最近阅读");
    clear.addEventListener("click", () => {
      Store.clearRecent();
      this.shown = 0;
      this.render();
    });
    head.appendChild(title);
    head.appendChild(clear);
    return head;
  },

  /* 最近阅读条目删除按钮:仅移除 recent 列表,保留 pos 进度(下次打开仍恢复位置) */
  recentDelBtn(item, id) {
    const del = document.createElement("button");
    del.className = "recent-del";
    del.textContent = "删除";
    del.setAttribute("aria-label", "从最近阅读删除");
    del.addEventListener("click", ev => {
      ev.stopPropagation();
      Store.removeRecent(id);
      this.shown = 0;
      this.render();
    });
    item.appendChild(del);
  }
};

/* 按当前显示模式转换文本(简体模式且 OpenCC 已加载时) */
function disp(t) {
  return (App.settings.han === "简" && window.OpenCC) ? t2s(t) : t;
}

/* 在已转换的展示文本中定位查询串并高亮 */
function hlByQuery(text, q) {
  if (!q) return esc(text);
  const nq = disp(q);
  const p = text.indexOf(nq);
  return p >= 0 ? hlWrap(text, p, nq.length) : esc(text);
}

/* 命中高亮统一入口:拼音命中(py)按字符下标高亮,普通命中按查询串定位。
   繁简转换按字 1:1,拼音返回的下标(disp 前的原文)在显示文本中仍有效。 */
function hlHit(text, hit) {
  if (hit.py) return hlWrap(text, hit.pos, hit.len);
  return hlByQuery(text, hit.q);
}

function esc(s) {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* 高亮命中片段(转义后包 <mark>) */
function hlWrap(text, pos, len) {
  const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return esc(text.slice(0, pos)) + "<mark>" + esc(text.slice(pos, pos + len)) + "</mark>" + esc(text.slice(pos + len));
}
