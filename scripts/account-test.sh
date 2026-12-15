#!/usr/bin/env bash
# Runs the account suite against a local D1 Worker with test sign-in enabled.
#
# DEV_LOGIN only exists on this command line, and the Worker refuses the test
# sign-in unless the request comes from localhost, so the published site can
# never be signed into this way.
#
# Run: bash scripts/account-test.sh
set -u

cd "$(dirname "$0")/.."

PORT="${ACCOUNT_PORT:-8790}"
LOG="${ACCOUNT_LOG:-/tmp/account-worker.log}"
PERSIST="$(mktemp -d)"

stop_worker() {
  ps -eo pid,cmd | grep -E 'workerd serve|wrangler-dist/cli.js dev' | grep -v grep |
    awk '{print $1}' | while read -r pid; do kill -9 "$pid" 2>/dev/null; done
  sleep 1
}

[ -f dist/index.html ] || node node_modules/vite/bin/vite.js build >/dev/null 2>&1
stop_worker
nohup node node_modules/.bin/wrangler dev --config wrangler.sites.jsonc \
  --port "$PORT" --local --persist-to "$PERSIST" --var DEV_LOGIN:1 >"$LOG" 2>&1 &

for _ in $(seq 1 40); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' -m 4 "http://localhost:$PORT/")" = "200" ]; then
    break
  fi
  sleep 1
done

ACCOUNT_BASE="http://localhost:$PORT" python3 scripts/account-test.py
RESULT=$?

stop_worker
rm -rf "$PERSIST"
exit "$RESULT"
