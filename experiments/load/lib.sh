# Shared by the experiment runners. Sourced, not executed.

LOAD_HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOAD_ROOT="$(cd "$LOAD_HERE/../.." && pwd)"
NAMESPACE=simiem

# A laptop that falls asleep in the middle of a run stops recording the
# cluster and loses the run. On macOS, keep it awake until the calling script
# ends.
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -i -w $$ &
fi

# Run a command with a time limit in seconds: limited 30 kubectl ...
# kubectl exec has no limit of its own, and one whose connection has died
# would hold up the run for ever.
limited() { perl -e 'alarm shift; exec @ARGV' "$@"; }

# The Python environment of the experiments (sampler, job experiment, charts).
load_python() {
  # what the checks print appears as it happens, not when they end
  export PYTHONUNBUFFERED=1
  if [ -z "${VIRTUAL_ENV:-}" ] && [ -z "${CI:-}" ]; then
    [ -d "$LOAD_HERE/.venv" ] || python3 -m venv "$LOAD_HERE/.venv"
    # shellcheck disable=SC1091
    . "$LOAD_HERE/.venv/bin/activate"
  fi
  python -m pip install --quiet --disable-pip-version-check -r "$LOAD_HERE/requirements.txt"
}

# The administrator of the cluster under test.
load_admin() {
  ADMIN_EMAIL="$(kubectl -n "$NAMESPACE" get secret admin-credentials -o 'jsonpath={.data.ADMIN_EMAIL}' | base64 -d)"
  ADMIN_PASSWORD="$(kubectl -n "$NAMESPACE" get secret admin-credentials -o 'jsonpath={.data.ADMIN_PASSWORD}' | base64 -d)"
  export ADMIN_EMAIL ADMIN_PASSWORD
}

# A directory for the results of this run: results/<what>-<time>
load_results() {
  RESULTS="$LOAD_HERE/results/$1-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$RESULTS"
  {
    echo "context: $(kubectl config current-context)"
    echo "commit: $(git -C "$LOAD_ROOT" rev-parse --short HEAD)"
    kubectl get nodes -o custom-columns=NODE:.metadata.name,CPU:.status.allocatable.cpu,MEMORY:.status.allocatable.memory,VERSION:.status.nodeInfo.kubeletVersion
  } > "$RESULTS/environment.txt"
}

# The cluster sampler, in the background, until the script ends.
load_sampler_start() {
  python "$LOAD_HERE/sampler.py" "$RESULTS/cluster.csv" &
  SAMPLER_PID=$!
}
load_sampler_stop() {
  [ -n "${SAMPLER_PID:-}" ] && kill "$SAMPLER_PID" 2>/dev/null && wait "$SAMPLER_PID" 2>/dev/null || true
  SAMPLER_PID=""
}
