/* 跨设备同步:通过本地服务器的 /api/sync 端点,按 key 做 last-write-wins。
   同步数据:settings / favs / hls / history / recent / pos.<书号> / bms.<书号>
   服务器不可用时(如纯静态部署)静默降级为本地存储。

   【LWW 语义】syncts[key] 记录"本地最后一次触碰该 key 的时间"(修改或成功推送)。
   本地任何写入都先占位 syncts[key]=now,因此服务器上的旧值不会在 pull 时
   覆盖本地刚修改的新值(即使未及推送就刷新)——否则会出现"偈颂着色设置后
   一刷新就失效"。跨设备时,服务器上更新的值(t 更大)仍会正常拉取。
   favs 例外:收藏是"集合",每次拉取都做并集合并(不受时间 gate 限制)。 */
const Sync = {
  /* 需要同步的键:精确键 + 前缀 */
  dirty: new Set(),
  timer: null,
  applying: false,

  get URL() { return appBase() + "../api/sync"; },

  enabled() {
    return App && App.settings && App.settings.sync !== false;
  },

  isSyncKey(k) {
    return k === "settings" || k === "favs" || k === "hls" || k === "history" || k === "recent"
      || k.startsWith("pos.") || k.startsWith("bms.");
  },

  deviceId() {
    let id = localStorage.getItem("cbeta.device");
    if (!id) {
      id = uid();
      localStorage.setItem("cbeta.device", id);
    }
    return id;
  },

  /* 每次写入(Store.set)都会调用;去抖后批量推送。
     同时把本地修改时间持久化到 syncts,作为 pull 时"本地为最新"的依据。 */
  markDirty(k) {
    if (this.applying || !this.enabled() || !this.isSyncKey(k)) return;
    this.dirty.add(k);
    const syncts = this.syncts();
    syncts[k] = Date.now();
    this.saveSyncts(syncts);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push(), 1500);
  },

  async push() {
    if (!this.enabled() || !this.dirty.size) return;
    const payload = {};
    this.dirty.forEach(k => {
      let v = null;
      try { v = JSON.parse(localStorage.getItem("cbeta." + k)); } catch (e) { return; }
      payload[k] = { t: Date.now(), v };
    });
    try {
      const r = await fetch(this.URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (r.ok) {
        const syncts = this.syncts();
        for (const k in payload) syncts[k] = payload[k].t;
        this.saveSyncts(syncts);
        this.dirty.clear();
      }
    } catch (e) {
      /* 服务器不可达:保留脏键;本地修改时间已持久化,刷新后仍不会被旧值覆盖 */
    }
  },

  syncts() {
    try { return JSON.parse(localStorage.getItem("cbeta.syncts")) || {}; }
    catch (e) { return {}; }
  },
  saveSyncts(s) { localStorage.setItem("cbeta.syncts", JSON.stringify(s)); },

  /* 收藏集合合并:并集,按经号保留较新的时间戳。
     任一端为空/非对象/数组时按空集处理。 */
  mergeFavs(a, b) {
    const isObj = x => x && typeof x === "object" && !Array.isArray(x);
    const out = {};
    if (isObj(a)) for (const id in a) out[id] = a[id];
    if (isObj(b)) for (const id in b) {
      const ta = out[id];
      if (ta === undefined) out[id] = b[id];
      else if (typeof b[id] === "number" && typeof ta === "number" && b[id] > ta) out[id] = b[id];
    }
    return out;
  },

  /* 拉取远端较新的数据。返回本次应用了哪些键。 */
  async pull() {
    if (!this.enabled()) return [];
    try {
      const r = await fetch(this.URL);
      if (!r.ok) return [];
      const store = await r.json();
      const syncts = this.syncts();
      const applied = [];
      let repushFavs = false;
      this.applying = true;
      try {
        for (const k in store) {
          const item = store[k];
          if (!item || typeof item.t !== "number" || !this.isSyncKey(k)) continue;
          if (k === "favs") {
            /* 收藏是"集合",每次拉取都做并集合并(按经号保留较新的时间戳),
               而非整值覆盖——否则任一端为空/较少时会把另一端的收藏整体清空
               (表现为"点收藏显示为空")。不受时间 gate 限制,保证服务器上的
               收藏总能并进本地。 */
            const before = localStorage.getItem("cbeta.favs");
            let local = {};
            try { local = before ? JSON.parse(before) : {}; } catch (e) {}
            const merged = this.mergeFavs(local, item.v);
            const mergedRaw = JSON.stringify(merged);
            if (mergedRaw !== before) {
              localStorage.setItem("cbeta.favs", mergedRaw);
              applied.push(k);
            }
            /* 合并结果与远端不一致(远端是更空的旧数据)→ 回推并集给服务器,自愈。
               判断放在"本地变化"之外:即使本地未变,只要并集 != 服务器,就回推修复。 */
            if (mergedRaw !== JSON.stringify(item.v)) repushFavs = true;
            syncts[k] = Math.max(syncts[k] || 0, item.t);
            continue;
          }
          /* 服务器值只有在比"本地最后触碰时间"更新时才应用——本地刚改的值
             (即使未推送成功)不会被服务器旧值覆盖。 */
          if (item.t > (syncts[k] || 0)) {
            localStorage.setItem("cbeta." + k, JSON.stringify(item.v));
            applied.push(k);
            syncts[k] = item.t;
          }
        }
      } finally {
        this.applying = false;
      }
      if (applied.length) this.saveSyncts(syncts);
      if (repushFavs) {
        this.dirty.add("favs");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.push(), 500);
      }
      return applied;
    } catch (e) {
      return [];
    }
  },
};
