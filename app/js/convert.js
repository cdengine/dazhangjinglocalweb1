/* 繁简转换:懒加载 OpenCC(约 1.2MB,首次切换时加载) */
let _t2s = null, _s2t = null, _prom = null, _loaded = false;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("加载失败: " + src));
    document.head.appendChild(s);
  });
}

async function ensureOpenCC() {
  if (_loaded && _t2s && _s2t) return;
  if (!_prom) {
    _prom = loadScript("js/vendor/opencc.js").then(() => {
      _t2s = OpenCC.Converter({ from: "tw", to: "cn" });
      _s2t = OpenCC.Converter({ from: "cn", to: "tw" });
      _loaded = true;
    }).catch(err => { _prom = null; _loaded = false; throw err; });
  }
  await _prom;
  /* 兜底:等库加载后额外等待初始化 */
  if (!_loaded) {
    await new Promise(r => setTimeout(r, 500));
  }
}

/* 无库时的兜底:原样返回 */
function t2s(t) { return _t2s ? _t2s(t) : t; }
function s2t(t) { return _s2t ? _s2t(t) : t; }

/* 检查 OpenCC 是否可用 */
function isOpenCCReady() { return !!_loaded && !!_t2s && !!_s2t; }
