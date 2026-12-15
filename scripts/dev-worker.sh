#!/usr/bin/env bash
# Keeps the local sync Worker (wrangler dev) answering on :8787 for the Vite
# proxy. `wrangler dev` can reload itself after a file change and end up with a
# live process but a closed port; then every sync call from the app fails and
# the page looks broken even though it renders fine. This loop notices that and
# restarts it.
#
# Two environment details this handles:
#  - wrangler must run under Node. Under Bun it starts and then answers every
#    request with 503 ("can't forward requests under Bun").
#  - it binds `localhost` (IPv6) in this sandbox, so 127.0.0.1 is refused.
#
# Run: bash scripts/dev-worker.sh start|stop|status
set -u
cd "$(dirname "$0")/.."

PORT="${SYNC_PORT:-8787}"
LOG="${SYNC_LOG:-/tmp/sync-worker.log}"
SESSION="${SYNC_SESSION:-sync}"
HOST="localhost"
WRANGLER="node_modules/.bin/wrangler"

alive() {
  [ "$(curl -s -o /dev/null -w '%{http_code}' -m 4 "http://$HOST:$PORT/api/sync" \
    -X POST -H 'content-type: application/json' \
    -d '{"action":"get","code":"ZZZZZZ"}')" = "404" ]
}

stop_bridge() {
  tmux kill-session -t "$SESSION" 2>/dev/null
  ps -eo pid,cmd | grep -E 'workerd serve|wrangler-dist/cli.js dev|wrangler dev' | grep -v grep |
    awk '{print $1}' | while read -r pid; do kill -9 "$pid" 2>/dev/null; done
  sleep 1
}

case "${1:-status}" in
  start)
    stop_bridge
    # wrangler serves the built assets, so it needs dist/ to exist.
    [ -f dist/index.html ] || bun run build >/dev/null 2>&1
    tmux new-session -d -s "$SESSION" \
      "cd $(pwd) && node $WRANGLER dev --port $PORT --local --persist-to ${SYNC_DATA:-/tmp/sync-data} 2>&1 | tee $LOG"
    for _ in $(seq 1 40); do
      if alive; then echo "sync worker: 200"; exit 0; fi
      sleep 1
    done
    echo "sync worker did not start; see $LOG"
    exit 1
    ;;
  stop)
    stop_bridge
    echo "sync worker stopped"
    ;;
  status)
    if alive; then echo "sync worker: 200"; else echo "sync worker: down"; exit 1; fi
    ;;
  *)
    echo "usage: bash scripts/dev-worker.sh start|stop|status"
    exit 2
    ;;
esac
