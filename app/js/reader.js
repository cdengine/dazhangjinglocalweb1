/* 阅读器:JSZip 解包 EPUB,渲染卷正文,目录/书签/高亮/进度 */
const Reader = {
  book: null,            // 索引条目
  zip: null,
  meta: { title: "", creator: "" },
  juans: [],             // [{n, path}] 按卷号排序
  chapters: [],          // [{t, j, a}] 来自 toc.ncx
  cur: 0,                // 当前卷号
  raw: new Map(),        // path -> 原始(繁体)HTML
  conv: new Map(),       // path -> {key:'s'|'t', html}
  session: 0,
  pendingRatio: 0,
  pendingJump: null,     // 书签跳转:open 完成后跳到 {j, ratio}
  currMark: null,        // 当前选中的高亮标记(删除用)
  blobUrls: new Map(),   // zip 内图片路径 -> object URL(渲染缓存,close 时回收)

  elContent: () => document.getElementById("r-content"),
  elLoading: () => document.getElementById("r-loading"),
  elTitle: () => document.getElementById("r-title"),
  elSub: () => document.getElementById("r-sub"),
  elStar: () => document.getElementById("r-star"),
  elSelect: () => document.getElementById("r-juan-select"),
  elPrev: () => document.getElementById("r-prev"),
  elNext: () => document.getElementById("r-next"),
  elHan: () => document.getElementById("r-han"),
  elPinyin: () => document.getElementById("r-pinyin"),
  elDrawer: () => document.getElementById("drawer"),
  elDrawerMask: () => document.getElementById("drawer-mask"),
  elDrawerList: () => document.getElementById("drawer-list"),
  elDrawerTitle: () => document.getElementById("drawer-title"),

  /* ───── 打开一本书 ───── */
  async open(id) {
    this.close();
    const sess = ++this.session;
    this.showLoading("加载中…");
    try {
      const books = await Search.ensureIndex();
      if (sess !== this.session) return;
      const book = books.find(b => b.id === id);
      if (!book) throw new Error("书目中找不到 " + id);

      const url = appBase() + "../" + CBETA_RELEASE.dir + "/" + book.folder + "/" + book.id + ".epub";
      const resp = await fetch(url);
      if (!resp.ok) throw new Error("文件读取失败 HTTP " + resp.status);
      this.zip = await JSZip.loadAsync(await resp.arrayBuffer());

      /* content.opf:标题/作者/spine */
      const opfEntry = this.zip.file(/content\.opf$/)[0];
      if (!opfEntry) throw new Error("EPUB 缺少 content.opf");
      const opfDoc = new DOMParser().parseFromString(await opfEntry.async("string"), "text/xml");
      const t = opfDoc.getElementsByTagName("dc:title")[0];
      const c = opfDoc.getElementsByTagName("dc:creator")[0];
      this.meta.title = t ? t.textContent.trim().replace(/^\S+\s+/, "") : book.title;
      this.meta.creator = c ? c.textContent.trim() : book.author;

      const dir = opfEntry.name.slice(0, opfEntry.name.lastIndexOf("/") + 1);
      const items = {};
      for (const it of opfDoc.getElementsByTagName("item"))
        items[it.getAttribute("id")] = dir + it.getAttribute("href");
      this.juans = [];
      for (const ir of opfDoc.getElementsByTagName("itemref")) {
        const href = items[ir.getAttribute("idref")];
        if (href) {
          const m = href.match(/juans\/(\d+)\.xhtml$/);
          if (m) this.juans.push({ n: +m[1], path: href });
        }
      }
      this.juans.sort((a, b) => a.n - b.n);
      if (!this.juans.length) {          /* 兜底:直接枚举 juans/ 目录 */
        this.juans = this.zip.file(/juans\/\d+\.xhtml$/)
          .map(f => ({ n: +f.name.match(/(\d+)\.xhtml$/)[1], path: f.name }))
          .sort((a, b) => a.n - b.n);
      }

      /* toc.ncx:章节 */
      const ncx = this.zip.file(/toc\.ncx$/)[0];
      this.chapters = ncx ? parseNcx(await ncx.async("string")) : [];

      this.book = book;
      if (sess !== this.session) return;

      this.renderTopTitle();
      this.updateStar();
      this.buildJuanSelect();

      /* 首次打开:恢复本地进度(显式 keepRatio,不受"卷间导航从卷首开始"影响) */
      const pos = Store.getPos(id);
      const start = pos && pos.j ? Math.min(pos.j, this.juans.length || 1) : 1;
      await this.renderJuan(start, { keepRatio: pos ? (pos.ratio || 0) : 0 });

      /* 书签直达:跳到书签记录的位置 */
      if (this.pendingJump) {
        const pj = this.pendingJump;
        this.pendingJump = null;
        await this.renderJuan(pj.j, { keepRatio: pj.ratio || 0 });
      }
    } catch (e) {
      if (sess === this.session) {
        console.error(e);
        toast("打开失败:" + e.message);
        location.hash = "#/";
      }
    }
  },

  close() {
    this.session++;
    this.savePos();
    this.book = null;
    this.zip = null;
    this.juans = [];
    this.chapters = [];
    this.raw.clear();
    this.conv.clear();
    /* 回收图片 object URL */
    this.blobUrls.forEach(u => URL.revokeObjectURL(u));
    this.blobUrls.clear();
    this.hideDrawer();
    hidePopover();
  },

  /* ───── 图片:EPUB 内相对路径 → zip 内路径 → blob URL ───── */
  resolveZipPath(baseDir, src) {
    const parts = (baseDir + "/" + src).split("/");
    const out = [];
    for (const p of parts) {
      if (p === "" || p === ".") continue;
      if (p === "..") out.pop();
      else out.push(p);
    }
    return out.join("/");
  },

  async loadImages(inner, item) {
    const baseDir = item.path.slice(0, item.path.lastIndexOf("/") + 1);
    const imgs = inner.querySelectorAll("img");
    for (const img of imgs) {
      const src = img.getAttribute("src") || "";
      if (!src || /^(https?:|data:)/.test(src)) continue;
      const zpath = this.resolveZipPath(baseDir, src);
      const cached = this.blobUrls.get(zpath);
      if (cached) { img.src = cached; continue; }
      img.classList.add("img-loading");
      const f = this.zip.file(zpath);
      if (!f) {
        img.classList.remove("img-loading");
        img.setAttribute("alt", "缺失图片 " + src);
        continue;
      }
      f.async("blob").then(blob => {
        if (!blob || !img.isConnected) return;   // 已切换卷:URL 由缓存复用
        const url = URL.createObjectURL(blob);
        this.blobUrls.set(zpath, url);
        img.src = url;
        img.classList.remove("img-loading");
      }).catch(() => { img.classList.remove("img-loading"); });
    }
  },

  savePos() {
    if (!this.book || !this.juans.length || !this.cur) return;
    const ratio = this.scrollRatio();
    if (ratio != null) {
      Store.setPos(this.book.id, { j: this.cur, ratio, t: Date.now() });
    }
  },

  scrollRatio() {
    const c = this.elContent();
    const max = c.scrollHeight - c.clientHeight;
    return max > 0 ? Math.min(1, Math.max(0, c.scrollTop / max)) : 0;
  },

  /* ───── 渲染某一卷 ───── */
  async renderJuan(n, opts) {
    opts = opts || {};
    const item = this.juans.find(j => j.n === n);
    if (!item) return;
    if (opts.keepRatio != null) this.pendingRatio = opts.keepRatio;
    else {
      this.savePos();
      /* 卷间导航(上一卷/下一卷/章节选择/目录)一律从卷首开始,
         不读目标卷的本地进度缓存 */
      this.pendingRatio = 0;
    }
    this.cur = n;
    this.showLoading("加载中…");
    const html = await this.juanHtml(item);
    const content = this.elContent();
    let inner = content.querySelector(".r-content-inner");
    if (!inner) { inner = document.createElement("div"); inner.className = "r-content-inner"; content.appendChild(inner); }
    inner.innerHTML = html;
    applyHighlights(inner);
    this.loadImages(inner, item);   // 异步渐进加载,不阻塞渲染
    const pinyinMode = App.settings.pinyin;
    if (pinyinMode !== "off") {
      try {
        await ensurePinyin();
        annotate(inner, pinyinMode);
      } catch (e) {
        console.error("注音组件加载失败", e);
      }
    }
    this.hideLoading();
    this.updateNav();
    content.scrollTop = this.pendingRatio * Math.max(0, content.scrollHeight - content.clientHeight);
    content.focus();
  },

  async juanHtml(item) {
    if (!this.raw.has(item.path)) {
      const f = this.zip.file(item.path);
      if (!f) return "<div class='juan'>缺失文件</div>";
      this.raw.set(item.path, await f.async("string"));
    }
    const raw = this.raw.get(item.path);
    const key = App.settings.han === "简" ? "s" : "t";
    const cached = this.conv.get(item.path);
    if (cached && cached.key === key) return cached.html;
    /* EPUB 用 XHTML 自闭合 <a id='muluN' />，但 HTML 解析器不认自闭合非 void 元素，
     * 会把其后内容"吞"进 <a> 直到下一个 </a>。预处理把自闭合转成普通空标签再解析 */
    const preprocessed = raw.replace(/<a\b([^>]*?)\/>/gi, (m, attrs) => '<a' + attrs + '></a>');
    const doc = new DOMParser().parseFromString(preprocessed, "text/html");
    unwrapAnchorContent(doc);
    let out = doc.body ? doc.body.innerHTML : preprocessed;
    if (key === "s") out = t2s(out);
    this.conv.set(item.path, { key, html: out });
    return out;
  },

  updateNav() {
    const i = this.juans.findIndex(j => j.n === this.cur);
    const prev = this.juans[i - 1], next = this.juans[i + 1];
    this.elPrev().disabled = !prev;
    this.elNext().disabled = !next;
    this.elSelect().value = String(this.cur);
    if (this.book) this.renderTopTitle();
    /* 设置(繁简)变化时抽屉若仍开着,重渲染同步章节名/书签名显示 */
    if (!this.elDrawer().hidden) this.renderDrawer();
    this.elHan().textContent = App.settings.han === "繁" ? "简" : "繁";
    this.elHan().classList.toggle("on", App.settings.han === "简");
    this.elPinyin().classList.toggle("on", App.settings.pinyin !== "off");
    this.applyToolsCollapsed();
  },

  /* 顶栏书名/作者:EPUB 元数据恒为繁体,按 han 模式转换显示。
     OpenCC 未加载时 t2s 原样返回,applySettings 加载完成后 renderJuan
     末尾的 updateNav 会再刷一次,最终状态正确 */
  renderTopTitle() {
    if (!this.meta || !this.meta.title) return;
    const disp = t => App.settings.han === "简" ? t2s(t) : t;
    this.elTitle().textContent = disp(this.meta.title);
    this.elSub().textContent = (this.book.juan || "?") + " 卷"
      + (this.meta.creator ? " · " + disp(this.meta.creator) : "");
  },

  /* 底部工具栏折叠:窄屏首次使用默认收起,用户切换后持久化 */
  applyToolsCollapsed() {
    const row = document.getElementById("r-tools-row");
    const btn = document.getElementById("r-fold");
    if (!row || !btn) return;
    let c = App.settings.toolsCollapsed;
    if (c === undefined) c = window.innerWidth < 700;
    row.classList.toggle("collapsed", c);
    btn.textContent = c ? "▴" : "▾";
  },

  buildJuanSelect() {
    const sel = this.elSelect();
    sel.innerHTML = "";
    this.juans.forEach(j => {
      const o = document.createElement("option");
      o.value = String(j.n);
      o.textContent = "第 " + j.n + " 卷";
      sel.appendChild(o);
    });
  },

  chapterTitleOf(n) {
    const ch = this.chapters.find(c => c.j === n && !c.a);
    if (ch) return ch.t;
    return "第 " + n + " 卷";
  },

  /* ───── 目录/书签/高亮 抽屉 ───── */
  drawerMode: "toc",
  openDrawer(mode) {
    this.drawerMode = mode;
    this.elDrawerTitle().textContent = { toc: "目录", bm: "书签", hl: "高亮" }[mode];
    this.buildDrawerTabs();
    this.renderDrawer();
    this.elDrawerMask().hidden = false;
    this.elDrawer().hidden = false;
  },
  hideDrawer() {
    this.elDrawer().hidden = true;
    this.elDrawerMask().hidden = true;
  },

  buildDrawerTabs() {
    const head = document.querySelector(".drawer-head");
    let tabBox = head.querySelector(".drawer-tabs");
    if (!tabBox) {
      tabBox = document.createElement("div");
      tabBox.className = "drawer-tabs";
      head.insertBefore(tabBox, document.getElementById("drawer-close"));
    }
    const modes = [["toc", "目录"], ["bm", "书签"], ["hl", "高亮"]];
    tabBox.innerHTML = "";
    modes.forEach(([m, label]) => {
      const b = document.createElement("button");
      b.className = "drawer-tab" + (this.drawerMode === m ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", () => this.openDrawer(m));
      tabBox.appendChild(b);
    });
  },

  renderDrawer() {
    const box = this.elDrawerList();
    box.innerHTML = "";
    if (this.drawerMode === "toc") this.renderToc(box);
    else if (this.drawerMode === "bm") this.renderBookmarks(box);
    else this.renderHighlights(box);
  },

  renderToc(box) {
    if (!this.chapters.length) {
      const d = document.createElement("div");
      d.className = "chapter-item";
      d.textContent = "本书无章节目录";
      box.appendChild(d);
      return;
    }
    let curJuan = 0, group = null;
    this.chapters.forEach((c, idx) => {
      if (c.j !== curJuan) {
        curJuan = c.j;
        group = document.createElement("div");
        group.className = "chapter-group";
        const h = document.createElement("div");
        h.className = "chapter-juan";
        h.textContent = "第 " + c.j + " 卷";
        group.appendChild(h);
        box.appendChild(group);
      }
      const d = document.createElement("div");
      d.className = "chapter-item" + (c.j === this.cur && !c.a ? " on" : "");
      /* 章节名(toc.ncx 恒繁体)按显示模式转换 */
      d.textContent = disp(c.t);
      if (c.a) d.style.paddingLeft = "26px";
      d.addEventListener("click", () => {
        this.hideDrawer();
        this.renderJuan(c.j).then(() => {
          if (c.a) {
            const a = this.elContent().querySelector('[id="' + c.a + '"]');
            if (a) a.scrollIntoView();
          } else {
            this.elContent().scrollTop = 0;
          }
        });
      });
      group.appendChild(d);
    });
  },

  renderBookmarks(box) {
    /* 顶部「添加书签」入口:添加当前阅读位置,列表保持打开 */
    const addRow = document.createElement("div");
    addRow.className = "bm-add-row";
    const add = document.createElement("button");
    add.className = "bm-add-btn";
    add.textContent = "＋ 添加书签";
    add.addEventListener("click", () => {
      if (!this.book) return;
      this.addBookmark();
      this.renderDrawer();
    });
    addRow.appendChild(add);
    if (this.book) {
      const meta = document.createElement("div");
      meta.className = "bm-add-meta";
      meta.textContent = "当前位置:" + this.chapterTitleOf(this.cur) +
        " · 第 " + this.cur + " 卷 · " + Math.round(this.scrollRatio() * 100) + "%";
      addRow.appendChild(meta);
    }
    box.appendChild(addRow);
    const bms = Store.getBookmarks(this.book ? this.book.id : "");
    if (!bms.length) {
      const d = document.createElement("div");
      d.className = "chapter-item";
      d.textContent = "还没有书签。点击上方「添加书签」保存当前位置。";
      box.appendChild(d);
      return;
    }
    /* 按位置顺序(卷号 → 进度比例)排列;保留原存储索引供删除 */
    const sorted = bms.map((bm, idx) => ({ bm, idx }))
      .sort((x, y) => (x.bm.j - y.bm.j) || ((x.bm.ratio || 0) - (y.bm.ratio || 0)));
    sorted.forEach(({ bm, idx }) => {
      const d = document.createElement("div");
      d.className = "chapter-item bm-item";
      const pct = Math.round((bm.ratio || 0) * 100);
      /* 书签标题(章节名,恒繁体存储)按显示模式转换 */
      d.innerHTML = "<b>" + disp(bm.title || "第 " + bm.j + " 卷") + "</b><br><span class='bm-meta'>第 " + bm.j +
        " 卷 · " + pct + "% · " + new Date(bm.date).toLocaleString() + "</span>";
      d.addEventListener("click", () => {
        this.hideDrawer();
        this.renderJuan(bm.j, { keepRatio: bm.ratio || 0 });
      });
      const del = document.createElement("button");
      del.className = "bm-del";
      del.textContent = "删除";
      del.addEventListener("click", ev => {
        ev.stopPropagation();
        Store.removeBookmark(this.book.id, idx);
        this.renderDrawer();
      });
      d.appendChild(del);
      box.appendChild(d);
    });
  },

  renderHighlights(box) {
    if (!this.book) return;
    /* 顶部「添加高亮」入口:高亮当前正文选区,列表保持打开 */
    const addRow = document.createElement("div");
    addRow.className = "bm-add-row";
    const add = document.createElement("button");
    add.className = "bm-add-btn";
    add.textContent = "＋ 添加高亮";
    add.addEventListener("click", () => {
      if (this.addHighlightFromSel()) this.renderDrawer();
      else toast("请先选中正文中要高亮的文字");
    });
    addRow.appendChild(add);
    const meta = document.createElement("div");
    meta.className = "bm-add-meta";
    meta.textContent = "高亮当前选中的正文文字";
    addRow.appendChild(meta);
    box.appendChild(addRow);
    const hls = Store.highlightsOfBook(this.book.id);
    if (!hls.length) {
      const d = document.createElement("div");
      d.className = "chapter-item";
      d.textContent = "还没有高亮。选中正文文字后点上方「添加高亮」。";
      box.appendChild(d);
      return;
    }
    hls.forEach(h => {
      const d = document.createElement("div");
      d.className = "chapter-item hl-item";
      d.innerHTML = "第 " + h.j + " 卷 · " + (h.text || "").slice(0, 40);
      d.addEventListener("click", () => {
        this.hideDrawer();
        this.renderJuan(h.j).then(() => {
          const m = this.elContent().querySelector('mark[data-uid="' + h.uid + '"]');
          if (m) m.scrollIntoView({ block: "center" });
        });
      });
      const del = document.createElement("button");
      del.className = "bm-del";
      del.textContent = "删除";
      del.addEventListener("click", ev => {
        ev.stopPropagation();
        Store.removeHighlight(h.uid);
        this.removeMarksByUid(h.uid);          /* 同步移除当前正文中该高亮标记 */
        this.renderDrawer();
      });
      d.appendChild(del);
      box.appendChild(d);
    });
  },

  /* ───── 书签添加 ───── */
  addBookmark() {
    if (!this.book) return;
    const res = Store.addBookmark(this.book.id, {
      j: this.cur,
      ratio: this.scrollRatio(),
      title: this.chapterTitleOf(this.cur),
      date: Date.now(),
    });
    toast(res === "dup" ? "该位置已有书签,已更新" : "已添加书签");
  },

  /* 移除当前正文中指定 uid 的所有高亮标记(恢复为纯文本) */
  removeMarksByUid(uid) {
    const inner = this.elContent().querySelector(".r-content-inner");
    if (!inner) return;
    Array.from(inner.querySelectorAll("mark")).forEach(m => {
      if (m.getAttribute("data-uid") === uid) {
        m.replaceWith(document.createTextNode(m.textContent));
      }
    });
  },

  /* 词典入口(顶栏按钮与选中弹出层共用):有正文选区则查选区,否则开空面板。
     注音开启时正文是 <ruby>字<rt>拼音</rt></ruby>,sel.toString() 会混入拼音
     (如"阿ā㝹楼lóu駄")导致查不到词条,改用 selOffsets 跳过 rt 的纯文本。 */
  openDictFromSel() {
    const sel = window.getSelection();
    let text = "";
    if (sel && !sel.isCollapsed) {
      const content = this.elContent();
      const r = sel.getRangeAt(0);
      if (content && r && content.contains(r.commonAncestorContainer)) {
        const info = selOffsets(content, r);
        text = info ? info.text : sel.toString();
      } else {
        text = sel.toString();
      }
    }
    hidePopover();
    Dict.open(text.trim());
    if (sel) sel.removeAllRanges();
  },

  /* ───── 显示状态 ───── */
  showLoading(msg) {
    const el = this.elLoading();
    el.textContent = msg || "加载中…";
    el.hidden = false;
  },
  hideLoading() { this.elLoading().hidden = true; },

  updateStar() {
    this.elStar().textContent = Store.isFav(this.book.id) ? "★" : "☆";
    this.elStar().classList.toggle("on", Store.isFav(this.book.id));
  },

  /* ───── 事件 ───── */
  init() {
    const content = this.elContent();
    this.elPrev().addEventListener("click", () => {
      const i = this.juans.findIndex(j => j.n === this.cur);
      if (i > 0) this.renderJuan(this.juans[i - 1].n);
    });
    this.elNext().addEventListener("click", () => {
      const i = this.juans.findIndex(j => j.n === this.cur);
      if (i < this.juans.length - 1) this.renderJuan(this.juans[i + 1].n);
    });
    this.elSelect().addEventListener("change", e => this.renderJuan(+e.target.value));
    document.getElementById("r-back").addEventListener("click", () => { location.hash = "#/"; });
    this.elStar().addEventListener("click", () => {
      Store.toggleFav(this.book.id);
      this.updateStar();
    });
    /* 目录按钮(顶栏,与卷选择同排) */
    document.getElementById("r-toc-btn").addEventListener("click", () => this.openDrawer("toc"));
    /* 词典按钮(顶栏):有选中文字则直接查询,否则打开空面板供输入 */
    document.getElementById("r-dict-btn").addEventListener("click", () => this.openDictFromSel());
    document.getElementById("r-hls").addEventListener("click", () => this.openDrawer("hl"));
    document.getElementById("r-han").addEventListener("click", () => {
      App.settings.han = App.settings.han === "繁" ? "简" : "繁";
      App.saveSettings();
      App.applySettings();
    });
    document.getElementById("r-pinyin").addEventListener("click", () => {
      const order = ["off", "rare", "all"];
      App.settings.pinyin = order[(order.indexOf(App.settings.pinyin) + 1) % 3];
      App.saveSettings();
      App.applySettings();
    });
    /* 书签按钮:打开书签列表(添加动作在列表内的「添加书签」按钮) */
    document.getElementById("r-bm").addEventListener("click", () => {
      this.openDrawer("bm");
      /* book 尚未就绪时轮询,就绪后重渲染抽屉(否则列表停留为空) */
      if (!this.book) {
        let tries = 0;
        const check = () => {
          if (this.book) {
            if (!this.elDrawer().hidden && this.drawerMode === "bm") this.renderDrawer();
            return;
          }
          if (++tries < 60) setTimeout(check, 100);
        };
        check();
      }
    });
    document.getElementById("r-fs-minus").addEventListener("click", () => App.changeFs(-1));
    document.getElementById("r-fs-plus").addEventListener("click", () => App.changeFs(1));
    document.getElementById("r-fold").addEventListener("click", () => {
      const row = document.getElementById("r-tools-row");
      App.settings.toolsCollapsed = !row.classList.contains("collapsed");
      App.saveSettings();
      this.applyToolsCollapsed();
    });
    document.getElementById("drawer-close").addEventListener("click", () => this.hideDrawer());
    /* 点击抽屉外的遮罩 → 关闭 */
    this.elDrawerMask().addEventListener("click", () => this.hideDrawer());
    this.elDrawer().addEventListener("click", e => {
      if (e.target === this.elDrawer()) this.hideDrawer();
    });

    /* 键盘:左右翻页(视口) */
    content.addEventListener("keydown", e => {
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); content.scrollBy({ left: 0, top: content.clientHeight * 0.9 }); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); content.scrollBy({ left: 0, top: -content.clientHeight * 0.9 }); }
      else if (e.key === "ArrowDown") { e.preventDefault(); content.scrollBy({ left: 0, top: 40 }); }
      else if (e.key === "ArrowUp") { e.preventDefault(); content.scrollBy({ left: 0, top: -40 }); }
    });

    /* 选中文字 → 高亮弹出(mouseup 立即;touchend 稍短等选区稳定) */
    content.addEventListener("mouseup", e => setTimeout(() => this.onSelection(e), 0));
    content.addEventListener("touchend", e => setTimeout(() => this.onSelection(e), 80));
    /* 右键:浏览器菜单让位于自定义高亮(选区 → 高亮/词典;mark → 删除) */
    content.addEventListener("contextmenu", e => {
      const t = e.target;
      const hit = t && t.classList && t.classList.contains("hl") ? t : null;
      const sel = window.getSelection();
      const inContent = sel && sel.anchorNode && content.contains(sel.anchorNode);
      if (hit || (sel && !sel.isCollapsed && inContent)) {
        e.preventDefault();
        this.onSelection(e);
      }
    });
    /* 点击弹出层外部才隐藏;点在按钮上不能隐藏,否则 click 无法送达按钮 */
    document.addEventListener("mousedown", e => {
      const pop = document.getElementById("hl-popover");
      if (!pop.contains(e.target)) hidePopover();
    });
    document.getElementById("hl-add").addEventListener("click", () => this.addHighlightFromSel());
    document.getElementById("hl-del").addEventListener("click", () => this.deleteCurrMark());
    /* 查词典:逻辑见 openDictFromSel()(跳过注音 rt 的纯文本) */
    document.getElementById("dict-add").addEventListener("click", () => this.openDictFromSel());
  },

  onSelection(ev) {
    const content = this.elContent();
    const pop = document.getElementById("hl-popover");
    const addBtn = document.getElementById("hl-add");
    const delBtn = document.getElementById("hl-del");

    /* 点在高亮标记上 → 显示删除 */
    const t = ev && ev.target;
    const hit = t && t.classList && t.classList.contains("hl") ? t : null;

    const sel = window.getSelection();
    if (hit) {
      this.currMark = hit;
      addBtn.hidden = true; delBtn.hidden = false;
      pop.style.left = "0px"; pop.style.top = "0px";
      const r = hit.getBoundingClientRect();
      positionPopover(pop, r.left, r.bottom);
      return;
    }
    if (!sel || sel.isCollapsed) { hidePopover(); return; }
    const r = sel.getRangeAt(0);
    if (!r || !content.contains(r.commonAncestorContainer)) { hidePopover(); return; }
    const text = sel.toString().trim();
    if (!text || text.length > 1200) { hidePopover(); return; }
    this.currMark = null;
    addBtn.hidden = false; delBtn.hidden = true;
    positionPopover(pop, r.getBoundingClientRect().left, r.getBoundingClientRect().bottom);
  },

  addHighlightFromSel() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    const r = sel.getRangeAt(0);
    const content = this.elContent();
    if (!content.contains(r.commonAncestorContainer)) return false;

    const info = selOffsets(content, r);
    if (!info) { toast("无法定位所选文字"); return false; }
    const h = {
      uid: uid(), book: this.book.id, j: this.cur,
      s: info.start, e: info.end,
      text: info.text.slice(0, 800),
      date: Date.now(),
    };
    Store.addHighlight(h);
    const marks = wrapRange(content, info.start, info.end) || [];
    marks.forEach(m => m.setAttribute("data-uid", h.uid));
    sel.removeAllRanges();
    hidePopover();
    toast("已高亮");
    return true;
  },

  deleteCurrMark() {
    if (!this.currMark) return;
    const uid_ = this.currMark.getAttribute("data-uid");
    if (uid_) Store.removeHighlight(uid_);
    const t = document.createTextNode(this.currMark.textContent);
    this.currMark.replaceWith(t);
    this.currMark = null;
    hidePopover();
    toast("已删除高亮");
  }
};

/* 应用所在目录(如 /app/),数据目录与其平级 */
function appBase() {
  const p = location.pathname;
  return p.slice(0, p.lastIndexOf("/") + 1);
}

/*
 * CBETA 的目录锚点是自闭合写法 <a id='muluN' />。
 * HTML 解析器忽略自闭合斜杠(仅 void 元素自闭合),<a> 会作为开始标签
 * "吞掉"其后内容直到 </div> 或下一个 <a> —— 若不处理,正文会被包进
 * <a> 里,而 a[id] 样式是 height:0 + overflow:hidden,整段正文不可见。
 * 这里把 a[id] 中被动吞入的内容释放回原位,锚点本身保留为空跳转标记。
 */
function unwrapAnchorContent(doc) {
  if (!doc.body) return;
  doc.querySelectorAll("a[id]").forEach(a => {
    if (!a.childNodes.length) return;
    const mark = doc.createElement("a");
    mark.id = a.id;
    a.parentNode.replaceChild(mark, a);
    const ref = mark.nextSibling;          // 固定插入点,保持子节点顺序
    while (a.firstChild) mark.parentNode.insertBefore(a.firstChild, ref);
  });
}

/* ═══════════ toc.ncx 解析 ═══════════ */
function parseNcx(xml) {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const out = [], seen = new Set();
  const nps = doc.getElementsByTagName("navPoint");
  for (const np of nps) {
    const label = np.getElementsByTagName("text")[0];
    const content = np.getElementsByTagName("content")[0];
    if (!label || !content) continue;
    const t = label.textContent.trim();
    const href = content.getAttribute("src") || "";
    if (!t || t === "章節目次") continue;
    const m = href.match(/juans\/(\d+)\.xhtml(?:#(\S+))?/);
    if (!m) continue;
    const key = t + "|" + m[1] + "|" + (m[2] || "");
    if (seen.has(key)) continue;
    seen.add(key);
    const item = { t, j: +m[1] };
    if (m[2]) item.a = m[2];
    out.push(item);
  }
  return out;
}

/* ═══════════ 文本定位工具(跳过注音 rt) ═══════════ */
function buildTextMap(root) {
  const map = [];
  let acc = 0;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      return (n.parentNode && n.parentNode.tagName === "RT")
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = w.nextNode())) {
    map.push({ node: n, start: acc, end: acc + n.data.length });
    acc += n.data.length;
  }
  return map;
}

function firstText(node) {
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  return w.nextNode() || null;
}

/* 选择范围 → (start, end, text) 全文坐标(跳过 rt) */
function selOffsets(root, range) {
  const map = buildTextMap(root);
  const full = map.map(m => m.node.data).join("");
  const s = selOffset(map, range.startContainer, range.startOffset);
  const e = selOffset(map, range.endContainer, range.endOffset);
  if (s == null || e == null || e <= s) return null;
  return { start: s, end: e, text: full.slice(s, e) };
}

function selOffset(map, node, offset) {
  let tn = node, off = offset;
  if (node.nodeType === 3 && node.parentNode && node.parentNode.tagName === "RT") {
    tn = firstText(node.parentNode.parentNode) || node;
    off = 0;
  }
  const m = map.find(x => x.node === tn);
  if (!m) return null;
  return m.start + Math.min(off, tn.data.length);
}

/* 在 [start, end) 处包上 <mark>;返回生成的标记数组 */
function wrapRange(root, start, end) {
  const map = buildTextMap(root);
  /* 起点取 start < m.end(落在边界时归下一节点);终点取 end > m.start */
  const sIdx = map.findIndex(m => start >= m.start && start < m.end);
  const eIdx = map.findIndex(m => end > m.start && end <= m.end);
  if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) return null;
  const s = map[sIdx], e = map[eIdx];
  const sOff = start - s.start, eOff = end - e.start;
  const marks = [];
  const mk = () => { const m = document.createElement("mark"); m.className = "hl"; return m; };

  if (sIdx === eIdx) {
    const node = s.node;
    if (sOff <= 0 && eOff >= node.data.length) {   /* 整节点 */
      const m = mk();
      node.parentNode.replaceChild(m, node);
      m.appendChild(node);
      marks.push(m);
    } else {
      const mid = node.splitText(sOff);
      if (eOff - sOff < mid.data.length) mid.splitText(eOff - sOff);
      const m = mk();
      mid.parentNode.replaceChild(m, mid);
      m.appendChild(mid);
      marks.push(m);
    }
    return marks;
  }

  /* 首节点 */
  const sTail = s.node.splitText(sOff);
  const m1 = mk();
  sTail.parentNode.replaceChild(m1, sTail);
  m1.appendChild(sTail);
  marks.push(m1);
  /* 中间节点 */
  for (let i = sIdx + 1; i < eIdx; i++) {
    const node = map[i].node;
    if (node.parentNode) {
      const m = mk();
      node.parentNode.replaceChild(m, node);
      m.appendChild(node);
      marks.push(m);
    }
  }
  /* 尾节点 */
  if (eOff > 0) e.node.splitText(eOff);
  if (e.node.data.length) {
    const m2 = mk();
    e.node.parentNode.replaceChild(m2, e.node);
    m2.appendChild(e.node);
    marks.push(m2);
  }
  return marks;
}

/* 渲染完成后应用本书当前卷的高亮 */
function applyHighlights(inner) {
  if (!Reader.book || !Reader.cur) return;
  const hls = Store.highlightsOfBook(Reader.book.id).filter(h => h.j === Reader.cur);
  if (!hls.length) return;
  const map = buildTextMap(inner);
  const full = map.map(m => m.node.data).join("");
  hls.forEach(h => {
    let needle = h.text;
    if (App.settings.han === "简") needle = t2s(needle);
    if (!needle) return;
    let idx = full.indexOf(needle);
    /* 兜底:存储文本是创建时的繁简快照——简→繁切换后存储文本为简体,
       转成繁体再对繁体正文匹配一次(反方向已由上面 t2s 覆盖) */
    if (idx < 0 && _s2t) {
      const alt = _s2t(needle);
      const idx2 = full.indexOf(alt);
      if (idx2 >= 0) { needle = alt; idx = idx2; }
    }
    if (idx < 0 && h.s != null && h.e != null && h.e - h.s <= 200) {
      idx = full.indexOf(needle.slice(0, 20));   /* 兜底:截短匹配 */
      if (idx >= 0) {
        const marks = wrapRange(inner, idx, idx + Math.min(h.e - h.s, 20));
        if (marks) marks.forEach(m => m.setAttribute("data-uid", h.uid));
        return;
      }
    }
    if (idx >= 0) {
      const marks = wrapRange(inner, idx, idx + needle.length);
      if (marks) marks.forEach(m => m.setAttribute("data-uid", h.uid));
    }
  });
}

/* 弹出层定位 */
function positionPopover(pop, x, y) {
  pop.hidden = false;
  const w = pop.offsetWidth;
  const vw = window.innerWidth;
  const left = Math.max(8, Math.min(x, vw - w - 8));
  const top = Math.min(y + 6, window.innerHeight - 56);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
}
function hidePopover() {
  document.getElementById("hl-popover").hidden = true;
}
