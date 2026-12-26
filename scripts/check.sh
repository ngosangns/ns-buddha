#!/usr/bin/env bash
# Quick set: web unit/coverage, build-script tests, e2e (when Chrome exists),
# formal property tests and TLA+ models. Needs web/public/data and web/dist;
# builds dist if the catalog is there. Set FC_RUNS / FC_SEED to widen formal tests.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== build-web.py tests"
python3 scripts/test_build_web.py

if [ ! -f web/public/data/catalog.json ]; then
  echo "web/public/data/catalog.json is missing: run task web:data first." >&2
  echo "Running the logic tests that need no catalog:" >&2
  (cd web && node --test test/store.test.mjs test/session.test.mjs test/nav.test.mjs test/paths.test.mjs test/reading.test.mjs test/catalog-resolve.test.mjs test/prerender.test.mjs test/constants.test.mjs)
  exit 1
fi

if [ ! -x web/node_modules/.bin/vite ]; then
  echo "web/node_modules is missing: run task web:install first." >&2
  exit 2
fi

if [ ! -f web/dist/index.html ]; then
  echo "== build web/dist"
  (cd web && npm run build)
fi

echo "== web tests + coverage thresholds"
(cd web && npm test)

has_chrome() {
  [ -n "${CHROME_PATH:-}" ] && [ -x "$CHROME_PATH" ] && return 0
  [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ] && return 0
  command -v google-chrome >/dev/null 2>&1 && return 0
  command -v chromium >/dev/null 2>&1 && return 0
  return 1
}
if has_chrome; then
  echo "== web e2e"
  lock=/tmp/sang-mini-heavy.lock
  if command -v lockf >/dev/null 2>&1; then
    lockf -k -t 5400 "$lock" bash -c 'cd web && npm run test:e2e'
  else
    (cd web && npm run test:e2e)
  fi
else
  echo "== web e2e skipped: no Chrome found (set CHROME_PATH)"
fi

echo "== formal property tests"
(cd formal && bash run-tests.sh)

echo "== TLA+ models"
(cd formal && bash run-specs.sh)
