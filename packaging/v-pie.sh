#!/bin/sh
# V-Pie launcher (installed as /usr/bin/v-pie)
#   v-pie          open the V-Pie window (starts the engine inside the app)
#   v-pie serve    run the engine only, in the foreground (servers, systemd user service)
#   v-pie web      start the engine in the background and open it in your browser
#   v-pie stop     stop a background engine started with 'v-pie web'
#   v-pie status   show whether a background engine is running
set -e
APP=/opt/v-pie
BIN="$APP/electron/v-pie"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/v-pie"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/v-pie"

engine_env() {
  mkdir -p "$DATA" "$CONF"
  [ -f "$CONF/env" ] || { umask 077; cat > "$CONF/env" <<'ENV'
# V-Pie settings. Prefer adding API keys in the app: Models & Keys.
PORT=4747
DAILY_BUDGET_USD=20
TASK_BUDGET_USD=2
MAX_PARALLEL_AGENTS=4
SANDBOX=local
ENV
  }
  set -a; . "$CONF/env"; set +a
  export DB_PATH="$DATA/vpie.db" WORKSPACES_DIR="$DATA/workspaces" WEB_DIR="$APP/web" NODE_NO_WARNINGS=1 ELECTRON_RUN_AS_NODE=1
  # Node's fetch only follows HTTP(S)_PROXY when asked to; keep local model servers off the proxy.
  if [ -n "${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}" ]; then
    export NODE_USE_ENV_PROXY=1 NO_PROXY="${NO_PROXY:-${no_proxy:-}}${NO_PROXY:+,}${no_proxy:+,}localhost,127.0.0.1,::1"
  fi
  PORT="${PORT:-4747}"; URL="http://localhost:$PORT"
}
PIDF="$DATA/v-pie.pid"
running() { [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; }

case "${1:-open}" in
  open|"") [ "$#" -gt 0 ] && shift; exec "$BIN" "$@" ;;
  serve) engine_env; exec "$BIN" "$APP/server.mjs" ;;
  web)
    engine_env
    if ! running; then
      nohup "$BIN" "$APP/server.mjs" >> "$DATA/server.log" 2>&1 &
      echo $! > "$PIDF"
      if command -v curl >/dev/null 2>&1; then i=0; until curl -fs "$URL/api/health" >/dev/null 2>&1 || [ $i -ge 50 ]; do sleep 0.2; i=$((i+1)); done; else sleep 3; fi
    fi
    echo "V-Pie is running at $URL"
    command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL" >/dev/null 2>&1 || true ;;
  stop) if running; then kill "$(cat "$PIDF")" && rm -f "$PIDF" && echo "V-Pie stopped."; else echo "V-Pie is not running in the background."; fi ;;
  status) if running; then engine_env; echo "V-Pie is running at $URL (pid $(cat "$PIDF"))"; else echo "No background V-Pie engine. (The window runs its own.)"; fi ;;
  -*) exec "$BIN" "$@" ;;
  *) echo "usage: v-pie [open|serve|web|stop|status]"; exit 1 ;;
esac
