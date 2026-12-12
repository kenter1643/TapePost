#!/usr/bin/env bash
# 卸载 TapeOut 多站视频下载 daemon（保留下载记录与设置）。
set -euo pipefail
LABEL="com.tapeout.videodl"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [[ -f "$PLIST" ]]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "✓ 已卸载 $LABEL（下载记录与令牌保留）"
else
  echo "未发现已安装的服务"
fi
