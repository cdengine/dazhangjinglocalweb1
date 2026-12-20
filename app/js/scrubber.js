/* 快速滚动条:长列表(如 T 藏 2457 部)右侧可拖动跳转。
   拖动时显示当前位置书目气泡;仅当渲染条目 ≥ 200 时出现。 */
const Scrubber = {
  count: 0,
  dragging: false,

  el: () => document.getElementById("scrubber"),
  thumb: () => document.getElementById("scrub-thumb"),
  bubble: () => document.getElementById("scrub-bubble"),

  init() {
    const el = this.el();
    el.addEventListener("pointerdown", e => this.start(e));
    window.addEventListener("pointermove", e => this.move(e));
    window.addEventListener("pointerup", () => this.end());
    window.addEventListener("pointercancel", () => this.end());
    /* 正常滚动时同步滑块位置 */
    window.addEventListener("scroll", () => {
      if (!this.dragging && !el.hidden) this.updateThumb();
    }, { passive: true });
  },

  /* 渲染后调用:count = 当前列表条目数 */
  update(count) {
    const vr = document.getElementById("view-reader");
    /* 阅读页激活时强制隐藏(同步拉取等后台渲染会误唤出,且滚动容器不同) */
    if (vr && !vr.hidden) {
      this.el().hidden = true;
      return;
    }
    this.count = count || 0;
    this.el().hidden = this.count < 200;
    if (!this.el().hidden) this.updateThumb();
  },

  start(e) {
    if (this.el().hidden) return;
    e.preventDefault();
    this.dragging = true;
    try { this.el().setPointerCapture(e.pointerId); } catch (err) { /* 合成事件无 pointerId */ }
    this.move(e);
  },

  move(e) {
    if (!this.dragging) return;
    const rail = this.el().getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientY - rail.top) / Math.max(1, rail.height)));
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo(0, p * maxScroll);

    /* 气泡:当前位置的书 */
    const idx = Math.min(this.count - 1, Math.floor(p * this.count));
    const b = this.bubble();
    b.hidden = false;
    b.style.top = e.clientY + "px";
    const items = document.querySelectorAll(".book-item");
    const it = items[idx];
    if (it) {
      const meta = it.querySelector(".book-meta");
      const id = meta ? meta.textContent.split(" · ")[0] : "";
      b.textContent = (idx + 1) + "/" + this.count + " · " + id + " " +
        it.querySelector(".book-title").textContent;
    } else {
      b.textContent = idx + 1 + "/" + this.count;
    }
    this.updateThumb();
  },

  end() {
    if (!this.dragging) return;
    this.dragging = false;
    this.bubble().hidden = true;
  },

  updateThumb() {
    const el = this.el();
    const rail = el.getBoundingClientRect();
    const doc = document.documentElement;
    const p = doc.scrollTop / Math.max(1, doc.scrollHeight - window.innerHeight);
    const t = this.thumb();
    t.style.top = Math.max(0, p * (rail.height - t.offsetHeight)) + "px";
  },
};
