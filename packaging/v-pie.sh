#!/bin/sh
# V-Pie launcher (installed as /usr/bin/v-pie)
#   v-pie          start in the background (if needed) and open the app in your browser
#   v-pie serve    run in the foreground (used by the systemd user service)
#   v-pie stop     stop the background server
#   v-pie status   show whether it is running
set -e
APP=/opt/v-pie
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/v-pie"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/v-pie"
mkdir -p "$DATA" "$CONF"
[ -f "$CONF/env" ] || cat > "$CONF/env" <<'ENV'
# V-Pie settings. Prefer adding API keys in the app: Models & keys.
PORT=4747
DAILY_BUDGET_USD=20
TASK_BUDGET_USD=2
MAX_PARALLEL_AGENTS=4
SANDBOX=local
ENV
set -a; . "$CONF/env"; set +a
export DB_PATH="$DATA/vpie.db" WORKSPACES_DIR="$DATA/workspaces" WEB_DIR="$APP/web" NODE_NO_WARNINGS=1
PORT="${PORT:-4747}"; URL="http://localhost:$PORT"
PIDF="$DATA/v-pie.pid"
running() { [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; }

case "${1:-open}" in
  serve) exec "$APP/node" "$APP/server.mjs" ;;
  stop) if running; then kill "$(cat "$PIDF")" && rm -f "$PIDF" && echo "V-Pie stopped."; else echo "V-Pie is not running."; fi ;;
  status) if running; then echo "V-Pie is running at $URL (pid $(cat "$PIDF"))"; else echo "V-Pie is not running."; fi ;;
  open|"")
    if ! running; then
      nohup "$APP/node" "$APP/server.mjs" >> "$DATA/server.log" 2>&1 &
      echo $! > "$PIDF"
      i=0; until curl -fs "$URL/api/health" >/dev/null 2>&1 || [ $i -ge 50 ]; do sleep 0.2; i=$((i+1)); done
    fi
    echo "V-Pie is running at $URL"
    command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL" >/dev/null 2>&1 || true ;;
  *) echo "usage: v-pie [open|serve|stop|status]"; exit 1 ;;
esac
