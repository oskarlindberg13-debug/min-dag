#!/usr/bin/env bash
# Runs the sync suites against the D1-backed Worker that Freebuff Sites runs
# (wrangler.sites.jsonc: no Durable Object, rooms in D1).
#
# The published site must behave like the local one, so the same HTTP suites are
# used. Each suite gets a fresh Worker because the security checks deliberately
# use up the in-memory rate-limit counters.
#
# Run: bash scripts/d1-test.sh
set -u

cd "$(dirname "$0")/.."

PORT="${SYNC_PORT:-8787}"
LOG="${SYNC_LOG:-/tmp/d1-worker.log}"
PERSIST="$(mktemp -d)"
FAILED=0

alive() {
  [ "$(curl -s -o /dev/null -w '%{http_code}' -m 4 "http://localhost:$PORT/")" = "200" ]
}

stop_worker() {
  ps -eo pid,cmd | grep -E 'workerd serve|wrangler-dist/cli.js dev' | grep -v grep |
    awk '{print $1}' | while read -r pid; do kill -9 "$pid" 2>/dev/null; done
  sleep 1
}

start_worker() {
  stop_worker
  rm -rf "$PERSIST"
  mkdir -p "$PERSIST"
  [ -f dist/index.html ] || node node_modules/vite/bin/vite.js build >/dev/null 2>&1
  nohup node node_modules/.bin/wrangler dev --config wrangler.sites.jsonc \
    --port "$PORT" --local --persist-to "$PERSIST" >"$LOG" 2>&1 &
  for _ in $(seq 1 40); do
    if alive; then return 0; fi
    sleep 1
  done
  echo "D1-workern startade inte. Se $LOG."
  return 1
}

run() {
  local name="$1"
  shift
  echo
  echo "== $name (D1) =="
  if "$@"; then return 0; fi
  FAILED=1
  return 1
}

start_worker || exit 1
run "synk (28 fall)" python3 scripts/merge-test.py

start_worker
run "säkerhet (76 fall)" env SYNC_BASE="http://localhost:$PORT" python3 scripts/security-test.py

start_worker
run "stora listor (7 fall)" env SYNC_BASE="http://localhost:$PORT" python3 scripts/payload-test.py

stop_worker
rm -rf "$PERSIST"
exit "$FAILED"
