#!/usr/bin/env bash
# Runs every suite in the order that keeps the rate limits honest.
#
# The security suite deliberately trips the lookup throttle, which then blocks
# the browser suite's room lookups for ten minutes. Restarting the local Worker
# between them clears the in-memory counters, so this script does that instead
# of leaving a confusing failure behind.
#
# Run: bash scripts/test-all.sh
set -u

cd "$(dirname "$0")/.."

PERSIST="$(mktemp -d)"
FAILED=0

start_worker() {
  tmux kill-session -t sync 2>/dev/null
  rm -rf "$PERSIST"
  mkdir -p "$PERSIST"
  tmux new-session -d -s sync \
    "cd $(pwd) && node node_modules/.bin/wrangler dev --port 8787 --local --persist-to $PERSIST 2>&1 | tee /tmp/wrangler-test.log"
  for _ in $(seq 1 40); do
    if curl -sf -o /dev/null http://localhost:8787/; then return 0; fi
    sleep 1
  done
  echo "Workern startade inte. Se /tmp/wrangler-test.log."
  return 1
}

summary=()

run() {
  local name="$1"
  shift
  echo
  echo "== $name =="
  if "$@"; then
    summary+=("OK    $name")
  else
    summary+=("FEL   $name")
    FAILED=1
  fi
}

echo "== typkontroll =="
if node node_modules/.bin/tsrs --noEmit; then summary+=("OK    typkontroll"); else summary+=("FEL   typkontroll"); FAILED=1; fi

echo
echo "== bygge =="
if node node_modules/vite/bin/vite.js build; then summary+=("OK    bygge"); else summary+=("FEL   bygge"); FAILED=1; fi

run "timer (29 fall)" /usr/local/bin/bun src/lib/timer.test.ts
run "dagar och vecka (97 fall)" /usr/local/bin/bun src/lib/days.test.ts
run "planeraren (50 fall)" /usr/local/bin/bun src/lib/plan.test.ts

if start_worker; then
  run "synk (28 fall)" python3 scripts/merge-test.py
  run "säkerhet (76 fall)" python3 scripts/security-test.py
  # The security suite creates rooms and trips the create limit, so the payload
  # suite gets fresh counters instead of a 429 it would report as a failure.
  start_worker
  run "stora listor (7 fall)" python3 scripts/payload-test.py
else
  summary+=("FEL   Workern kunde inte startas")
  FAILED=1
fi

# The same suites against the D1 store the published site uses instead of a
# Durable Object. It starts and stops its own Worker on :8787.
run "D1: synk, säkerhet och stora listor" bash scripts/d1-test.sh

# Konton: inloggning, session, kontolagring och import av en gammal synkkod.
run "konto och inloggning (26 fall)" bash scripts/account-test.sh

# Fresh counters, because the security suite uses up the lookup budget.
if start_worker; then
  run "webbläsare, dator och mobil (123 fall)" node scripts/browser-test.mjs
else
  summary+=("FEL   Workern kunde inte startas")
  FAILED=1
fi

# The PWA suite builds and serves its own preview, so it runs after the others.
run "installerbar app och offline (21 fall)" node scripts/pwa-test.mjs

echo
echo "================ SAMMANFATTNING ================"
for line in "${summary[@]}"; do echo "  $line"; done
echo "================================================"
exit "$FAILED"
