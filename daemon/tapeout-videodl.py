#!/usr/bin/env python3
"""TapeOut Video Daemon - local-only video fetcher for TapeOut extension.

Stdlib only. Binds 127.0.0.1 (default port 7799, deliberately different from
Xiaoer VideoLab's 7788). The browser extension only hands us a public page URL
or a browser-resolved media URL; yt-dlp / curl do the actual fetching.

Environment variables (all optional):
    TAPEOUT_VDL_PORT          listen port                  (default 7799)
    TAPEOUT_VDL_DOWNLOADS     standalone download dir      (default ~/Downloads)
    TAPEOUT_VDL_YT_DLP        yt-dlp binary path           (default auto-detect)
    TAPEOUT_VDL_MAX_HEIGHT    max video height             (default 1080)
    TAPEOUT_VDL_COOKIES_BROWSER  pull cookies from browser  (default off)
    TAPEOUT_VDL_TOKEN         OPTIONAL shared token (default off). Only when
                              explicitly set must state-changing requests send
                              header X-TVD-Token. Default: no token needed.
    TAPEOUT_VDL_TMP_KEEP_DAYS retention for TapePost_tmp files (default 7)
    TAPEOUT_VDL_APP_NAME      notification name
"""
import datetime
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

SERVICE = "tapeout-videodl"
VERSION = "1.0.0"
IS_WINDOWS = sys.platform == "win32"

PORT = int(os.environ.get("TAPEOUT_VDL_PORT", "7799"))
HOST = "127.0.0.1"
DOWNLOADS = Path(os.environ.get("TAPEOUT_VDL_DOWNLOADS", str(Path.home() / "Downloads")))
TMP_DIR = DOWNLOADS / "TapePost_tmp"
MAX_HEIGHT = int(os.environ.get("TAPEOUT_VDL_MAX_HEIGHT", "1080"))
COOKIES_BROWSER = os.environ.get("TAPEOUT_VDL_COOKIES_BROWSER", "").strip()
TOKEN = os.environ.get("TAPEOUT_VDL_TOKEN", "").strip()
KEEP_DAYS = max(1, int(os.environ.get("TAPEOUT_VDL_TMP_KEEP_DAYS", "7")))
APP_NAME = os.environ.get("TAPEOUT_VDL_APP_NAME", "TapeOut 多站视频下载")


def _detect_yt_dlp() -> str:
    nightly = shutil.which("yt-dlp-nightly") or str(Path.home() / ".local" / "bin" / "yt-dlp-nightly")
    if Path(nightly).is_file():
        return nightly
    found = shutil.which("yt-dlp") or ""
    if found:
        return found
    candidates = ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"]
    if IS_WINDOWS:
        local = Path(os.environ.get("LOCALAPPDATA", ""))
        candidates += [str(local / "yt-dlp" / "yt-dlp.exe"),
                       str(local / "Programs" / "yt-dlp" / "yt-dlp.exe")]
    for cand in candidates:
        if Path(cand).is_file():
            return cand
    return "yt-dlp"


YT_DLP = os.environ.get("TAPEOUT_VDL_YT_DLP") or _detect_yt_dlp()

if IS_WINDOWS:
    _STATE = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TapeOut" / "videodl"
    _LOG_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TapeOut" / "videodl"
else:
    _STATE = Path.home() / "Library" / "Application Support" / "TapeOut" / "videodl"
    _LOG_DIR = Path.home() / "Library" / "Logs"
LOG_FILE = _LOG_DIR / "tapeout-videodl.log"
HISTORY_FILE = _STATE / "history.jsonl"
TMP_TOKEN_FILE = _STATE / "token.txt"
_history_lock = threading.Lock()
_active = {}
_active_lock = threading.Lock()
# 1.5.48：进程内「路径预留」与「排队去重」，避免同一秒两个任务算出同一个
# 营业执照_3.mp4 互相覆盖，也避免用户快速点两次把上一条视频重复下载。
_path_lock = threading.Lock()
_reserved = set()
_queue_lock = threading.Lock()
_queued = set()


def log(msg):
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with LOG_FILE.open("a") as f:
            f.write(str(msg) + "\n")
    except Exception:
        pass
    print(msg, flush=True)


def notify(title, msg):
    try:
        t = str(title).replace('"', "'").replace("'", "''")
        m = str(msg).replace('"', "'").replace("'", "''").replace("\n", " ")
        if IS_WINDOWS:
            ps = ("[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null\n"
                  "$t=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]::GetTemplateContent("
                  "[Windows.UI.Notifications.ToastTemplateType]::ToastText02)\n"
                  "$n=$t.GetElementsByTagName('text');$n.Item(0).AppendChild($t.CreateTextNode('%s'))|Out-Null;"
                  "$n.Item(1).AppendChild($t.CreateTextNode('%s'))|Out-Null\n"
                  "$toast=[Windows.UI.Notifications.ToastNotification]::new($t)\n"
                  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('TapeOut').Show($toast)" % (t, m))
            subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                           capture_output=True, timeout=10, creationflags=0x08000000)
        elif shutil.which("osascript"):
            subprocess.run(["osascript", "-e", 'display notification "%s" with title "%s"' % (m, t)],
                           capture_output=True, timeout=5)
    except Exception as e:
        log("notify failed: %s" % e)


def simple_hash(url):
    h = 0
    for c in str(url):
        h = ((h << 5) - h) + ord(c)
        h &= 0xFFFFFFFF
    return "dl_%08x" % abs(h)


def append_history(entry):
    with _history_lock:
        HISTORY_FILE.parent.mkdir(parents=True, exist_ok=True)
        # 1.5.48：旧 id 只按 url 哈希，同一页面重复下载会得到两条同 id 记录。
        entry["id"] = "%s_%s" % (entry.get("id") or "dl_00000000",
                                  datetime.datetime.now().strftime("%H%M%S%f"))
        with HISTORY_FILE.open("a") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def reserve_path(base, ext=".mp4"):
    """原子地预留一个未被占用 / 未被其它任务预留的输出路径。"""
    with _path_lock:
        p = base.with_suffix(ext)
        i = 1
        while p.exists() or str(p) in _reserved:
            i += 1
            p = base.with_name("%s_%d%s" % (base.stem, i, ext))
            if i > 99:
                p = base.with_name("%s_%s%s" % (
                    base.stem, datetime.datetime.now().strftime("%H%M%S%f"), ext))
                break
        _reserved.add(str(p))
        return p


def release_path(p):
    with _path_lock:
        _reserved.discard(str(p))


def try_queue(key):
    with _queue_lock:
        if key in _queued:
            return False
        _queued.add(key)
        return True


def unqueue(key):
    with _queue_lock:
        _queued.discard(key)


def cancel(url):
    with _active_lock:
        proc = _active.get(url)
        if proc and proc.poll() is None:
            proc.kill()
            log("[cancel] %s" % url)
            return True
    return False


PLATFORM_MAP = [
    ("douyin", "抖音"), ("iesdouyin", "抖音"), ("xiaohongshu", "小红书"),
    ("xhslink", "小红书"), ("xhscdn", "小红书"), ("bilibili", "B站"),
    ("b23.tv", "B站"), ("youtube", "YouTube"), ("youtu.be", "YouTube"),
    ("weibo", "微博"), ("zhihu", "知乎"), ("ixigua", "西瓜视频"),
    ("twitter", "X"), ("x.com", "X"), ("vimeo", "Vimeo"),
    ("instagram", "Instagram"), ("tiktok", "TikTok"), ("kuaishou", "快手"),
    ("youku", "优酷"), ("iqiyi", "爱奇艺"), ("facebook", "Facebook"),
    ("reddit", "Reddit"), ("dailymotion", "Dailymotion"),
]


def platform_name(url):
    host = (urlparse(url).hostname or "").lower()
    for key, name in PLATFORM_MAP:
        if key in host:
            return name
    parts = host.replace("www.", "").split(".")
    return parts[0] if parts and parts[0] else "video"


def safe_name(name):
    name = str(name or "video").replace("/", "_").replace("\\", "_")
    name = re.sub(r'[<>:"|?*\x00-\x1f]', "_", name).strip().lstrip(".")
    return (name or "video")[:150]


def clean_tmp():
    """Remove TapePost_tmp files older than KEEP_DAYS (daemon owns its own
    retention because these files are written outside chrome.downloads)."""
    try:
        if not TMP_DIR.is_dir():
            return
        cutoff = datetime.datetime.now().timestamp() - KEEP_DAYS * 86400
        for p in TMP_DIR.iterdir():
            try:
                if p.is_file() and p.stat().st_mtime < cutoff and p.name.startswith("xpost_"):
                    p.unlink()
            except Exception:
                pass
    except Exception as e:
        log("clean_tmp: %s" % e)


_GENERIC_TITLE = re.compile(
    r"^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|首页|发现|推荐|"
    r"登录|主页|你的生活指南|抖音旗下优质视频平台|优质视频平台|"
    r"video|NA|未知|无标题)$", re.I)
_SITE_SUFFIX = re.compile(
    r"[\s_\-—|·]+(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|"
    r"西瓜视频|快手|YouTube|Twitter|X|今日头条)"
    r"([\s_\-—|·]*(你的生活指南|网页版|官网|视频|精选|电脑版)?)?\s*$", re.I)


def clean_title(raw):
    """1.5.47: the file name must be the video page / note title, never a
    site-wide generic title such as 小红书_沪ICP备… (which produced
    小红书_小红书_沪ICP备_20261129.mp4). Returns '' for unusable titles so the
    caller falls back to platform + timestamp. Server-side cleaning also keeps
    older extension builds from producing ugly names."""
    s = re.sub(r"\s+", " ", str(raw or "")).strip()
    s = re.sub(r"[\s_\-—|·]*(沪ICP备|京ICP备|粤ICP备|ICP备|版权所有|©).*$", "", s, flags=re.I).strip()
    s = _SITE_SUFFIX.sub("", s).strip()
    s = re.sub(r"^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣)"
               r"[\s_\-—|·:：]+", "", s, flags=re.I).strip()
    s = s.strip(" \t_—|·-")
    if len(s) < 2 or _GENERIC_TITLE.match(s):
        return ""
    if re.match(r"^(xpost_|dl_|https?://)", s, re.I):
        return ""
    # yt-dlp 的 --output 是模板，标题里的 % 会被当成占位符，统一替换。
    return safe_name(s[:80].replace("%", "_"))


def unique_path(base):
    """Never overwrite an earlier download with the same title."""
    if not base.exists():
        return base
    for i in range(2, 100):
        cand = base.with_name("%s_%d%s" % (base.stem, i, base.suffix))
        if not cand.exists():
            return cand
    return base.with_name("%s_%s%s" % (
        base.stem, datetime.datetime.now().strftime("%H%M%S"), base.suffix))


def out_path(url, dest, title="", ext=".mp4"):
    platform = platform_name(url)
    date = datetime.datetime.now().strftime("%Y%m%d")
    if dest == "tapepost":
        TMP_DIR.mkdir(parents=True, exist_ok=True)
        stem = "xpost_vdl_%s_%s" % (platform, datetime.datetime.now().strftime("%H%M%S"))
        if title:
            stem += "_" + safe_name(title)[:60]
        return TMP_DIR / (safe_name(stem) + ".mp4")
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    # 1.5.47: 标题即文件名，不再加平台前缀与日期；标题不可用时才回退。
    stem = clean_title(title)
    if not stem:
        stem = "%s_%s_%s" % (platform, date, datetime.datetime.now().strftime("%H%M%S"))
    return reserve_path(DOWNLOADS / (safe_name(stem) + ".mp4"), ext)


def run_ytdlp(url, dest, title=""):
    log("[start] %s -> %s" % (url, dest))
    notify(APP_NAME, "开始下载 %s" % url[:70])
    out = out_path(url, dest, title)
    fmt = ("bv*[height<=%d][ext=mp4]+ba[ext=m4a]/"
           "b[height<=%d][ext=mp4]/bv*[height<=%d]+ba/b[height<=%d]/best" %
           (MAX_HEIGHT, MAX_HEIGHT, MAX_HEIGHT, MAX_HEIGHT))
    cmd = [YT_DLP, "--no-playlist", "--playlist-items", "1", "--socket-timeout", "30",
           "--no-mtime", "-f", fmt, "--merge-output-format", "mp4",
           "--replace-in-metadata", "title", r'[\\/:*?"<>|]', "_",
           "--output", str(out.with_suffix("")) + ".%(ext)s"]
    if COOKIES_BROWSER:
        cmd += ["--cookies-from-browser", COOKIES_BROWSER]
    cmd.append(url)
    log("$ " + " ".join(shlex.quote(c) for c in cmd))
    ts = datetime.datetime.now().isoformat()
    ok, filepath, size, err = False, "", 0, ""
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        with _active_lock:
            _active[url] = proc
        try:
            stdout, stderr = proc.communicate(timeout=3600)
        finally:
            with _active_lock:
                _active.pop(url, None)
        tail = (stdout + stderr).strip().splitlines()
        for line in reversed(tail):
            if "[download] Destination:" in line:
                filepath = line.split("Destination:", 1)[1].strip()
                break
            if "has already been downloaded" in line:
                filepath = line.split("]", 1)[1].split(" has already")[0].strip()
                break
            if "[Merger]" in line and "into" in line:
                parts = line.split('"')
                if len(parts) >= 2:
                    filepath = parts[-2]
                    break
        ok = proc.returncode == 0
        if not ok:
            err = tail[-1] if tail else "rc=%d" % proc.returncode
        else:
            # yt-dlp may keep the extension from the extractor; resolve actual file
            if not filepath or not Path(filepath).is_file():
                cands = list(out.parent.glob(out.stem + ".*"))
                filepath = str(cands[0]) if cands else str(out)
            p = Path(filepath)
            if p.is_file():
                size = p.stat().st_size
            else:
                ok, err = False, "输出文件不存在"
        for line in tail[-12:]:
            log("  " + line)
    except subprocess.TimeoutExpired:
        err = "下载超时（1 小时）"
        cancel(url)
    except Exception as e:
        err = str(e)
    if ok:
        log("[done] %s" % filepath)
        notify(APP_NAME + " OK", Path(filepath).name)
        if dest == "tapepost":
            clean_tmp()
    else:
        log("[fail] %s: %s" % (url, err))
        notify(APP_NAME + " 失败", err[:110])
    try:
        append_history({
            "id": simple_hash(url), "url": url,
            "title": safe_name(title or Path(filepath).stem) if filepath else "",
            "filename": Path(filepath).name if filepath else "",
            "filepath": str(Path(filepath).resolve()) if filepath else "",
            "dest": dest, "filesize": size, "timestamp": ts,
            "status": "done" if ok else "failed", "error": "" if ok else err[:300],
        })
    finally:
        release_path(out)
        unqueue(url)


def run_direct(direct_url, referer, filename, page_url, dest):
    log("[start-direct] %s -> %s" % (page_url, dest))
    ext = Path(filename).suffix or ".mp4"
    if ext.lower() not in (".mp4", ".webm", ".mkv", ".mov", ".m4v"):
        ext = ".mp4"
    out = out_path(page_url, dest, clean_title(Path(filename).stem), ext)
    cmd = ["curl", "-fL", "--retry", "2", "--noproxy", "*",
           "-H", "Referer: %s" % referer,
           "-H", "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                 "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
           "-o", str(out), direct_url]
    env = os.environ.copy()
    env.pop("SSL_CERT_FILE", None)
    ts = datetime.datetime.now().isoformat()
    ok, size, err = False, 0, ""
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, env=env)
        with _active_lock:
            _active[page_url] = proc
        try:
            _, stderr = proc.communicate(timeout=3600)
        finally:
            with _active_lock:
                _active.pop(page_url, None)
        ok = proc.returncode == 0 and out.is_file() and out.stat().st_size > 0
        if ok:
            size = out.stat().st_size
        else:
            if out.exists() and out.stat().st_size == 0:
                out.unlink(missing_ok=True)
            lines = (stderr or "").strip().splitlines()
            err = lines[-1] if lines else "curl rc=%d" % proc.returncode
    except subprocess.TimeoutExpired:
        err = "直链下载超时"
        cancel(page_url)
    except Exception as e:
        err = str(e)
    if ok:
        log("[done-direct] %s (%d bytes)" % (out.name, size))
        notify(APP_NAME + " OK", out.name)
        if dest == "tapepost":
            clean_tmp()
    else:
        log("[fail-direct] %s: %s" % (page_url, err))
        notify(APP_NAME + " 失败", err[:110])
    try:
        append_history({
            "id": simple_hash(page_url), "url": page_url,
            "title": clean_title(Path(filename).stem) or Path(filename).stem,
            "filename": out.name if ok else "",
            "filepath": str(out.resolve()) if ok else "", "dest": dest,
            "filesize": size, "timestamp": ts,
            "status": "done" if ok else "failed", "error": "" if ok else err[:300],
        })
    finally:
        release_path(out)
        unqueue(page_url + "|direct")


class Handler(BaseHTTPRequestHandler):
    server_version = "TapeOutVDL/" + VERSION

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-TVD-Token, Range")
        # 1.5.46：Chrome 对「扩展/公网上下文 -> 127.0.0.1」会发私有网络预检，
        # 缺这个头时 POST 可能被浏览器直接拦掉，表现为点了没反应。服务仍只绑回环。
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _guard(self):
        origin = self.headers.get("Origin", "")
        if origin.startswith(("http://", "https://")):
            self.send_response(403)
            self._cors()
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("forbidden: web page origins cannot call this service".encode("utf-8"))
            log("[blocked] web origin %s -> %s" % (origin, self.path))
            return False
        if TOKEN and self.headers.get("X-TVD-Token", "") != TOKEN:
            self.send_response(401)
            self._cors()
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("unauthorized: bad X-TVD-Token".encode("utf-8"))
            return False
        return True

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        raw = self.rfile.read(length).decode("utf-8", "replace")
        return json.loads(raw)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            return self._json({"ok": True, "service": SERVICE, "version": VERSION,
                               "needToken": bool(TOKEN), "maxHeight": MAX_HEIGHT,
                               "downloads": str(DOWNLOADS)})
        if path == "/probe":
            if not self._guard():
                return
            url = parse_qs(urlparse(self.path).query).get("url", [None])[0]
            if not url or not url.startswith(("http://", "https://")):
                return self._json({"has_video": False, "error": "bad url"}, 400)
            cmd = [YT_DLP, "--dump-json", "--no-playlist", "--playlist-items", "1",
                   "--socket-timeout", "20"]
            if COOKIES_BROWSER:
                cmd += ["--cookies-from-browser", COOKIES_BROWSER]
            cmd.append(url)
            try:
                r = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
                if r.returncode == 0 and r.stdout.strip():
                    info = json.loads(r.stdout.splitlines()[0])
                    return self._json({"has_video": True, "title": info.get("title"),
                                       "duration": info.get("duration"),
                                       "extractor": info.get("extractor_key")})
                return self._json({"has_video": False, "error": (r.stderr or "").strip()[:160]})
            except subprocess.TimeoutExpired:
                return self._json({"has_video": False, "error": "probe timeout"})
            except Exception as e:
                return self._json({"has_video": False, "error": str(e)[:160]})
        if path == "/history":
            if not self._guard():
                return
            entries = []
            if HISTORY_FILE.is_file():
                with _history_lock:
                    lines = HISTORY_FILE.read_text(encoding="utf-8", errors="replace").strip().splitlines()
                for line in lines[-60:]:
                    try:
                        entries.append(json.loads(line))
                    except Exception:
                        pass
            return self._json(list(reversed(entries)))
        if path == "/file":
            # 只读端点：仅挡网页 Origin + 目录白名单，不要求令牌。
            # 扩展的离屏文档在 chrome-extension:// 上下文取流，不经页面加载，
            # 避免 X（HTTPS）页面直接嵌 http://127.0.0.1 触发混合内容拦截。
            origin = self.headers.get("Origin", "")
            if origin.startswith(("http://", "https://")):
                self.send_response(403)
                self._cors()
                self.end_headers()
                return
            name = unquote(parse_qs(urlparse(self.path).query).get("name", [""])[0])
            if not name or name != safe_name(name) or "/" in name or "\\" in name:
                return self._json({"error": "bad name"}, 400)
            candidates = [TMP_DIR / name, DOWNLOADS / name]
            target = next((p for p in candidates if p.is_file()), None)
            if not target:
                return self._json({"error": "not found"}, 404)
            try:
                data = target.read_bytes()
            except Exception as e:
                return self._json({"error": str(e)}, 500)
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Accept-Ranges", "none")
            self.end_headers()
            self.wfile.write(data)
            return
        self.send_response(404)
        self._cors()
        self.end_headers()

    def do_POST(self):
        path = urlparse(self.path).path
        if not self._guard():
            return
        try:
            data = self._body()
        except Exception as e:
            return self._json({"error": "bad json: %s" % e}, 400)

        if path == "/cancel":
            return self._json({"cancelled": cancel(data.get("url", ""))})
        if path == "/history-delete":
            clear = data.get("clear", "")
            url = data.get("url", "")
            with _history_lock:
                if HISTORY_FILE.is_file():
                    lines = HISTORY_FILE.read_text(encoding="utf-8", errors="replace").strip().splitlines()
                    kept = []
                    for line in lines:
                        try:
                            e = json.loads(line)
                        except Exception:
                            continue
                        if clear == "all":
                            continue
                        if clear == "failed" and e.get("status") == "failed":
                            continue
                        if url and e.get("url") == url:
                            continue
                        kept.append(line)
                    HISTORY_FILE.write_text(("\n".join(kept) + "\n") if kept else "", encoding="utf-8")
            return self._json({"ok": True})
        if path in ("/open", "/reveal"):
            fp = str(data.get("path", ""))
            p = Path(fp)
            if not p.is_file() or p.parent.resolve() not in (TMP_DIR.resolve(), DOWNLOADS.resolve()):
                return self._json({"error": "path not allowed"}, 400)
            try:
                argv = ["open"] + (["-R"] if path == "/reveal" else []) + [str(p)]
                subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return self._json({"opened": True})
            except Exception as e:
                return self._json({"error": str(e)}, 500)

        if path == "/download":
            url = data.get("url", "")
            if not isinstance(url, str) or not url.startswith(("http://", "https://")):
                return self._json({"error": "url must be http(s)"}, 400)
            dest = "tapepost" if data.get("dest") == "tapepost" else "downloads"
            title = clean_title(data.get("title", ""))
            if not try_queue(url):
                return self._json({"queued": True, "duplicate": True,
                                   "id": simple_hash(url), "dest": dest,
                                   "note": "同一地址正在下载，已忽略重复提交"}, 202)
            threading.Thread(target=run_ytdlp, args=(url, dest, title), daemon=True).start()
            return self._json({"queued": True, "id": simple_hash(url), "dest": dest}, 202)
        if path == "/download-direct":
            direct = data.get("url", "")
            if not isinstance(direct, str) or not direct.startswith(("http://", "https://")):
                return self._json({"error": "url must be http(s)"}, 400)
            page = data.get("pageUrl") or direct
            referer = str(data.get("referer", ""))[:300]
            filename = safe_name(data.get("filename") or "video.mp4")
            dest = "tapepost" if data.get("dest") == "tapepost" else "downloads"
            if not try_queue(page + "|direct"):
                return self._json({"queued": True, "duplicate": True,
                                   "id": simple_hash(page), "dest": dest,
                                   "note": "同一地址正在下载，已忽略重复提交"}, 202)
            threading.Thread(target=run_direct,
                             args=(direct, referer, filename, page, dest), daemon=True).start()
            return self._json({"queued": True, "id": simple_hash(page), "dest": dest}, 202)
        self.send_response(404)
        self._cors()
        self.end_headers()

    def log_message(self, fmt, *args):
        log("http: " + (fmt % args))


def main():
    _STATE.mkdir(parents=True, exist_ok=True)
    if TOKEN:
        try:
            TMP_TOKEN_FILE.write_text(TOKEN + "\n", encoding="utf-8")
        except Exception:
            pass
    clean_tmp()
    log("%s v%s listening on http://%s:%d (yt-dlp: %s, token: %s)" %
        (SERVICE, VERSION, HOST, PORT, YT_DLP, "on" if TOKEN else "off"))
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
