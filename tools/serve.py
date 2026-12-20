#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CBETA 大藏经阅读器 —— 零依赖静态服务器。

把整个 Books 目录(含 cbeta_epub_* 数据)以只读方式提供:
  - http://127.0.0.1:8000/app/            阅读器首页
  - http://<本机局域网IP>:8000/app/        手机等其它设备访问
  - /cbeta_epub_<release>/<前缀>/<ID>.epub   经书 EPUB(release 如 2026r3)
数据文件(.epub、.json)不做任何加工,直接原样发送;索引 .json 若存在
同名的 .gz 预压缩文件且客户端支持 gzip,则以 Content-Encoding: gzip 提供。

用法: python tools/serve.py [端口, 缺省 8000]
"""
import json
import os
import socket
import sys
import threading
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote


# Windows 控制台默认 cp1252,无法输出中文
if sys.stdout.encoding and "utf" not in sys.stdout.encoding.lower():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr.encoding and "utf" not in sys.stderr.encoding.lower():
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ── 跨设备同步存储 ──────────────────────────────
# 单机多设备(手机/PC/多浏览器)通过本端点共享收藏/书签/高亮/进度。
# 按 key 做 last-write-wins(推送时间戳)。家用局域网,无鉴权。
#
# 【测试隔离陷阱】浏览器 profile(--user-data-dir)只隔离 localStorage,不隔离
# 网络请求:测试页面里任何 Store.set → sync.push() 都会 POST /api/sync 到服务器,
# 污染正式 sync_store.json。跑测试必须用独立存储:
#   CBETA_SYNC_FILE=<临时文件> python tools/serve.py 8001
# 测试 URL 指向 http://localhost:8001,正式 8000 的 sync_store.json 完全不受影响。
SYNC_FILE = os.environ.get("CBETA_SYNC_FILE") or os.path.join(ROOT, "sync_store.json")
_sync_lock = threading.Lock()


def load_sync_store():
    """读同步存储。调用方需持有 _sync_lock(读-改-写整体原子)。"""
    try:
        with open(SYNC_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_sync_store(store):
    """写同步存储(临时文件 + 原子替换)。调用方需持有 _sync_lock。"""
    tmp = SYNC_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(store, f, ensure_ascii=False)
    os.replace(tmp, SYNC_FILE)

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".xhtml": "application/xhtml+xml; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".epub": "application/epub+zip",
    ".ncx": "application/x-dtbncx+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".gz": "application/gzip",
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    # ── 同步 API ──
    # GET  /api/sync              → {key: {t: 时间戳, v: 值}} 全量
    # POST /api/sync  {key: {t, v}} → 按 t 合并(>= 才覆盖),返回 {"ok": true}
    def _sync_json(self, code, obj, extra_headers=()):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for k, v in extra_headers:
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/api/sync"):
            self._sync_json(200, load_sync_store())
            return
        super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/sync"):
            try:
                length = int(self.headers.get("Content-Length", 0))
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                self._sync_json(400, {"error": "bad json"})
                return
            if not isinstance(payload, dict):
                self._sync_json(400, {"error": "bad payload"})
                return
            with _sync_lock:
                store = load_sync_store()
                changed = False
                for k, item in payload.items():
                    if (isinstance(item, dict) and isinstance(item.get("t"), (int, float))
                            and "v" in item):
                        cur = store.get(k)
                        if k == "favs" and isinstance(cur, dict) and isinstance(cur.get("v"), dict) \
                                and isinstance(item.get("v"), dict):
                            # 收藏:按经号并集合并(保留较新的时间戳),避免任一台设备
                            # 清空/减少收藏时把其它设备的收藏整体覆盖;t 取较大者。
                            merged = dict(cur["v"])
                            for bid, ts in item["v"].items():
                                if bid not in merged or (isinstance(ts, (int, float))
                                        and isinstance(merged[bid], (int, float))
                                        and ts > merged[bid]):
                                    merged[bid] = ts
                            store[k] = {"t": max(cur.get("t", 0), item["t"]), "v": merged}
                            changed = True
                        elif not cur or item["t"] >= cur.get("t", 0):
                            store[k] = item
                            changed = True
                if changed:
                    save_sync_store(store)
            self._sync_json(200, {"ok": True})
            return
        self.send_error(404, "No POST here")

    def translate_path(self, path):
        # 去掉查询串与乱码保护
        path = path.split("?", 1)[0].split("#", 1)[0]
        return super().translate_path(unquote(path))

    def send_head(self):
        path = self.translate_path(self.path)
        if self.path in ("/", ""):
            self.send_response(302)
            self.send_header("Location", "/app/")
            self.end_headers()
            return None
        if os.path.isdir(path):
            for name in ("index.html", "index.htm"):
                idx = os.path.join(path, name)
                if os.path.isfile(idx):
                    path = idx
                    break
            else:
                self.send_error(404, "Directory listing disabled")
                return None
        if not os.path.isfile(path):
            self.send_error(404, "File not found: " + self.path)
            return None

        ctype = MIME.get(os.path.splitext(path)[1].lower(),
                         "application/octet-stream")
        st = os.stat(path)

        # 304 协商必须在 send_response(200) 之前判定!
        # send_response 会立刻把状态行写入 socket;若先发 200 再发 304,
        # 客户端会收到"200 + 空 body"的损坏响应 → 浏览器整页空白。
        ims = self.headers.get("If-Modified-Since")
        if ims:
            try:
                since = parsedate_to_datetime(ims).timestamp()
            except (TypeError, ValueError, OverflowError):
                since = None
            if since is not None and st.st_mtime <= since + 1:  # 容差 1s(mtime 有亚秒精度)
                self.send_response(304)
                # no-store 会更新已缓存条目为"不可缓存",促使浏览器丢弃
                # 开发期损坏响应留下的"中毒"缓存副本
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return None

        # 缓存控制:no-store——浏览器一律不缓存,杜绝旧版 JS 与"中毒"缓存问题。
        # 本地场景(重新拉取 500KB EPUB / 3.4MB 索引)开销可忽略。
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Last-Modified", self.date_time_string(st.st_mtime))
        self.send_header("Accept-Ranges", "bytes")

        # 预压缩索引:客户端支持 gzip 时直接发 .gz
        send_path = path
        if (ctype.startswith("application/json")
                and "gzip" in self.headers.get("Accept-Encoding", "").lower()
                and os.path.isfile(path + ".gz")):
            send_path = path + ".gz"
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")

        # os.open 拿到的裸 fd 必须立即关闭,否则每个被服务的文件都会泄漏一个
        # 句柄,导致该文件在服务器进程存活期间被锁定(无法删除/覆盖)。
        fd = os.open(send_path, os.O_RDONLY)
        try:
            fs = os.fstat(fd)
        finally:
            os.close(fd)
        self.send_header("Content-Length", str(fs.st_size))
        self.end_headers()
        return open(send_path, "rb")


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("=" * 56)
    print(" CBETA 大藏经阅读器 (Ctrl+C 退出)")
    print(" 本机访问:   http://127.0.0.1:%d/app/" % port)
    print(" 手机访问:   http://%s:%d/app/" % (lan_ip(), port))
    print(" 数据目录:   %s" % ROOT)
    print("=" * 56)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已退出")


if __name__ == "__main__":
    main()
