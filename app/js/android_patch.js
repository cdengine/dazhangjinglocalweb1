/* Android 专用补丁(仅注入 Android 版 index.html,Web 版源文件不含此脚本)。
   由 tools/build_android.py 在拷贝 app/ 时插入。职责:
   1. 默认关闭跨设备同步(纯离线;可配置局域网 serve.py 地址后开启)
   2. 可配置同步服务器地址(存 localStorage cbeta.syncUrl)
   3. 系统返回键导航 shim(window.appBack),配合原生 onBackPressed
   4. 与原生壳的 JS bridge 通信(window.AndroidBridge.exit) */
(function () {
  "use strict";

  /* ── 1. 默认关闭同步 ─────────────────────────────
     覆盖 Store.getSettings 默认值:Android 上默认 sync=false(纯本地)。
     Web 版默认行为(配合 serve.py 局域网同步)不受影响,因为此脚本仅存在于 Android 版。 */
  const _origGetSettings = Store.getSettings.bind(Store);
  Store.getSettings = function () {
    const s = _origGetSettings();
    if (!("sync" in s)) s.sync = false;   /* 首次启动默认离线 */
    return s;
  };

  /* ── 2. 可配置同步服务器地址 ─────────────────────
     Sync.URL 原本是 appBase()+../api/sync(Web 版同目录)。Android 本地无该端点,
     改为读 localStorage 的 cbeta.syncUrl;为空则同步静默失败(现有 try/catch 处理)。 */
  const SYNC_URL_KEY = "cbeta.syncUrl";
  Object.defineProperty(Sync, "URL", {
    configurable: true,
    get() {
      try { return localStorage.getItem(SYNC_URL_KEY) || ""; }
      catch (e) { return ""; }
    }
  });
  /* Sync.enabled 依赖 App.settings.sync;默认已置 false。若用户在设置里打开同步但
     未配置地址,URL 为空 → fetch("") 失败 → 静默降级,不影响本地。 */

  /* ── 3. 返回键导航 shim ─────────────────────────
     维护一个 JS 侧 hash 历史栈(WebView 的 Web 历史对 hash 变更不可靠)。
     window.appBack():
       - 阅读页(#/read/...) → 回首页
       - 首页 → 通知原生退出
     原生 onBackPressed 调用 evaluateJavascript("window.appBack()") 即可。 */
  const historyStack = [];
  const origHash = location.hash;
  historyStack.push(origHash);
  window.addEventListener("hashchange", () => {
    const cur = location.hash;
    if (historyStack[historyStack.length - 1] !== cur) historyStack.push(cur);
  });

  window.appBack = function () {
    /* 弹出当前页,回到上一页 */
    if (historyStack.length > 1) historyStack.pop();
    const prev = historyStack[historyStack.length - 1];
    if (prev !== location.hash) {
      location.hash = prev || "#/";
      return true;   /* 已处理:停留在 WebView */
    }
    /* 已在首页:通知原生退出 */
    if (window.AndroidBridge && window.AndroidBridge.exit) {
      window.AndroidBridge.exit();
    }
    return false;
  };
})();
