/* 自定义字体:用户导入本机字体文件(ttf/otf/woff/woff2)作为正文字体。
   主要场景:Android 系统没有楷体/仿宋,用户自带字体文件即可使用。
   字体字节存 IndexedDB(CJK 字体通常 5~20MB,localStorage 装不下),
   启动时注册为 FontFace。字体文件是设备本地的、不参与同步:
   settings 里的 cf:<id> 同步到没有该文件的设备时,App.applyContentFont
   自动回退宋体(存储值不改,在该设备导入同一文件后即恢复)。
   内置开源字体(BUILTIN_FONTS,app/fonts/,OFL 授权)同样注册为 cf:<id>,
   文件随应用分发、全设备可用、不可删除。
   依赖:FontFace + IndexedDB(标准 API,Android WebView / iOS WKWebView 均支持)。 */

const CF_DB = "cbeta-custom-fonts";
const CF_STORE = "fonts";
const CF_MAX = 32 * 1024 * 1024;   /* 32MB 上限(CJK 全量字体约 5~20MB) */

/* 内置开源字体(随应用分发,均 SIL OFL 1.1,授权文件在 app/fonts/):
   file 相对应用根(index.html 所在目录),Web 与 Android assets 路径一致;
   浏览器首次渲染用到时才下载(woff2),未用到不占流量。 */
const BUILTIN_FONTS = [
  { id: "lxgw-kai", name: "霞鶩文楷", family: "CB-LXGW-Kai",
    file: "fonts/LXGWWenKai-Regular.woff2" },
  { id: "noto-serif-tc", name: "思源宋體", family: "CB-NotoSerifTC",
    file: "fonts/NotoSerifTC.woff2" },
  { id: "noto-sans-tc", name: "思源黑體", family: "CB-NotoSansTC",
    file: "fonts/NotoSansTC.woff2" },
];

const CustomFonts = {
  list: [],    /* [{id, name, family, size, t}] 按添加时间 */
  faces: {},   /* id → 注册成功的 FontFace */
  ready: false,

  _open() {
    return new Promise((res, rej) => {
      if (!("indexedDB" in window)) { rej(new Error("浏览器不支持本地存储")); return; }
      const rq = indexedDB.open(CF_DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(CF_STORE);
      rq.onerror = () => rej(rq.error);
      rq.onsuccess = () => res(rq.result);
    });
  },

  isCustom(v) { return typeof v === "string" && v.indexOf("cf:") === 0; },
  meta(v) { const id = v.slice(3); return this.list.find(m => m.id === id) || null; },

  /* 生效用的 CSS 字体族名(引号包裹);null = 该字体当前不可用(未导入/加载失败) */
  cssFont(v) {
    const m = this.meta(v);
    return m && this.faces[m.id] ? '"' + m.family + '"' : null;
  },

  /* 启动时调用:先注册内置开源字体(URL 懒加载,浏览器用到才下载),
     再读出全部已存自定义字体并逐个注册(坏文件跳过) */
  async init() {
    if ("FontFace" in window) {
      for (const f of BUILTIN_FONTS) {
        try {
          const face = new FontFace(f.family, 'url("' + f.file + '")');
          document.fonts.add(face);
          this.faces[f.id] = face;
          this.list.push({ id: f.id, name: f.name, family: f.family, size: 0, builtin: true, t: 0 });
        } catch (e) { console.warn("内置字体注册失败:", f.name, (e && e.message) || e); }
      }
    }
    try {
      const db = await this._open();
      const all = await new Promise((res, rej) => {
        const q = db.transaction(CF_STORE).objectStore(CF_STORE).getAll();
        q.onsuccess = () => res(q.result || []);
        q.onerror = () => rej(q.error);
      });
      for (const e of all) {
        this.list.push({ id: e.id, name: e.name, family: e.family, size: e.size, t: e.t });
        try {
          const face = new FontFace(e.family, e.data);
          await face.load();
          document.fonts.add(face);
          this.faces[e.id] = face;
        } catch (err) { /* 损坏的字体文件跳过,不阻塞其余 */ }
      }
      this.list.sort((a, b) => (a.t || 0) - (b.t || 0));
    } catch (e) { console.warn("自定义字体加载失败:", (e && e.message) || e); }
    this.ready = true;
  },

  /* 校验 + 注册 + 持久化;失败抛异常(调用方 toast) */
  async add(name, buf) {
    if (!("FontFace" in window)) throw new Error("当前浏览器不支持自定义字体");
    if (!buf || !buf.byteLength) throw new Error("文件为空");
    if (buf.byteLength > CF_MAX) throw new Error("文件超过 32MB");
    const id = "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const family = "CF-" + id;   /* 实际 family 用内部 id,显示名任意,避免与系统字体冲突 */
    const face = new FontFace(family, buf);
    await face.load();           /* 非法字体文件在此抛错 */
    const meta = { id, name, family, size: buf.byteLength, t: Date.now() };
    const db = await this._open();
    await new Promise((res, rej) => {
      const rec = Object.assign({}, meta, { data: buf });
      const q = db.transaction(CF_STORE, "readwrite").objectStore(CF_STORE).put(rec, id);
      q.onsuccess = () => res();
      q.onerror = () => rej(q.error);
    });
    document.fonts.add(face);
    this.faces[id] = face;
    this.list.push(meta);
    return meta;
  },

  async remove(id) {
    const m = this.list.find(x => x.id === id);
    if (m && m.builtin) return;   /* 内置字体随应用分发,不可删除 */
    this.list = this.list.filter(m => m.id !== id);
    if (this.faces[id]) {
      try { document.fonts.delete(this.faces[id]); } catch (e) { /* 忽略 */ }
      delete this.faces[id];
    }
    try {
      const db = await this._open();
      await new Promise((res, rej) => {
        const q = db.transaction(CF_STORE, "readwrite").objectStore(CF_STORE).delete(id);
        q.onsuccess = () => res();
        q.onerror = () => rej(q.error);
      });
    } catch (e) { /* 内存状态已移除,磁盘删除失败可忽略 */ }
  },
};
