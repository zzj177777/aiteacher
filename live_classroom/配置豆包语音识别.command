#!/bin/zsh
set -eu
cd "${0:A:h}"
.venv/bin/python setup_asr.py
if launchctl list local.aiteacher.live.8020 >/dev/null 2>&1; then
  launchctl stop local.aiteacher.live.8020
  sleep 2
fi
exec /bin/zsh start.command
