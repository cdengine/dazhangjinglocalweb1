/* 应用外壳:路由 / 设置 / 全局状态 */
/* 自定义颜色面板的可调色键:5 主色 + 偈颂/顶栏 + 4 衍生色(衍生色默认跟随主色,可手动覆盖) */
const colorKeysForApp = ["accent","bg","text","card","mark","verse","topbar","accentSoft","bgSoft","cardBorder","textSoft"];
/* 颜色键 → 设置面板 color input 的 id(verse 的 id 带 -color,避免与偈颂开关 #set-verse 冲突;camelCase 转 kebab) */
function colorInputId(key) {
  return key === "verse" ? "set-verse-color" : "set-" + key.replace(/([A-Z])/g, "-$1").toLowerCase();
}
/* 主色 → 衍生色(带推导因子);衍生色自身不再派生 */
const softMap = {
  accent: { k: "accentSoft", f: 0.92 },
  bg: { k: "bgSoft", f: 0.92 },
  card: { k: "cardBorder", f: 0.96 },
  text: { k: "textSoft", f: 0.45 },
  mark: null, verse: null, topbar: null,
  accentSoft: null, bgSoft: null, cardBorder: null, textSoft: null,
};
const SOFT_KEYS = ["accentSoft", "bgSoft", "cardBorder", "textSoft"];
/* 预设色带:常用阅读配色 + 主题强调色,点选即应用到当前项(原生 input 仍可自由选任意色) */
const PRESET_COLORS = [
  "#fafaf7", "#f3ead8", "#eef2ea", "#eef3f6", "#ffffff",
  "#26241f", "#3b2f23", "#2e3a2c", "#26343d", "#6f6b60",
  "#8a5a2b", "#4a7a52", "#3d6d8f", "#c99a5e", "#3f5f8f", "#9a8fd0",
  "#ffe08a", "#ffd54a", "#e0c878", "#ff9500",
  "#5ac8fa", "#5856d6", "#af52de", "#1c1c20",
];
const App = {
  settings: null,

  init() {
    this.settings = Store.getSettings();
    /* 运行时探测本机可用字体(同步、开销毫秒级),设置面板据此隐藏不支持的选项 */
    try { FontSupport.detect(); } catch (e) { FontSupport.result = null; }
    /* 自定义字体(IndexedDB 异步读取注册)完成后补一次应用,已选自定义字体才能生效 */
    CustomFonts.init().then(() => {
      this.applyContentFont();
      if (!document.getElementById("settings").hidden) this.renderSettings();
    });
    this.applySettings();
    document.getElementById("release-badge").textContent =
      (CBETA_RELEASE ? CBETA_RELEASE.name + " · " + CBETA_RELEASE.count + " 部" : "");
    const creditsRel = document.getElementById("credits-release");
    if (creditsRel) creditsRel.textContent =
      (CBETA_RELEASE ? "CBETA " + CBETA_RELEASE.name + " 大藏经电子版(" + CBETA_RELEASE.count + " 部)" : "未知");

    List.init();
    Reader.init();
    Scrubber.init();
    Dict.init();
    /* 首页词典入口:不进阅读页也能查《佛學大辭典》 */
    document.getElementById("btn-dict").addEventListener("click", () => this.openDict());
    this.wireSettings();

    window.addEventListener("hashchange", () => this.route());
    this.route();

    /* 跨设备同步:启动时拉取远端较新数据 */
    if (this.settings.sync !== false) {
      Sync.pull().then(applied => {
        if (applied.length) this.afterPull(applied);
      });
    }
  },

  afterPull(applied) {
    if (applied.includes("settings")) {
      /* 拉取只写了 localStorage,需重新读入内存并应用(主题/繁简/筛选等) */
      this.settings = Store.getSettings();
      List.filter = this.settings.filter || "T";
      const fs = document.getElementById("filter-select");
      if (fs) fs.value = List.filter;
      this.applySettings();
    } else if (Reader.book) {
      Reader.renderJuan(Reader.cur, { keepRatio: Reader.scrollRatio() }).catch(() => {});
    }
    List.refresh();
  },

  /* ───── 路由 ───── */
  route() {
    const m = location.hash.match(/^#\/read\/(.+)$/);
    const topbar = document.getElementById("topbar");
    if (m) {
      const id = decodeURIComponent(m[1]);
      /* 从首页进阅读页:记录列表滚动/分页位置,返回时还原(阅读页→阅读页不记录) */
      if (!document.getElementById("view-home").hidden) List.saveScroll();
      document.getElementById("view-home").hidden = true;
      const vr = document.getElementById("view-reader");
      vr.hidden = false;
      topbar.hidden = true;                    /* 阅读页隐藏首页搜索框 */
      Scrubber.update(0);                      /* 阅读页隐藏快速滚动条 */
      document.title = id + " - 大藏经阅读器";
      Reader.open(id).catch(e => console.error(e));
    } else {
      Reader.close();
      document.getElementById("view-reader").hidden = true;
      document.getElementById("view-home").hidden = false;
      topbar.hidden = false;
      document.title = "大藏经阅读器";
      /* 返回首页时刷新列表(书签/收藏计数可能变化);有存档则同时还原离开时的位置 */
      List.refresh({ keepPos: true });
    }
  },

  /* ───── 首页词典入口 ───── */
  /* 打开词典面板:搜索框里有字就顺带作为查询词(便于"先搜经书 → 再查词条"),
     否则开空面板供输入。词典数据首次使用时懒加载(dict.js)。 */
  openDict() {
    const si = document.getElementById("search-input");
    Dict.open(si ? si.value.trim() : "");
  },

  /* ───── 设置 ───── */
  async applySettings() {
    const s = this.settings;
    const prevHan = this._appliedHan;
    document.documentElement.dataset.theme = s.theme;
    this.applyContentFont();
    document.documentElement.dataset.pinyinFont = s.pinyinFont || "sans";
    document.documentElement.dataset.verse = s.verseColor === false ? "off" : "on";
    document.documentElement.style.setProperty("--fs", s.fs + "px");
    document.documentElement.style.setProperty("--lh", (s.lh / 10).toFixed(2));
    /* 自定义主题:覆盖 CSS 变量 */
    if (s.theme === "custom") {
      if (!s.customColors) this.initCustomColors();   /* 首次:以 sepia 默认色兜底 */
      this.applyColorVars(this.resolveCustomColors());
    } else {
      /* 非自定义主题:清除自定义覆盖,让主题规则生效 */
      const root = document.documentElement;
      ["accent","accent-soft","bg","bg-soft","card","card-border","text","text-soft","mark","verse","topbar"]
        .forEach(v => root.style.setProperty("--" + v, ""));
    }
    /* 简体模式需要 OpenCC;先加载完再重渲染,避免先以繁体渲染 */
    if (s.han === "简" && !window.OpenCC) {
      try { await ensureOpenCC(); } catch (e) { toast("繁简转换组件加载失败"); }
    }
    /* 首页列表:disp() 只在 OpenCC 可用时转换。han 变化(或首屏简体、
       OpenCC 刚加载完)时重渲染当前列表,同步经名/作者繁简显示(保留分页位置) */
    if (List.initialized && (prevHan !== s.han || (prevHan === undefined && s.han === "简"))) {
      List.render();
    }
    this._appliedHan = s.han;
    /* 注音开关变化时,若词典面板开着,重渲染当前查询以增删正文注音 */
    if (this._appliedPinyin !== undefined && this._appliedPinyin !== s.pinyin
        && !document.getElementById("dict-panel").hidden) {
      Dict.render(Dict.input().value);
    }
    this._appliedPinyin = s.pinyin;
    if (Reader.book) {
      try { await Reader.renderJuan(Reader.cur, { keepRatio: Reader.scrollRatio() }); }
      catch (e) { console.error(e); }
    }
  },

  changeFs(delta) {
    this.settings.fs = Math.min(34, Math.max(14, this.settings.fs + delta));
    document.documentElement.style.setProperty("--fs", this.settings.fs + "px");
    this.saveSettings();
  },

  wireSettings() {
    const modal = document.getElementById("settings");
    const open = () => { modal.hidden = false; this.renderSettings(); };
    const close = () => { modal.hidden = true; };
    this.openSettings = open;
    document.getElementById("btn-settings").addEventListener("click", open);
    document.getElementById("r-settings").addEventListener("click", open);
    document.getElementById("settings-close").addEventListener("click", close);
    modal.addEventListener("click", e => { if (e.target === modal) close(); });

    const seg = (id, key, apply) => {
      const box = document.getElementById(id);
      box.querySelectorAll("button").forEach(b => {
        b.addEventListener("click", () => {
          if (b.dataset.v === undefined) return;   /* 无值按钮(如「＋自定义」)由自己的处理器负责 */
          this.settings[key] = b.dataset.v;
          this.saveSettings();
          apply && apply();
          this.renderSettings();
        });
      });
    };
    seg("set-theme", "theme", () => {
      document.documentElement.dataset.theme = this.settings.theme;
      this.toggleCustomColors();
      if (this.settings.theme === "custom") {
        if (!this.settings.customColors) this.initCustomColors();
        this.applyCustomColors();
      } else {
        this.applySettings();
      }
    });
    /* 自定义颜色选择器 */
    const manualSoft = () => this.settings.customColorsManual || [];
    colorKeysForApp.forEach(key => {
      const inp = document.getElementById(colorInputId(key));
      if (!inp) return;
      const hexEl = document.getElementById(key + "-hex");
      const updateHex = () => {
        if (hexEl) hexEl.textContent = inp.value;
        this.applyCustomColors();
        this.renderSwatches(key);
      };
      /* 设置某个键的值:主色联动衍生色(仅当衍生色未被手动覆盖);衍生色手动调整记录标记 */
      const applyColor = (key, hex) => {
        if (!this.settings.customColors) this.settings.customColors = {};
        this.settings.customColors[key] = hex;
        if (softMap[key]) {
          const { k, f } = softMap[key];
          if (!manualSoft().includes(k)) this.settings.customColors[k] = this.deriveSoftColor(hex, f);
        } else if (SOFT_KEYS.includes(key)) {
          const m = manualSoft();
          if (!m.includes(key)) { m.push(key); this.settings.customColorsManual = m; }
        }
      };
      inp.addEventListener("input", () => { applyColor(key, inp.value); updateHex(); });
      inp.addEventListener("change", () => this.saveSettings());
      /* 预设色带:点选即应用并持久化 */
      const row = document.createElement("div");
      row.className = "cc-swatches";
      PRESET_COLORS.forEach(hex => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cc-swatch";
        b.style.background = hex;
        b.title = hex;
        b.dataset.color = hex;
        b.addEventListener("click", () => {
          applyColor(key, hex);
          inp.value = hex;
          updateHex();
          this.saveSettings();
        });
        row.appendChild(b);
      });
      const cell = inp.closest(".cc-cell");
      if (cell) cell.appendChild(row);
    });
    /* 重设默认:回到 sepia 配色 */
    const resetBtn = document.getElementById("reset-colors");
    if (resetBtn) resetBtn.addEventListener("click", () => {
      this.initCustomColors();
      this.settings.customColorsManual = [];   /* 清空手动覆盖,衍生色重新跟随主色 */
      this.renderSettings();     /* 先把选择器值更新为默认 */
      this.applyCustomColors();  /* 再应用 */
    });
    seg("set-han", "han", () => this.applySettings());
    /* 字体:写 data-font 切换 --content-font,纯 CSS 生效,无需重渲染正文;
       本机不可用的字体回退宋体(与 applySettings/renderSettings 一致) */
    seg("set-font", "font", () => this.applyContentFont());
    /* 自定义字体:文件选择 → 校验注册 → 立即选用 */
    document.getElementById("font-add").addEventListener("click",
      () => document.getElementById("font-file").click());
    document.getElementById("font-file").addEventListener("change", async e => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      toast("正在加载字体…");
      try {
        const buf = await f.arrayBuffer();
        const m = await CustomFonts.add(f.name.replace(/\.[^.]+$/, ""), buf);
        this.settings.font = "cf:" + m.id;
        this.saveSettings();
        this.applyContentFont();
        this.renderSettings();
        toast("已启用自定义字体:" + m.name);
      } catch (err) {
        toast("字体文件无法使用:" + ((err && err.message) || err));
      }
    });
    /* 拼音字体:写 data-pinyin-font 切换 --pinyin-font(仅 .r-content rt),纯 CSS */
    seg("set-pinyin-font", "pinyinFont", () => {
      document.documentElement.dataset.pinyinFont = this.settings.pinyinFont || "sans";
    });
    seg("set-pinyin", "pinyin", () => this.applySettings());
    /* 偈颂着色开关(布尔值) */
    document.querySelectorAll("#set-verse button").forEach(b => {
      b.addEventListener("click", () => {
        this.settings.verseColor = b.dataset.v === "on";
        this.saveSettings();
        document.documentElement.dataset.verse = this.settings.verseColor === false ? "off" : "on";
        this.renderSettings();
      });
    });
    /* 拼音搜索 / 模糊拼音开关(布尔值;模糊同时管「未输完也能匹配」) */
    document.querySelectorAll("#set-py-search button").forEach(b => {
      b.addEventListener("click", () => {
        this.settings.pySearch = b.dataset.v === "on";
        this.saveSettings();
        this.renderSettings();
        this.refreshSearch();
      });
    });
    document.querySelectorAll("#set-py-fuzzy button").forEach(b => {
      b.addEventListener("click", () => {
        this.settings.pyFuzzy = b.dataset.v === "on";
        this.saveSettings();
        this.renderSettings();
        this.refreshSearch();
      });
    });
    /* 同步开关(布尔值,特殊处理) */
    document.querySelectorAll("#set-sync button").forEach(b => {
      b.addEventListener("click", () => {
        this.settings.sync = b.dataset.v === "on";
        this.saveSettings();
        this.renderSettings();
        if (this.settings.sync) {
          Sync.push();
          Sync.pull().then(applied => { if (applied.length) this.afterPull(applied); });
        }
      });
    });

    const fs = document.getElementById("set-fs");
    const lh = document.getElementById("set-lh");
    fs.addEventListener("input", () => {
      this.settings.fs = +fs.value;
      document.documentElement.style.setProperty("--fs", this.settings.fs + "px");
      document.getElementById("fs-val").textContent = this.settings.fs + "px";
    });
    fs.addEventListener("change", () => this.saveSettings());
    lh.addEventListener("input", () => {
      this.settings.lh = +lh.value;
      document.documentElement.style.setProperty("--lh", (this.settings.lh / 10).toFixed(2));
      document.getElementById("lh-val").textContent = (this.settings.lh / 10).toFixed(2);
    });
    lh.addEventListener("change", () => this.saveSettings());
  },

  /* 拼音/模糊开关变化后:首页搜索框有词则立即按新设置重跑结果 */
  refreshSearch() {
    if (typeof List === "undefined" || !List.initialized) return;
    const inp = document.getElementById("search-input");
    if (inp && inp.value.trim() && List.view === "all") List.runSearch(inp.value.trim());
  },

  /* 首次进入自定义主题:以 sepia 默认色初始化,保证选择器有值、页面立即配色 */
  initCustomColors() {
    this.settings.customColors = {
      accent: "#8a5a2b", bg: "#f3ead8", text: "#3b2f23",
      card: "#fbf6ea", mark: "#ffd54a", verse: "#4a5d8f", topbar: "#f3ead8",
    };
    this.saveSettings();
  },

  renderSettings() {
    const s = this.settings;
    const set = (id, v) => {
      document.querySelectorAll("#" + id + " button").forEach(b =>
        b.classList.toggle("on", b.dataset.v === v));
    };
    set("set-theme", s.theme);
    set("set-han", s.han);
    this.renderCustomFonts();
    set("set-font", this.fontDisplayValue());
    this.applyFontVisibility();
    set("set-pinyin-font", s.pinyinFont || "sans");
    set("set-pinyin", s.pinyin);
    set("set-verse", s.verseColor === false ? "off" : "on");
    set("set-py-search", s.pySearch === false ? "off" : "on");
    set("set-py-fuzzy", s.pyFuzzy === false ? "off" : "on");
    set("set-sync", s.sync !== false ? "on" : "off");
    document.getElementById("set-fs").value = s.fs;
    document.getElementById("set-lh").value = s.lh;
    document.getElementById("fs-val").textContent = s.fs + "px";
    document.getElementById("lh-val").textContent = (s.lh / 10).toFixed(2);
    /* 自定义颜色:同步颜色选择器值 */
    if (s.theme === "custom") {
      const c = s.customColors || {};
      colorKeysForApp.forEach(key => {
        const inp = document.getElementById(colorInputId(key));
        const hexEl = document.getElementById(key + "-hex");
        const val = this.colorToHex(c[key] || this.getDefaultColor(key));
        if (inp) inp.value = val;
        if (hexEl) hexEl.textContent = val;
        this.renderSwatches(key);
      });
    }
    this.toggleCustomColors();
  },

  getDefaultColor(key) {
    const defaults = {
      light: { accent: "#8a5a2b", bg: "#fafaf7", text: "#26241f", card: "#ffffff", mark: "#ffe08a", verse: "#3f5f8f", topbar: "#fafaf7" },
      sepia: { accent: "#8a5a2b", bg: "#f3ead8", text: "#3b2f23", card: "#fbf6ea", mark: "#ffd54a", verse: "#4a5d8f", topbar: "#f3ead8" },
      forest: { accent: "#4a7a52", bg: "#eef2ea", text: "#2e3a2c", card: "#f7faf3", mark: "#d9c877", verse: "#3f7a5f", topbar: "#eef2ea" },
      ocean: { accent: "#3d6d8f", bg: "#eef3f6", text: "#26343d", card: "#f8fbfc", mark: "#e0c878", verse: "#5a7d9a", topbar: "#eef3f6" },
      dark: { accent: "#c99a5e", bg: "#1c1c20", text: "#cfc9bd", card: "#232329", mark: "#6d5a1e", verse: "#9a8fd0", topbar: "#1c1c20" },
      violet: { accent: "#a98fc9", bg: "#201a2c", text: "#c9c2d8", card: "#28213a", mark: "#7d6a2e", verse: "#b3a1e0", topbar: "#201a2c" },
    };
    const derived = { accentSoft: { from: "accent", f: 0.92 }, bgSoft: { from: "bg", f: 0.92 }, cardBorder: { from: "card", f: 0.96 }, textSoft: { from: "text", f: 0.45 } };
    const theme = this.settings && this.settings.theme === "custom"
      ? "sepia" : document.documentElement.dataset.theme;   /* custom 无内建色,回退 sepia 默认 */
    if (derived[key] && defaults[theme]) {
      const base = defaults[theme][derived[key].from];
      if (base) return this.deriveSoftColor(base, derived[key].f);
    }
    if (defaults[theme] && defaults[theme][key]) return defaults[theme][key];
    return "#000000";
  },

  toggleCustomColors() {
    document.querySelectorAll(".custom-color-row").forEach(r => r.hidden = this.settings.theme !== "custom");
  },

  /* 字体选项按本机探测结果显隐(Android 上楷体/仿宋通常不可用;Web/Windows 四种全显,
     iOS 由同一探测自动适配)。探测失败(result=null)时全显,宁多勿缺。 */
  applyFontVisibility() {
    const missing = [];
    document.querySelectorAll("#set-font button").forEach(b => {
      const ok = FontSupport.isSupported(b.dataset.v);
      b.hidden = !ok;
      if (!ok) missing.push(b.textContent.trim());
    });
    const hint = document.getElementById("font-hint");
    if (hint) hint.textContent = missing.length
      ? "作用于阅读页正文;本机不支持:" + missing.join("、")
      : "作用于阅读页正文";
  },

  /* 设置面板字体按钮的选中值:预设走 FontSupport 兜底;自定义未导入本设备显示宋体 */
  fontDisplayValue() {
    const v = this.settings.font || "serif";
    if (CustomFonts.isCustom(v)) return CustomFonts.meta(v) ? v : "serif";
    return FontSupport.effective(v);
  },

  /* 应用正文字体:data-font 切预设(不可用回退宋体);
     自定义字体(cf:<id>)写行内 --content-font(行内样式优先于 data-font 规则),
     文件不在本机时回退宋体(存储值不改) */
  applyContentFont() {
    const root = document.documentElement;
    const v = this.settings.font || "serif";
    if (CustomFonts.isCustom(v)) {
      const fam = CustomFonts.cssFont(v);   /* 已带引号 */
      if (fam) {
        root_set(root, "custom", fam + ", var(--serif)");
      } else {
        root_set(root, "serif", "");
      }
    } else {
      root_set(root, FontSupport.effective(v), "");
    }
    function root_set(root, font, cssVar) {
      root.dataset.font = font;
      root.style.setProperty("--content-font", cssVar);
    }
  },

  /* 自定义字体管理:seg 里的动态按钮 + 管理行(名称/大小/删除) */
  renderCustomFonts() {
    const box = document.getElementById("set-font");
    if (!box) return;
    box.querySelectorAll("button[data-cf]").forEach(b => b.remove());
    const addBtn = document.getElementById("font-add");
    CustomFonts.list.forEach(m => {
      const b = document.createElement("button");
      b.dataset.v = "cf:" + m.id;
      b.dataset.cf = m.id;
      b.textContent = m.name;
      b.title = m.builtin
        ? m.name + "(内置开源字体,OFL 授权,离线可用)"
        : m.name + "(" + (m.size / 1048576).toFixed(1) + " MB,导入于本机)";
      b.classList.add("seg-custom");
      b.addEventListener("click", () => {
        this.settings.font = "cf:" + m.id;
        this.saveSettings();
        this.applyContentFont();
        this.renderSettings();
      });
      box.insertBefore(b, addBtn);
    });
    const row = document.getElementById("custom-font-list");
    if (!row) return;
    row.textContent = "";
    row.hidden = CustomFonts.list.length === 0;
    CustomFonts.list.forEach(m => {
      const item = document.createElement("span");
      item.className = "cf-item";
      const label = document.createElement("span");
      label.textContent = (this.settings.font === "cf:" + m.id ? "✓ " : "")
        + m.name + (m.builtin ? "(内置)" : "(" + (m.size / 1048576).toFixed(1) + " MB)");
      item.appendChild(label);
      if (!m.builtin) {
        const del = document.createElement("button");
        del.type = "button";
        del.dataset.cf = m.id;   /* 由容器事件委托处理 */
        del.textContent = "删除";
        item.appendChild(del);
      }
      row.appendChild(item);
    });
    if (!row._clickBound) {
      row.addEventListener("click", e => {
        const b = e.target.closest("button[data-cf]");
        if (b) this.delCustomFont(b.dataset.cf);
      });
      row._clickBound = true;
    }
  },

  /* 删除自定义字体:当前正在用则切回宋体 */
  async delCustomFont(id) {
    try {
      await CustomFonts.remove(id);
    } catch (e) { toast("删除失败"); return; }
    if (this.settings.font === "cf:" + id) {
      this.settings.font = "serif";
      this.saveSettings();
    }
    this.applyContentFont();
    this.renderSettings();
  },

  /* 解析自定义颜色为完整集合:衍生色在"未被手动覆盖"时跟随主色,偈颂色缺失兜底正文色 */
  resolveCustomColors() {
    const c = { ...(this.settings.customColors || {}) };
    const m = this.settings.customColorsManual || [];
    for (const pk in softMap) {
      const d = softMap[pk];
      if (!d || !c[pk]) continue;
      /* 衍生色缺失必须补(即使 manual 标记了该键——旧数据可能只记了标记没有色值,
         否则 CSS 变量为空,seg 背景等样式失效);未被手动覆盖则跟随主色 */
      if (!c[d.k] || !m.includes(d.k)) c[d.k] = this.deriveSoftColor(c[pk], d.f);
    }
    if (!c.verse || !c.verse.startsWith("#")) c.verse = c.text || "";
    return c;
  },

  /* WCAG 相对亮度(0~1,近似);无法解析返回 null */
  colorLuminance(col) {
    const { r, g, b } = this.hexToRgbObj(col);
    if (r === undefined) return null;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  },

  /* 正文/背景对比度兜底(仅生效值,不改存储):用户自定义 text 与 bg 同为深色
     (或同为浅色)时完全看不清,按背景深浅换成高对比文字色 */
  ensureContrast(c) {
    const bl = this.colorLuminance(c.bg);
    if (bl === null) return c;
    const tl = this.colorLuminance(c.text);
    if (tl !== null && Math.abs(tl - bl) >= 0.22) return c;
    const dark = bl < 0.5;
    const text = dark ? "#e8e4dd" : "#26241f";
    const textSoft = dark ? this.deriveSoftColor(text, 0.62) : this.mixTowardWhite(text, 0.35);
    return { ...c, text, textSoft };
  },

  /* 把完整自定义颜色集写入 CSS 变量(customColors.topbar 存 hex,应用时转 rgba 半透明) */
  applyColorVars(c) {
    c = this.ensureContrast(c);   /* 生效值兜底,存储不变 */
    document.documentElement.style.setProperty("--accent", c.accent || "");
    document.documentElement.style.setProperty("--accent-soft", c.accentSoft || "");
    document.documentElement.style.setProperty("--bg", c.bg || "");
    document.documentElement.style.setProperty("--bg-soft", c.bgSoft || "");
    document.documentElement.style.setProperty("--card", c.card || "");
    document.documentElement.style.setProperty("--card-border", c.cardBorder || "");
    document.documentElement.style.setProperty("--text", c.text || "");
    document.documentElement.style.setProperty("--text-soft", c.textSoft || "");
    document.documentElement.style.setProperty("--mark", c.mark || "");
    document.documentElement.style.setProperty("--verse", c.verse || "");
    const topHex = (c.topbar && c.topbar.startsWith("#")) ? c.topbar : (c.bg || "#f3ead8");
    document.documentElement.style.setProperty("--topbar",
      `rgba(${this.hexToRgb(topHex) || "243,234,216"}, 0.92)`);
  },

  /* 从设置读取、计算衍生色后应用(与 input/色带当前值保持一致) */
  applyCustomColors() {
    const c = this.resolveCustomColors();
    this.settings.customColors = c;
    this.applyColorVars(c);
  },

  /* 色带高亮:标记与当前值相等的预设色块 */
  renderSwatches(key) {
    const inp = document.getElementById(colorInputId(key));
    const cell = inp && inp.closest(".cc-cell");
    if (!cell) return;
    const cur = this.colorToHex((this.settings.customColors || {})[key] || "");
    cell.querySelectorAll(".cc-swatch").forEach(b => {
      b.classList.toggle("on", !!(cur && b.dataset.color.toLowerCase() === cur.toLowerCase()));
    });
  },

  /* 衍生色返回 hex(rgb() 字符串对 <input type=color> 赋值无效,会致色块显示黑色) */
  deriveSoftColor(hex, factor = 0.92) {
    const { r, g, b } = this.hexToRgbObj(hex);
    if (r === undefined) return hex;
    const hx = n => Math.max(0, Math.min(255, Math.round(n * factor))).toString(16).padStart(2, "0");
    return "#" + hx(r) + hx(g) + hx(b);
  },

  /* 向白色混合(变浅),f=混合比例;返回 hex */
  mixTowardWhite(hex, f) {
    const { r, g, b } = this.hexToRgbObj(hex);
    if (r === undefined) return hex;
    const hx = n => Math.max(0, Math.min(255, Math.round(n + (255 - n) * f))).toString(16).padStart(2, "0");
    return "#" + hx(r) + hx(g) + hx(b);
  },

  /* 任意颜色字符串(#hex / rgb())规范为 #hex;无法解析原样返回 */
  colorToHex(col) {
    const { r, g, b } = this.hexToRgbObj(col);
    if (r === undefined) return col;
    const hx = n => n.toString(16).padStart(2, "0");
    return "#" + hx(r) + hx(g) + hx(b);
  },

  hexToRgb(hex) {
    const { r, g, b } = this.hexToRgbObj(hex);
    return r !== undefined ? `${r},${g},${b}` : null;
  },

  hexToRgbObj(hex) {
    let m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (m) return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
    /* 兼容 rgb() 字符串(旧数据中衍生色可能以此形式存储) */
    m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(hex);
    if (m) return { r: +m[1], g: +m[2], b: +m[3] };
    return {};
  },

  saveSettings() {
    Store.setSettings(this.settings);
    if (Reader.book) Reader.updateNav();
  }
};

/* ───── 全局提示 ───── */
let _toastTimer = null;
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

document.addEventListener("DOMContentLoaded", () => App.init());
