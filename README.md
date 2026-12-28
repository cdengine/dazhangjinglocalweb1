# CBETA 大藏经网页阅读器

本地运行的网页版大藏经阅读器。纯静态前端(无框架、无构建步骤),数据来自本目录下的
CBETA release(当前 **2026r3**,4919 部,`cbeta_epub_2026r3/`)。一个目录即整套应用,PC / 手机 / 折叠屏自适应。
Android APP版本（在此基础上的套壳版本，离线可用）https://github.com/cdengine/dazhangjingandroid1

## 截图

<table>
<tr>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_102943.jpg" width="280" alt="经书列表"><br><b>经书列表</b><br>全部 / 收藏 / 最近阅读 · 藏别筛选</td>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_103004.jpg" width="280" alt="阅读页 · 注音"><br><b>阅读 · 注音</b><br>全文拼音注音</td>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_103020.jpg" width="280" alt="设置面板"><br><b>设置</b><br>主题 · 繁简 · 注音 · 拼音字体</td>
</tr>
<tr>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_103033.jpg" width="280" alt="阅读页 · 简体"><br><b>阅读 · 简体</b><br>繁简切换</td>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_103129.jpg" width="280" alt="佛学词典"><br><b>佛学词典</b><br>丁福保《佛學大辭典》31,366 词条</td>
<td width="33%" align="center"><img src="docs/Screenshot_20261220_103222.jpg" width="280" alt="设置"><br><b>设置</b><br>宽屏显示，设置</td>
</tr>
</table>

## 功能

- **经书列表**(缺省页面):全部 / 收藏 / 最近阅读 三个标签;**藏别筛选**(默认 T 大正藏,
  可选 X/B/J/ZW/其他/全部,选择持久化);按藏别浏览时一次全量渲染(无需"加载更多");
  长列表(≥200 条)右侧有**快速滚动条**,拖动直接跳转并显示当前位置的书目气泡;
  **位置记忆**:打开某部经书后返回(阅读页「返回」或浏览器返回键),列表停留在离开时的
  滚动位置与分页(搜索/收藏/最近阅读各标签同理),不必重新定位
- **搜索**:经名、经号、作者、章节名;支持**部分+部分模糊匹配**(如"法华"可搜到"妙法蓮華經");
  自动处理繁简体(输入简体也能搜到繁体经书);**搜索范围跟随藏别筛选**(如选 T 大正藏只在大正藏内
  搜索,搜索中切换藏别自动按新范围重跑);
  **拼音搜索**:直接输入拼音搜经名/作者(如 `yujia`→瑜伽),兼容多音字(`bore`/`banruo` 均命中"般若")、
  **模糊拼音**(不分平翘舌 zh/z、sh/s 与前后鼻音 n/ng,`si` 也能搜到 shī,`can` 搜到"禪")、
  **未输完也能匹配**(`yuj`/`yuji`→瑜伽),精确命中始终排在模糊/半命中之前;
  设置中「拼音搜索 / 模糊拼音」两个开关可关(关闭后仅按经号匹配字母,切换时当前结果即时刷新);
  **搜索记录**下拉面板:点击重搜、逐条删除、顶部「清空全部」;只记录有结果的查询,
  逐字输入的中间态自动合并为最终词(输入 yu→yuj→yujia 只留 `yujia`)
- **繁简切换**:阅读时一键切换(OpenCC 转换,含完整词典)
- **生僻字注音**:关闭 / 生僻字(按语料频率表)/ 全部 三种模式,拼音(带声调)标注于字上方
- **阅读器**:卷切换、章节目录抽屉、字号/行距调节、6 套主题(浅色/米色/绿野/清泉/暗夜/紫夜)+
  自定义颜色(背景/正文/强调/偈颂/顶栏等 11 项可调)、记忆阅读进度;底部工具栏可折叠
- **字体**:正文可选宋 / 黑 / 楷 / 仿宋,内置开源字体(霞鶩文楷、思源宋體、思源黑體,SIL OFL),
  支持导入本机字体文件(ttf/otf/woff/woff2,仅存本机);依系统环境自动显隐不可用字体
- **书签 / 收藏 / 高亮**:保存于浏览器 localStorage(本设备),高亮可跨页面跳转、删除
- **正文图片**:EPUB 内插图(约 6% 经书)从 zip 提取为 blob URL 渲染,自适应宽度
- **偈颂诗歌排布**:偈颂每行独立成行(每行含两小句),可配置着色(设置中"偈颂着色",默认开启)
- **佛学词典**:内置丁福保《佛學大辭典》(31,366 词条,公有领域)。**首页顶栏「词典」按钮**
  直接打开词典面板(搜索框有内容时以其为查询词);阅读时选中文字 → 弹出「词典」按钮查词,
  或打开面板直接搜索;精确→最长子串→相关词条三级匹配,支持繁简;面板可拖动,含查词历史芯片
- **跨设备同步**(设置中可开关,默认开启):手机 / PC / 多浏览器通过本机服务器的
  `/api/sync` 端点共享收藏、书签、高亮、阅读进度与设置(按 key 时间戳合并,家用局域网无鉴权;
  数据存于 `sync_store.json`;纯静态部署时自动降级为仅本地)
- **书签集中管理**:首页「书签」标签按书分组展示全部书签,默认折叠、点击书名展开,
  点击书签直接跳转到对应位置
- **自适应**:PC 宽屏、手机竖屏、折叠屏安全区均适配

## 快速开始

方式一(推荐):双击 `start-server.cmd`(内部调用 `start-server.ps1`:
自动清理占用端口的进程和残留的 serve.py 进程 → 启动服务器 → 打开浏览器)。

方式二:

```bat
python tools\serve.py [端口, 默认 8000]
```

然后访问 **http://127.0.0.1:8000/app/**

**手机访问**:手机与本机连同一 Wi-Fi,打开启动时命令行打印的地址
(形如 `http://192.168.x.x:8000/app/`)。

## 目录结构

```
Books/
├── app/                      ← 前端应用(可整体部署)
│   ├── index.html            单页应用
│   ├── css/style.css         主题与响应式样式
│   ├── js/
│   │   ├── main.js           路由、设置、主题
│   │   ├── list.js           列表页
│   │   ├── search.js         搜索(懒加载索引)
│   │   ├── reader.js         阅读器(JSZip 解包 EPUB)
│   │   ├── dict.js           佛学词典(查词/历史/注音)
│   │   ├── fonts.js          字体环境探测
│   │   ├── custom_fonts.js   内置/自定义字体
│   │   ├── convert.js        繁简转换(懒加载 OpenCC)
│   │   ├── pinyin.js         注音(懒加载 pinyin-pro)
│   │   ├── storage.js        localStorage 持久化
│   │   ├── sync.js           跨设备同步(LWW)
│   │   ├── release.js        ← 构建脚本生成:当前 release 信息
│   │   ├── common_chars.js   ← 构建脚本生成:高频字表
│   │   └── vendor/           第三方库(JSZip/OpenCC/pinyin-pro)
│   ├── fonts/                内置开源字体(woff2,含 OFL 授权文件)
│   ├── data/
│   │   ├── index_<release>.json(.gz)  ← 构建生成:搜索索引
│   │   ├── dict_dfb.json(.gz)         ← 构建生成:丁福保佛學大辭典
│   │   ├── rare_pinyin.json(.gz)      ← 构建脚本生成:全量汉字读音表
│   │   └── buddhist_terms.json(.gz)   ← 构建脚本生成:佛经词级读音表
│   └── tests/                冒烟测试(smoke.html)与回归测试(regression-*.html)
├── tools/
│   ├── build_index.py        索引构建(动态发现最新 release)
│   ├── build_dict.py         词典数据构建
│   ├── build_pinyin.py       汉字读音表构建
│   ├── build_buddhist_terms.py  佛经词表构建
│   ├── serve.py              零依赖静态服务器(含 /api/sync)
│   └── dict-src/             构建源数据(词典/Unihan/NTI,仅重建时需要)
├── start-server.cmd / .ps1   一键启动(自动清理残留进程)
├── docs/                     README 截图
└── cbeta_epub_2026r3/        只读数据(EPUB + filelist)
```

## 常见操作

### 更新数据(CBETA 发布新版本,如 2027r1)

1. 从 CBETA 官网下载新的 release 压缩包(如 `cbeta_epub_2027r1`),解压到本目录,
   得到 `cbeta_epub_2027r1/`(与旧版本目录平级)
2. 重新生成索引(自动发现并选用**最新**版本,也可手动指定):

   ```bat
   python tools\build_index.py            rem 自动取最新 release
   python tools\build_index.py cbeta_epub_2027r1   rem 或指定目录
   ```

   脚本会:扫描全部 EPUB 建立 经号→目录 映射 → 解析 filelist → 提取每本书 toc.ncx 章节 →
   输出 `app/data/index_<版本>.json`(gzip 预压缩)、`app/js/release.js`、`app/js/common_chars.js`
3. 重启服务器(双击 `start-server.cmd` 即可,会自动清理旧进程)
4. 刷新浏览器 —— 列表、搜索、阅读全部基于新版本

说明:
- 旧版本目录(如 `cbeta_epub_2026r3/`)可以保留(占磁盘)或删除;程序只服务当前选中的版本
- 经号在各版本间稳定,你的书签/收藏/高亮/进度**无需任何处理**,自动继续有效
- 同步数据(`sync_store.json`)与版本无关,无需清理

### 常见问题

| 现象 | 处理 |
|---|---|
| 打开空白/异常 | 双击 `start-server.cmd` 重启(自动杀旧进程);浏览器 Ctrl+F5 强刷一次 |
| 端口被占用 | 脚本会自动清理,若手动起服务报错,先关掉旧窗口 |
| 手机打不开 | 确认手机与电脑同一 Wi-Fi,用启动时打印的 `http://<电脑IP>:8000/app/` |
| 想重置数据 | 删 `sync_store.json` 清同步数据;浏览器"清除网站数据"清本地书签等 |

## 测试

冒烟测试(smoke)与回归测试(`app/tests/regression-*.html`)均可用 Edge headless 运行:

```bat
python tools\serve.py
"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new ^
  --user-data-dir=%TEMP%\edge-test --dump-dom --virtual-time-budget=45000 ^
  "http://127.0.0.1:8000/app/tests/smoke.html"
```

或直接浏览器打开 `http://127.0.0.1:8000/app/tests/smoke.html` 查看结果。
**注意**:headless 必须加 `--user-data-dir=<临时目录>` 隔离 localStorage,否则测试状态跨运行残留;
会写存储的测试应配合独立 sync 存储(`CBETA_SYNC_FILE` 环境变量 + 独立端口),避免污染正式数据。

## 部署说明

- 应用与数据目录需保持平级:`app/` 与 `cbeta_epub_*` 在同一目录下(服务器只读发送,
  数据不落前端之外)。
- 整套目录放到任意静态服务器(nginx / python http.server / 内网盘)即可;
  同步功能依赖 `serve.py` 的 `/api/sync` 端点,纯静态部署时自动降级为仅本地。

## 技术要点

- EPUB 为 EPUB 2.0 标准 zip:浏览器端用 JSZip 解包,读取 `OEBPS/content.opf`
  (标题/作者/spine)与 `toc.ncx`(章节)。
- 正文 XHTML 保留原结构渲染(`div.juan`、`p.h2`、`div.pre`、`span.note-inline` 等),
  内联样式(margin-left/text-indent)原样生效。
- 搜索索引 15MB JSON,服务器按 `Content-Encoding: gzip` 预压缩提供(3.4MB)。
- 服务器发送 `Cache-Control: no-store`,浏览器永不缓存,改代码后刷新即生效,无"旧版缓存"问题。
- 高亮按"文本定位"而非坐标存储,繁简/注音切换重渲染后仍能恢复。
- 生僻字表由构建脚本按语料抽样频率生成(前 1500 常用字)。
