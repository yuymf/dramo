#!/bin/bash
# Finder may start Terminal without the user's interactive shell environment.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.lmstudio/bin"
cd "$(dirname "$0")" || exit 1
url=http://127.0.0.1:18589/

dramo_ready() {
  curl -q --noproxy '*' -fs --max-time 1 "$url" | grep -Fq 'name="dramo-local"'
}

start_local_model_service() {
  command -v lms >/dev/null || return 0
  nc -z -w 1 127.0.0.1 1234 2>/dev/null && return 0
  # Leave a running LM Studio server on another port alone.
  if lms server status --json | grep -Eq '"running"[[:space:]]*:[[:space:]]*false'; then
    lms server start --bind 127.0.0.1 --port 1234 || echo "请手动启动 LM Studio。写作和试玩仍可用。"
  fi
}

if dramo_ready; then
  open "$url"
  start_local_model_service
  exit 0
fi

if [[ ! -f serve.mjs || ! -f dist/index.html ]]; then
  echo "未找到工作台文件。请完整解压 Dramo 本机版后再启动。"
  exit 1
fi
if ! command -v node >/dev/null || ! node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  process.exit((major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22 ? 0 : 1);
'; then
  echo "请从 https://nodejs.org 安装 Node.js 22.12 或更高版本，再重新启动 Dramo。"
  exit 1
fi

node serve.mjs &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM HUP
for ((i=0; i<50; i++)); do
  kill -0 "$server_pid" 2>/dev/null || break
  if dramo_ready; then
    echo "请保留本窗口。按 Control + C 停止工作台。"
    open "$url" || echo "请在浏览器打开 $url"
    start_local_model_service
    wait "$server_pid"
    exit $?
  fi
  sleep 0.1
done
echo "工作台没有启动。请检查 18589 端口是否被其他程序占用。"
exit 1
