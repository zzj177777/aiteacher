#!/bin/zsh
set -eu
cd "${0:A:h:h}"
base=http://127.0.0.1:8020
job=local.aiteacher.live.8020
mkdir -p .verification
if [[ ! -f dist/teaching-tools/widget.js ]]; then
  export PATH="$PWD/../../work/aiteacher-tools/node-v22.21.1-darwin-arm64/bin:$PATH"
  npm run build:tools || echo '教学工具未构建，课堂仍可使用文字板书。'
fi
if ! launchctl list "$job" >/dev/null 2>&1; then
  if lsof -nP -iTCP:8020 -sTCP:LISTEN >/dev/null; then
    echo "8020 已占用，未修改其他服务。";exit 1
  fi
  launchctl submit -l "$job" -o "$PWD/.verification/live.log" -e "$PWD/.verification/live.err" -- /bin/zsh -c '
    cd "$1" || exit 1
    exec "$PWD/live_classroom/.venv/bin/python" -m uvicorn live_classroom.server:app --host 127.0.0.1 --port 8020 --no-access-log --ws-max-size 65536
  ' live "$PWD"
fi
for i in {1..25};do
  if curl -fsS "$base/lesson" 2>/dev/null | grep -q beats; then
    echo "$base"
    if [[ ${1:-} != --no-open ]]; then open "$base"; fi
    exit 0
  fi
  sleep 1
done
echo "未就绪，请检查 .verification/live.err";exit 1
