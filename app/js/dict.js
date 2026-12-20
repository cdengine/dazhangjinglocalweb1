/* 佛学词典:懒加载丁福保《佛學大辭典》,阅读时选中词条查词。
   数据:app/data/dict_dfb.json(31366 词条,由 tools/build_dict.py 生成)。 */
const Dict = {
  data: null,
  promise: null,

  panel: () => document.getElementById("dict-panel"),
  list: () => document.getElementById("dict-list"),
  input: () => document.getElementById("dict-input"),
  history: () => document.getElementById("dict-history"),
  card: () => document.querySelector("#dict-panel .modal-card"),

  /* ── 面板位置:居中为缺省,按住标题栏可拖到屏内任意处 ──
     偏移量存 localStorage(仅本机,不参与同步);双击标题栏复位 */
  POS_KEY: "cbeta.dictPos",
  dragOff: null,                        /* {x,y} 相对居中的偏移,null=未初始化 */

  loadOffset() {
    if (!this.dragOff) {
      this.dragOff = { x: 0, y: 0 };
      try {
        const p = JSON.parse(localStorage.getItem(this.POS_KEY));
        if (p && isFinite(p.x) && isFinite(p.y)) this.dragOff = p;
      } catch (e) { /* 存储不可用则用缺中位置 */ }
    }
    return this.dragOff;
  },

  /* 应用偏移并夹取到视口内(边缘至少留 8px 可见);返回是否发生夹取修正 */
  clampApply(x, y) {
    const card = this.card();
    if (!card) return;
    const maxX = Math.max(0, (window.innerWidth - card.offsetWidth) / 2 - 8);
    const maxY = Math.max(0, (window.innerHeight - card.offsetHeight) / 2 - 8);
    this.dragOff = {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
    card.style.transform = "translate(" + this.dragOff.x + "px," + this.dragOff.y + "px)";
  },

  applyPos() {
    const off = this.loadOffset();
    this.clampApply(this.dragOff.x, this.dragOff.y);
  },

  resetPos() {
    this.dragOff = { x: 0, y: 0 };
    try { localStorage.removeItem(this.POS_KEY); } catch (e) { /* 忽略 */ }
    const card = this.card();
    if (card) card.style.transform = "";
  },

  initDrag() {
    const head = document.getElementById("dict-head");
    if (!head) return;
    let sx = 0, sy = 0, ox = 0, oy = 0, active = false;
    head.addEventListener("pointerdown", e => {
      if (e.target.closest("#dict-input, #dict-close")) return;
      active = true;
      sx = e.clientX; sy = e.clientY;
      ox = this.loadOffset().x; oy = this.loadOffset().y;
      try { head.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件无活动指针 */ }
      e.preventDefault();
    });
    head.addEventListener("pointermove", e => {
      if (active) this.clampApply(ox + e.clientX - sx, oy + e.clientY - sy);
    });
    head.addEventListener("pointerup", () => {
      if (!active) return;
      active = false;
      try { localStorage.setItem(this.POS_KEY, JSON.stringify(this.dragOff)); } catch (e) { /* 忽略 */ }
    });
    head.addEventListener("dblclick", e => {
      if (e.target.closest("#dict-input, #dict-close")) return;
      this.resetPos();
    });
  },

  ensure() {
    if (this.data) return Promise.resolve(this.data);
    if (!this.promise) {
      this.promise = fetch(appBase() + "data/dict_dfb.json")
        .then(r => {
          if (!r.ok) throw new Error("词典加载失败 HTTP " + r.status);
          return r.json();
        })
        .then(d => { this.data = d; return d; })
        .catch(e => { this.promise = null; throw e; });
    }
    return this.promise;
  },

  /* 拼音字符(带声调元音 + 拉丁字母):注音开启时选区文本可能混入 <rt> 拼音,
     查询前缺省剥离,否则"阿ā㝹楼lóu駄"这类输入查不到词条。 */
  norm(s) {
    return (s || "").normalize("NFKC")
      .replace(/[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńǹ]/g, "")
      .replace(/[\s　·．.、,，。;；:：()（）'"“”‘’「」『』《》\[\]【】\-–—]/g, "");
  },

  byName(n) {
    if (!this.data) return null;
    return this.data.entries.find(e => e.n === n) || null;
  },

  /* 查词:精确 > 词条名是查询子串(取最长) > 词条名包含查询(相关,最多 8)。
     返回 [{entry, type: 'exact'|'best'|'related'}] */
  async search(text) {
    const d = await this.ensure();
    const q = this.norm(text);
    if (!q) return [];
    const qs = [q];
    if (window.OpenCC) {          /* 词典是繁体:查询转繁体后再匹配 */
      const t = s2t(q);
      if (t && t !== q) qs.push(t);
    }
    const out = [];
    const seen = new Set();
    const add = (name, type) => {
      if (seen.has(name)) return;
      seen.add(name);
      const entry = this.byName(name);
      if (entry) out.push({ entry, type });
    };
    for (const qv of qs) {
      const ex = d.entries.find(e => e.n === qv);
      if (ex) add(ex.n, "exact");
      else {
        let best = null;
        for (const e of d.entries) {
          if (e.n.length <= qv.length && qv.includes(e.n)
              && (!best || e.n.length > best.n.length)) best = e;
        }
        if (best) add(best.n, "best");
      }
      /* 相关词条:即使精确命中也展示,便于扩展阅读 */
      let cnt = 0;
      for (const e of d.entries) {
        if (e.n !== qv && e.n.includes(qv)) {
          add(e.n, "related");
          if (++cnt >= 8) break;
        }
      }
    }
    return out;
  },

  /* 打开面板并查询 */
  /* 打开面板并查询 */
  async open(text) {
    const panel = this.panel();
    panel.hidden = false;
    this.applyPos();                   /* 应用记忆位置(视口可能已变,内部会重新夹取) */
    const inp = this.input();
    inp.value = text || "";
    const q = this.norm(text);
    if (q) Store.addDictHistory(q);    /* 选中查词/词条跳转/历史点击均记入 */
    await this.render(text || "");
    inp.focus();                       /* 便于直接输入查询 */
  },

  close() { this.panel().hidden = true; },

  /* ── 查词历史:输入框为空时在搜索框下方显示,芯片点击即查,× 单删,可清空 ── */
  renderHistory() {
    const box = this.history();
    if (!box) return;
    const arr = Store.getDictHistory();
    box.textContent = "";
    if (this.norm(this.input().value) || !arr.length) { box.hidden = true; return; }
    box.hidden = false;
    const head = document.createElement("div");
    head.className = "dict-hhead";
    const label = document.createElement("span");
    label.textContent = "最近查询";
    const clr = document.createElement("button");
    clr.type = "button";
    clr.id = "dict-hclear";
    clr.textContent = "清空";
    head.appendChild(label);
    head.appendChild(clr);
    const chips = document.createElement("div");
    chips.className = "dict-hchips";
    arr.forEach(w => {
      const chip = document.createElement("div");
      chip.className = "dict-hchip";
      chip.dataset.w = w;
      const t = document.createElement("span");
      t.textContent = this.disp(w);
      const del = document.createElement("span");
      del.className = "dict-hdel";
      del.textContent = "✕";
      del.title = "删除该条";
      chip.appendChild(t);
      chip.appendChild(del);
      chips.appendChild(chip);
    });
    box.appendChild(head);
    box.appendChild(chips);
  },

  /* 显示模式转换(简体模式) */
  disp(s) {
    return (App.settings.han === "简" && window.OpenCC) ? t2s(s) : s;
  },

  async render(text) {
    const box = this.list();
    box.innerHTML = "";
    this.renderHistory();
    const q = this.norm(text);
    if (!q) {
      const p = document.createElement("div");
      p.className = "dict-empty";
      p.textContent = "输入词语以查词(阅读时也可选中文字后点「词典」)";
      box.appendChild(p);
      return;
    }
    const loading = document.createElement("div");
    loading.className = "dict-empty";
    loading.textContent = "查询中…";
    box.appendChild(loading);
    let results;
    try {
      results = await this.search(q);
    } catch (e) {
      loading.textContent = "词典加载失败:" + e.message;
      return;
    }
    box.innerHTML = "";
    if (!results.length) {
      const p = document.createElement("div");
      p.className = "dict-empty";
      p.textContent = "词典中未找到「" + q + "」";
      box.appendChild(p);
      return;
    }

    /* 主结果(精确或最佳匹配):完整释义 */
    const main = results[0];
    box.appendChild(this.entryEl(main.entry, true));

    /* 相关词条:名称列表,点击查看 */
    const related = results.filter(r => r.type === "related");
    if (related.length) {
      const h = document.createElement("div");
      h.className = "dict-rel-head";
      h.textContent = "相关词条";
      box.appendChild(h);
      related.forEach(r => {
        const it = document.createElement("div");
        it.className = "dict-rel";
        it.textContent = this.disp(r.entry.n)
          + (r.entry.c ? "　【" + this.disp(r.entry.c) + "】" : "");
        it.addEventListener("click", () => this.open(r.entry.n));
        box.appendChild(it);
      });
    }
    this.annotateBox(box);
  },

  /* 词典正文注音:跟随全局注音设置(settings.pinyin all/rare);
     异步加载 pinyin-pro 期间可能已发生新查询,用序号令牌防止二次注音/错注新内容 */
  annotateBox(box) {
    const mode = App.settings.pinyin;
    if (!mode || mode === "off") { this._pySeq = (this._pySeq || 0) + 1; return; }
    const my = this._pySeq = (this._pySeq || 0) + 1;
    if (window.pinyinPro) { annotate(box, mode); return; }
    ensurePinyin().then(() => {
      if (my === this._pySeq) annotate(box, App.settings.pinyin);
    }).catch(() => { /* 加载失败静默:不注音 */ });
  },

  entryEl(e, isMain) {
    const box = document.createElement("div");
    box.className = "dict-entry" + (isMain ? " main" : "");
    const head = document.createElement("div");
    head.className = "dict-name";
    head.textContent = this.disp(e.n);
    if (e.c) {
      const tag = document.createElement("span");
      tag.className = "dict-cat";
      tag.textContent = "【" + this.disp(e.c) + "】";
      head.appendChild(tag);
    }
    box.appendChild(head);
    if (e.d) {
      const def = document.createElement("div");
      def.className = "dict-def";
      def.textContent = this.disp(e.d);
      box.appendChild(def);
    }
    if (e.x && e.x.length) {
      const xr = document.createElement("div");
      xr.className = "dict-xr";
      xr.textContent = "参见: ";
      e.x.slice(0, 10).forEach(name => {
        const chip = document.createElement("span");
        chip.className = "dict-xr-chip";
        chip.textContent = this.disp(name);
        chip.addEventListener("click", () => this.open(name));
        xr.appendChild(chip);
      });
      box.appendChild(xr);
    }
    return box;
  },

  init() {
    document.getElementById("dict-close").addEventListener("click", () => this.close());
    this.initDrag();
    this.panel().addEventListener("click", e => {
      if (e.target === this.panel()) this.close();
    });
    const inp = this.input();
    inp.addEventListener("input", () => {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.render(inp.value), 300);
    });
    /* Enter:立即查询并记入历史(输入过程中的停顿不记,避免记录半截词) */
    inp.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      clearTimeout(this._timer);
      const q = this.norm(inp.value);
      if (q) Store.addDictHistory(q);
      this.render(inp.value);
    });
    /* 历史芯片:× 单删;「清空」清空;点芯片重新查询(重开会重渲染,用事件委托) */
    const hb = this.history();
    hb.addEventListener("click", e => {
      if (e.target.closest("#dict-hclear")) {
        Store.clearDictHistory();
        this.renderHistory();
        return;
      }
      const del = e.target.closest(".dict-hdel");
      if (del) {
        Store.removeDictHistory(del.closest(".dict-hchip").dataset.w);
        this.renderHistory();
        return;
      }
      const chip = e.target.closest(".dict-hchip");
      if (chip) {
        const w = chip.dataset.w;
        this.input().value = w;
        Store.addDictHistory(w);
        this.render(w);
      }
    });
  },
};
