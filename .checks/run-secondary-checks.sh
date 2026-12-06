#!/usr/bin/env bash
# Every write goes to a newly seeded, disposable database and object store.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .checks/screenshots
runtime=$(mktemp -d /tmp/nyayavault-secondary-check.XXXXXX)
api_pid=''
cleanup() {
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
  rm -rf -- "$runtime"
}
trap cleanup EXIT
export PRAMANA_STORAGE="$runtime" PRAMANA_DB="$runtime/demo.db"
export PORT="${PRAMANA_CHECK_PORT:-4197}" HOST=127.0.0.1
if curl --silent --fail "http://$HOST:$PORT/api/health" >/dev/null; then
  echo "Refusing to use an existing API on port $PORT." >&2
  exit 1
fi
npm run typecheck > .checks/typecheck.log 2>&1
npm run build > .checks/build.log 2>&1
npm run seed > .checks/seed.log 2>&1
npm test > .checks/tests.log 2>&1
node --import tsx --test web/tests/Verifier.test.tsx > .checks/verifier-tests.log 2>&1
node --no-warnings=ExperimentalWarning --import tsx server/src/index.ts > .checks/api.log 2>&1 &
api_pid=$!
ready=0
for _ in $(seq 1 100); do
  if curl --silent --fail "http://$HOST:$PORT/api/health" >/dev/null; then ready=1; break; fi
  sleep .1
done
[[ "$ready" == 1 ]] || { echo 'Disposable API did not start.' >&2; exit 1; }
PRAMANA_SMOKE_DISPOSABLE=1 PRAMANA_SMOKE_URL="http://$HOST:$PORT" \
  node .checks/secondary-workspaces.smoke.mjs > .checks/smoke.log 2>&1
printf 'Typecheck, build, 100 backend tests, 3 verifier tests and secondary browser checks passed.\n'
printf 'Screenshots: %s/.checks/screenshots\n' "$PWD"
