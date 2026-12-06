#!/usr/bin/env bash
# All API writes (including view auditing) use a fresh disposable seed.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
export PRAMANA_STORAGE="$(mktemp -d -t nyayavault-core-XXXXXXXX)"
export PRAMANA_DB="$PRAMANA_STORAGE/checks.db"
export PORT="${NYAYA_CHECK_PORT:-4191}"
export HOST=127.0.0.1
export PRAMANA_LEDGER=local
export PRAMANA_SMOKE_DISPOSABLE=1
export PRAMANA_SMOKE_URL="http://$HOST:$PORT"
export NODE_ENV=production
mkdir -p .checks/screenshots
api_pid=''
cleanup() {
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
  rm -rf -- "$PRAMANA_STORAGE"
}
trap cleanup EXIT
npm run typecheck > .checks/typecheck.log 2>&1
npm test > .checks/unit-tests.log 2>&1
npm run build > .checks/build.log 2>&1
npm run seed > .checks/seed.log 2>&1
npm start > .checks/api.log 2>&1 &
api_pid=$!
for i in $(seq 1 100); do
  if ! kill -0 "$api_pid" 2>/dev/null; then echo 'Disposable API failed to start; see .checks/api.log'; exit 1; fi
  if curl --silent --fail "$PRAMANA_SMOKE_URL/api/health" > /dev/null; then break; fi
  sleep .2
done
node .checks/core-smoke.mjs | tee .checks/browser.log
printf 'PASS typecheck, unit tests, production build, disposable seeded browser checks\n'
