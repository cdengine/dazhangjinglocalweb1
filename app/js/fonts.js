/* 预设正文字体的运行时探测。
   Android WebView 通常只有 generic serif/sans 两族可用(楷体/仿宋缺失),
   Windows 四种全有,iOS 有宋/黑/楷(视系统版本)。与其按 UA 猜测平台,
   直接用 canvas 像素比对探测具体字族是否存在——探测结果自动适配任何环境,
   设置面板据此显示/隐藏不支持的字体选项。
   字体栈与 css/style.css 的 --font-kai / --font-fang 保持同步。 */

/* families:仅列具体字族名(generic 族不参与探测);
   generic:true = 字体栈含 generic 族(serif/sans),任何平台都可回退,恒可用 */
const FONT_OPTIONS = [
  { id: "serif", label: "宋体", generic: true },
  { id: "sans",  label: "黑体", generic: true },
  { id: "kai",   label: "楷体",
    families: ["Kaiti SC", "STKaiti", "KaiTi", "DFKai-SB", "Kaiti TC", "AR PL UKai CN"] },
  { id: "fang",  label: "仿宋",
    families: ["FangSong SC", "STFangsong", "FangSong", "FangSong_GB2312"] },
];

const FontSupport = {
  result: null,   /* {serif:true, sans:true, kai:false, ...};null=探测失败(视为全支持) */

  detect() {
    const res = {};
    FONT_OPTIONS.forEach(o => {
      if (o.generic) { res[o.id] = true; return; }
      res[o.id] = o.families.some(f => fontFamilyPresent(f));
    });
    this.result = res;
    return res;
  },

  isSupported(id) {
    if (!this.result || !(id in this.result)) return true;   /* 探测失败时不误伤 */
    return this.result[id] !== false;
  },

  /* 实际生效字体:设置里存的字体在本机不可用时回退宋体(存储值不改,
     同步回支持该字体的设备后原选择自动恢复) */
  effective(id) {
    const v = id || "serif";
    return this.isSupported(v) ? v : "serif";
  },
};

/* canvas 像素比对:分别以 `"候选字族", 基准` 与单独 `基准` 渲染同一段汉字+标点,
   任一 generic 基线下像素不同 → 候选字族存在并参与了绘制;
   三种基准都完全相同 → 每次都回退到基准 = 系统里没有该字体。
   注意:不能只比文本宽度——CJK 汉字在宋/黑/楷中度量一致(全角等宽),必须比对像素。 */
function fontFamilyPresent(family) {
  const TEST = "佛經般若無多。《》";
  const BASELINES = ["monospace", "serif", "sans-serif"];
  const canvas = document.createElement("canvas");
  canvas.width = 640; canvas.height = 96;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const hash = (stack) => {
    ctx.font = "64px " + stack;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#000";
    ctx.fillText(TEST, 4, 72);
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let h = 2166136261;   /* FNV-1a,采样 alpha 通道足以区分不同字形 */
    for (let i = 3; i < d.length; i += 4) {
      h ^= d[i];
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const quoted = '"' + family.replace(/"/g, "") + '"';
  for (const base of BASELINES) {
    if (hash(quoted + ", " + base) !== hash(base)) return true;
  }
  return false;
}
