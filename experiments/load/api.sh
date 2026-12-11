#!/usr/bin/env bash
# Request load on the API of the cluster of the current kubectl context.
#
#   experiments/load/api.sh                                  # browse, ramp to 50 requests/s
#   RATE=200 HOLD=5m experiments/load/api.sh
#   SCENARIO=login RATE=20 experiments/load/api.sh           # logins: the CPU-heavy path
#   PROFILE=step RATE=150 experiments/load/api.sh            # a sudden burst
#   AUTOSCALING=off RATE=150 experiments/load/api.sh         # the same with one copy of every service
#   K6_WHERE=cluster RATE=200 experiments/load/api.sh        # the load generator as a pod in the cluster
#
# The load enters through the public entry (load balancer, HTTPS, gateway),
# like real traffic. While it runs, the cluster is sampled; afterwards the
# results directory holds the raw data and a chart.
#
# Settings: SCENARIO, PROFILE, RATE, RAMP, HOLD (see k6/api.js) and USERS, the
# number of accounts the load is spread over (default 20).
# k6 is used from PATH when installed, otherwise from its Docker image.
set -euo pipefail

# shellcheck source=lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
K6_VERSION=2.4.0

SCENARIO="${SCENARIO:-browse}" PROFILE="${PROFILE:-ramp}" RATE="${RATE:-50}"
AUTOSCALING="${AUTOSCALING:-on}"
# Where the load generator runs: "local" (this machine) or "cluster" (a pod
# next to the system; use it when this machine is far from the cluster).
K6_WHERE="${K6_WHERE:-local}"
LOAD_NAMESPACE=simiem-load
SERVICES="gateway auth city simulation frontend"

load_python
load_admin
load_results "api-$SCENARIO-$PROFILE-$RATE$([ "$AUTOSCALING" = "off" ] && echo "-fixed" || true)"

# Where the API is: the host of the gateway's API listener, at the address the
# gateway was given. The address is passed along because DNS may not know the
# host (a local cluster, or a cloud cluster before its records exist).
api_host="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.spec.listeners[2].hostname}')"
address="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.status.addresses[0].value}')"
issuer="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.metadata.annotations.cert-manager\.io/issuer}')"
[ -n "$address" ] || { echo "the gateway has no address; this needs a cluster with load balancers" >&2; exit 1; }
insecure=0
[ "$issuer" = "selfsigned" ] && insecure=1

# With AUTOSCALING=off every service is held at one copy for the run: the
# baseline that shows what the autoscalers add.
restore_autoscaling() {
  for service in $SERVICES; do
    kubectl -n "$NAMESPACE" patch hpa "$service" --type merge -p "{\"spec\":{\"maxReplicas\":${original_max:-4}}}" >/dev/null 2>&1 || true
  done
}
load_generator_remove() {
  kubectl -n "$LOAD_NAMESPACE" delete pod k6 --ignore-not-found --wait=false >/dev/null 2>&1 || true
  kubectl -n "$LOAD_NAMESPACE" delete secret k6-run --ignore-not-found >/dev/null 2>&1 || true
}
finish() {
  load_sampler_stop
  [ "$K6_WHERE" = "cluster" ] && load_generator_remove
  [ "$AUTOSCALING" = "off" ] && restore_autoscaling
  true
}
trap finish EXIT
if [ "$AUTOSCALING" = "off" ]; then
  original_max="$(kubectl -n "$NAMESPACE" get hpa gateway -o jsonpath='{.spec.maxReplicas}')"
  original_min="$(kubectl -n "$NAMESPACE" get hpa gateway -o jsonpath='{.spec.minReplicas}')"
  for service in $SERVICES; do
    kubectl -n "$NAMESPACE" patch hpa "$service" --type merge -p "{\"spec\":{\"maxReplicas\":$original_min}}" >/dev/null
  done
fi

echo "==> $SCENARIO / $PROFILE / peak $RATE requests/s / autoscaling $AUTOSCALING / load from: $K6_WHERE -> https://$api_host ($address)"
echo "    results: $RESULTS"

# Preparation is not part of the measurement: the data is created first, then
# the system is left alone until every service is back at its starting size.
export GATEWAY_URL="http://localhost:${GATEWAY_PORT:-18080}"
kubectl -n "$NAMESPACE" port-forward svc/gateway "${GATEWAY_PORT:-18080}:8080" >/dev/null 2>&1 &
forward=$!
for _ in $(seq 1 30); do curl -s -o /dev/null "$GATEWAY_URL/health" && break; sleep 1; done
python "$LOAD_HERE/prepare.py" "$RESULTS/data.json" "${USERS:-20}"
kill "$forward" 2>/dev/null || true

echo "    waiting for the services to settle at their starting size"
for _ in $(seq 1 120); do
  settled=1
  for service in $SERVICES; do
    current="$(kubectl -n "$NAMESPACE" get hpa "$service" -o jsonpath='{.status.currentReplicas}')"
    minimum="$(kubectl -n "$NAMESPACE" get hpa "$service" -o jsonpath='{.spec.minReplicas}')"
    [ "$current" = "$minimum" ] || settled=0
  done
  [ "$settled" = "1" ] && break
  sleep 5
done

load_sampler_start
# a few quiet seconds on the recording before the load arrives
sleep 10

k6_env=(
  -e "API_URL=https://$api_host" -e "RESOLVE=$api_host=$address" -e "INSECURE=$insecure"
  -e "SCENARIO=$SCENARIO" -e "PROFILE=$PROFILE" -e "RATE=$RATE"
  -e "RAMP=${RAMP:-1m}" -e "HOLD=${HOLD:-3m}"
)
if [ "$K6_WHERE" = "cluster" ]; then
  # The load generator as a pod next to the system, so that the response
  # times are those of the system and not of the road to it. Requests still go
  # to the gateway's public address under its public name, over HTTPS; what a
  # pod skips is the cloud load balancer in front, because a cluster routes
  # its own load balancer addresses internally.
  #
  # The pod prefers a node labelled role=load and tolerates that taint: with
  # such a node (make infra-cloud LOAD_NODE=true) the generator does not take CPU from
  # the system it measures. Without one it runs wherever there is room.
  kubectl create namespace "$LOAD_NAMESPACE" >/dev/null 2>&1 || true
  kubectl -n "$LOAD_NAMESPACE" delete pod k6 --ignore-not-found >/dev/null
  # a secret: the data file holds live session tokens
  kubectl -n "$LOAD_NAMESPACE" create secret generic k6-run --from-file=api.js="$LOAD_HERE/k6/api.js" \
    --from-file=data.json="$RESULTS/data.json" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  env_json="$(printf '%s\n' "${k6_env[@]}" | grep -v '^-e$' | python -c '
import json, sys
pairs = [line.rstrip("\n").split("=", 1) for line in sys.stdin if "=" in line]
print(json.dumps([{"name": k, "value": v} for k, v in pairs] + [
    {"name": "DATA", "value": "/load/data.json"}, {"name": "SUMMARY", "value": "/results/summary.json"}]))')"
  kubectl -n "$LOAD_NAMESPACE" apply -f - >/dev/null <<POD
apiVersion: v1
kind: Pod
metadata:
  name: k6
spec:
  restartPolicy: Never
  tolerations:
    - { key: role, operator: Equal, value: load, effect: NoSchedule }
  affinity:
    nodeAffinity:
      preferredDuringSchedulingIgnoredDuringExecution:
        - weight: 100
          preference:
            matchExpressions:
              - { key: role, operator: In, values: [load] }
  containers:
    - name: k6
      image: grafana/k6:$K6_VERSION
      # run, pack the samples, note how it ended, then stay so that the
      # results can be copied out
      command:
        - sh
        - -c
        - |
          k6 run --quiet --out csv=/results/k6.csv /load/api.js > /results/stdout.txt 2>&1
          status=\$?
          gzip /results/k6.csv
          echo \$status > /results/exit
          sleep 3600
      env: $env_json
      resources:
        requests: { cpu: 500m, memory: 256Mi }
        limits: { memory: 2Gi }
      volumeMounts:
        - { name: run, mountPath: /load, readOnly: true }
        - { name: results, mountPath: /results }
  volumes:
    - name: run
      secret: { secretName: k6-run }
    - name: results
      emptyDir: {}
POD
  kubectl -n "$LOAD_NAMESPACE" wait --for=condition=ready pod/k6 --timeout=600s >/dev/null
  echo "    load generator on node: $(kubectl -n "$LOAD_NAMESPACE" get pod k6 -o jsonpath='{.spec.nodeName}')" | tee -a "$RESULTS/environment.txt"
  from_pod() { limited "$1" kubectl -n "$LOAD_NAMESPACE" exec k6 -- "${@:2}"; }
  until from_pod 30 test -f /results/exit 2>/dev/null; do sleep 5; done
  # The results come out through the cluster's API, which can drop a
  # connection: every copy has a time limit and is tried again until the file
  # arrived whole. The pod keeps the results for an hour.
  copy_out() {
    local name="$1" expected
    for _ in 1 2 3 4 5; do
      expected="$(from_pod 60 sha256sum "/results/$name" 2>/dev/null | cut -d' ' -f1)" || true
      from_pod 600 cat "/results/$name" > "$RESULTS/$name" 2>/dev/null || true
      [ -n "$expected" ] && [ "$(shasum -a 256 "$RESULTS/$name" | cut -d' ' -f1)" = "$expected" ] && return 0
      sleep 5
    done
    echo "$name did not copy out of the load generator intact" >&2
    return 1
  }
  copy_out stdout.txt && cat "$RESULTS/stdout.txt" && rm "$RESULTS/stdout.txt"
  copy_out summary.json
  copy_out k6.csv.gz
  gunzip -f "$RESULTS/k6.csv.gz"
  load_generator_remove
elif command -v k6 >/dev/null 2>&1; then
  k6 run --quiet "${k6_env[@]}" -e "DATA=$RESULTS/data.json" -e "SUMMARY=$RESULTS/summary.json" \
    --out "csv=$RESULTS/k6.csv" "$LOAD_HERE/k6/api.js"
else
  docker run --rm --user "$(id -u):$(id -g)" -v "$LOAD_HERE/k6:/scripts:ro" -v "$RESULTS:/results" \
    "grafana/k6:$K6_VERSION" run --quiet "${k6_env[@]}" -e "DATA=/results/data.json" \
    -e "SUMMARY=/results/summary.json" --out "csv=/results/k6.csv" /scripts/api.js
fi
# the file holds live session tokens
rm -f "$RESULTS/data.json"

# let the scale-in show in the recording
sleep "${COOLDOWN:-20}"
load_sampler_stop
python "$LOAD_HERE/plot.py" api "$RESULTS"
echo "==> chart: $RESULTS/api.png"
