#!/usr/bin/env bash
# Runs the API integration tests against a fresh, isolated copy of the backend.
#
#   tests/integration/run.sh                 # build, start, test, tear down
#   tests/integration/run.sh -k simulation   # extra arguments go to pytest
#   KEEP_STACK=1 tests/integration/run.sh    # leave the stack up afterwards
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="$HERE/stack-logs.txt"
# shellcheck source=../lib/stack.sh
. "$HERE/../lib/stack.sh"

# The gateway and everything behind it. The web frontend is not needed here.
stack_up gateway simulation-worker
# Some tests run a program inside a worker (the "worker" fixture in conftest.py)
WORKER_EXEC="docker exec -i $(stack_compose ps -q simulation-worker)"
export WORKER_EXEC

if [ -z "${VIRTUAL_ENV:-}" ] && [ -z "${CI:-}" ]; then
  if [ ! -d "$HERE/.venv" ]; then
    python3 -m venv "$HERE/.venv"
  fi
  # shellcheck disable=SC1091
  . "$HERE/.venv/bin/activate"
fi
python -m pip install --quiet --disable-pip-version-check -r "$HERE/requirements.txt"

echo "--- running tests ---"
cd "$HERE"
python -m pytest "$@"
