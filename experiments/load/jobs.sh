#!/usr/bin/env bash
# How simulation throughput depends on the number of workers, on the cluster of
# the current kubectl context.
#
#   experiments/load/jobs.sh                                    # 1, 2, 4 and 8 workers, then autoscaled
#   WORKERS=1,2,4 JOBS=8 DAYS=10 experiments/load/jobs.sh       # a shorter run
#   AUTOSCALED=0 experiments/load/jobs.sh                       # fixed worker counts only
#
# See jobs.py for what is measured. The results directory holds the raw data,
# a summary table and the charts.
set -euo pipefail

# shellcheck source=lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

load_python
load_admin
load_results "jobs"

export GATEWAY_URL="http://localhost:${GATEWAY_PORT:-18080}"
kubectl -n "$NAMESPACE" port-forward svc/gateway "${GATEWAY_PORT:-18080}:8080" >/dev/null 2>&1 &
forward=$!
finish() {
  kill "$forward" 2>/dev/null || true
  load_sampler_stop
  # never leave the workers pinned
  kubectl -n "$NAMESPACE" annotate scaledobject simulation-worker autoscaling.keda.sh/paused-replicas- >/dev/null 2>&1 || true
}
trap finish EXIT
for _ in $(seq 1 30); do curl -s -o /dev/null "$GATEWAY_URL/health" && break; sleep 1; done

echo "    results: $RESULTS"
load_sampler_start
auto=()
[ "${AUTOSCALED:-1}" = "1" ] && auto=(--autoscaled)
python "$LOAD_HERE/jobs.py" "$RESULTS" --workers "${WORKERS:-1,2,4,8}" --jobs "${JOBS:-16}" --days "${DAYS:-30}" "${auto[@]}"
load_sampler_stop

python "$LOAD_HERE/plot.py" jobs "$RESULTS"
echo "==> charts: $RESULTS/jobs.png, $RESULTS/timeline.png"
