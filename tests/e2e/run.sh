#!/usr/bin/env bash
# Runs the browser tests against a fresh, isolated copy of the whole system,
# including the web frontend as it is deployed (the production image).
#
#   tests/e2e/run.sh                     # build, start, test, tear down
#   tests/e2e/run.sh --headed            # extra arguments go to Playwright
#   KEEP_STACK=1 tests/e2e/run.sh        # leave the stack up afterwards
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="$HERE/stack-logs.txt"
# shellcheck source=../lib/stack.sh
. "$HERE/../lib/stack.sh"

stack_up frontend simulation-worker

cd "$HERE"
npm ci --silent
# CI machines also need the system libraries of the browser
npx playwright install ${CI:+--with-deps} chromium

echo "--- running tests ---"
npx playwright test "$@"
