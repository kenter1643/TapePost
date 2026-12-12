#!/usr/bin/env bash
# TapeOut 多站视频下载 daemon 安装脚本（macOS / launchd）。
# 只装本机的 Python 标准库服务，不改浏览器扩展权限。
set -euo pipefail

if [[ "$(uname)" != "Darwin" ]]; then
  echo "本脚本仅支持 macOS（launchd）。Linux/Windows 可直接运行：python3 daemon/tapeout-videodl.py" >&2
  exit 1
fi

LABEL="com.tapeout.videodl"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="$ROOT/daemon/tapeout-videodl.py"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
STATE="$HOME/Library/Application Support/TapeOut/videodl"
LOGDIR="$HOME/Library/Logs"

if [[ -x /usr/bin/python3 ]]; then PYTHON=/usr/bin/python3; else PYTHON="$(command -v python3 || true)"; fi
[[ -n "$PYTHON" ]] || { echo "未找到 python3" >&2; exit 1; }

YT_DLP="$(command -v yt-dlp-nightly || command -v yt-dlp || true)"
if [[ -z "$YT_DLP" ]]; then
  echo "未找到 yt-dlp。请先安装：brew install yt-dlp ffmpeg" >&2
  exit 1
fi

mkdir -p "$STATE" "$LOGDIR" "$HOME/Library/LaunchAgents"

# 1.5.44：本机回环服务默认免令牌，装好端口 7799 直接可用。
# 服务只绑 127.0.0.1 且拒绝网页 Origin；令牌仅作可选增强——只有显式设置
# TAPEOUT_VDL_TOKEN 时才写入 plist 并要求扩展填令牌，兼容旧部署。
TOKEN="${TAPEOUT_VDL_TOKEN:-}"
if [[ -n "$TOKEN" ]]; then
  echo "$TOKEN" > "$STATE/token.txt"
  chmod 600 "$STATE/token.txt"
else
  rm -f "$STATE/token.txt" 2>/dev/null || true
fi

PORT="${TAPEOUT_VDL_PORT:-7799}"
MAX_HEIGHT="${TAPEOUT_VDL_MAX_HEIGHT:-1080}"
COOKIES="${TAPEOUT_VDL_COOKIES_BROWSER:-}"

if launchctl list | grep -q "$LABEL" 2>/dev/null; then
  echo "→ 发现旧服务，先卸载"
  launchctl unload "$PLIST" 2>/dev/null || true
fi

ENV_XML="    <key>PATH</key><string>$(dirname "$YT_DLP"):/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>HOME</key><string>$HOME</string>
    <key>TAPEOUT_VDL_PORT</key><string>$PORT</string>
    <key>TAPEOUT_VDL_MAX_HEIGHT</key><string>$MAX_HEIGHT</string>
    <key>TAPEOUT_VDL_YT_DLP</key><string>$YT_DLP</string>"
if [[ -n "$TOKEN" ]]; then
  ENV_XML+=$'\n'"    <key>TAPEOUT_VDL_TOKEN</key><string>$TOKEN</string>"
fi
if [[ -n "$COOKIES" ]]; then
  ENV_XML+=$'\n'"    <key>TAPEOUT_VDL_COOKIES_BROWSER</key><string>$COOKIES</string>"
fi

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>$LABEL</string>
    <key>ProgramArguments</key>
    <array><string>$PYTHON</string><string>$SERVER</string></array>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><true/>
    <key>ThrottleInterval</key><integer>5</integer>
    <key>StandardOutPath</key><string>$LOGDIR/tapeout-videodl.out.log</string>
    <key>StandardErrorPath</key><string>$LOGDIR/tapeout-videodl.err.log</string>
    <key>EnvironmentVariables</key>
    <dict>
$ENV_XML
    </dict>
</dict>
</plist>
PLIST

launchctl load "$PLIST"

echo "→ 等待服务启动…"
for _ in $(seq 1 12); do
  if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    echo "✓ daemon 已启动：http://127.0.0.1:$PORT（默认免令牌，端口填 7799 即可直接用）"
    if [[ -n "$TOKEN" ]]; then
      echo "  你设置了可选令牌，请在扩展面板填："
      echo "  $TOKEN"
    fi
    echo "  日志：$LOGDIR/tapeout-videodl.log"
    exit 0
  fi
  sleep 0.5
done
echo "✗ daemon 未启动。请查看：$LOGDIR/tapeout-videodl.err.log" >&2
exit 1
