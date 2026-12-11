#!/usr/bin/env bash
# Checks the system running in the cluster of the current kubectl context.
#
#   infra/k8s/verify.sh              # everything below, in this order
#   infra/k8s/verify.sh scaling      # only one of: isolation, entry, api, browser, scaling, resilience, cleanup, monitoring
#   SKIP_ISOLATION=1 infra/k8s/verify.sh   # on a cluster that does not enforce NetworkPolicy
#
# The API and browser tests are the same suites that run against compose
# (tests/integration, tests/e2e). Here they reach the cluster through
# port-forwards to the gateway and the frontend, so they work on any cluster,
# with or without a public address.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
NAMESPACE=simiem
WHAT="${1:-all}"

export GATEWAY_URL="http://localhost:${GATEWAY_PORT:-18080}"
export FRONTEND_URL="http://localhost:${FRONTEND_PORT:-13000}"

# The checks log in as the administrator of this cluster.
secret() { kubectl -n "$NAMESPACE" get secret admin-credentials -o "jsonpath={.data.$1}" | base64 -d; }
ADMIN_EMAIL="$(secret ADMIN_EMAIL)"
ADMIN_PASSWORD="$(secret ADMIN_PASSWORD)"
export ADMIN_EMAIL ADMIN_PASSWORD

forwards=""
stop_forwards() {
  for pid in $forwards; do kill "$pid" 2>/dev/null || true; done
  kubectl -n "$NAMESPACE" delete pod isolation-probe --ignore-not-found --wait=false >/dev/null 2>&1 || true
}
trap stop_forwards EXIT

# kubectl port-forward exits for good when one of its connections fails
# ("lost connection to pod"), as a request the browser cancels can make it
# do. The browser tests then found nothing listening from that moment on. So
# a forward is started again whenever it ends, until the checks are over.
keep_forwarding() { # keep_forwarding <namespace> <target> <ports...>
  local namespace="$1"
  shift
  (
    child=""
    trap 'if [ -n "$child" ]; then kill "$child" 2>/dev/null; fi; exit 0' TERM
    while true; do
      kubectl -n "$namespace" port-forward "$@" >/dev/null 2>&1 &
      child=$!
      wait "$child" || true
      sleep 0.5
    done
  ) &
  forwards="$forwards $!"
}

forward() { # forward <service> <local port> <service port>
  keep_forwarding "$NAMESPACE" "svc/$1" "$2:$3"
  for _ in $(seq 1 30); do
    if curl -s -o /dev/null "http://localhost:$2/"; then return 0; fi
    sleep 1
  done
  echo "port-forward to $1 did not come up" >&2
  exit 1
}

# The services behind the gateway trust the identity headers they receive.
# That is only safe if nothing but the gateway can reach them. A pod that is
# not part of the system must therefore get no answer from any of them.
isolation() {
  echo "--- network isolation"
  kubectl -n "$NAMESPACE" delete pod isolation-probe --ignore-not-found >/dev/null 2>&1
  kubectl -n "$NAMESPACE" run isolation-probe --image=busybox:1.36 --restart=Never --command -- sleep 300 >/dev/null
  kubectl -n "$NAMESPACE" wait --for=condition=ready pod/isolation-probe --timeout=120s >/dev/null

  failed=0
  for target in auth:8080 city:8080 simulation:8000 gateway:8080; do
    if kubectl -n "$NAMESPACE" exec isolation-probe -- wget -q -T 4 -O /dev/null "http://$target/health" 2>/dev/null; then
      echo "FAIL  an unrelated pod reached $target"
      failed=1
    else
      echo "ok    an unrelated pod cannot reach $target"
    fi
  done
  for target in postgres:5432 timescaledb:5432 redis:6379; do
    if kubectl -n "$NAMESPACE" exec isolation-probe -- nc -w 4 -z "${target%%:*}" "${target##*:}" 2>/dev/null; then
      echo "FAIL  an unrelated pod reached $target"
      failed=1
    else
      echo "ok    an unrelated pod cannot reach $target"
    fi
  done
  # and the paths the architecture needs are open
  if kubectl -n "$NAMESPACE" exec deploy/gateway -- wget -q -T 4 -O /dev/null http://auth:8080/health 2>/dev/null; then
    echo "ok    the gateway reaches auth"
  else
    echo "FAIL  the gateway cannot reach auth"
    failed=1
  fi
  kubectl -n "$NAMESPACE" delete pod isolation-probe --wait=false >/dev/null 2>&1 || true
  if [ "$failed" = "1" ]; then
    echo "The network policies are not in effect. Some local clusters (OrbStack among"
    echo "them) do not enforce NetworkPolicy at all; there, run with SKIP_ISOLATION=1."
  fi
  return "$failed"
}

# The public entry: both hosts answer over HTTPS with a certificate that names
# them, and plain HTTP is redirected. Requests are sent to the address the
# gateway was given, under its real host names, so this does not depend on DNS.
# Where the gateway has no address (a cluster without load balancers, such as
# kind), the proxies are reached through a port-forward instead.
entry() {
  echo "--- public entry"
  app_host="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.spec.listeners[1].hostname}')"
  api_host="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.spec.listeners[2].hostname}')"
  issuer="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.metadata.annotations.cert-manager\.io/issuer}')"
  kubectl -n "$NAMESPACE" wait --for=condition=Ready certificate/public-tls --timeout=300s >/dev/null

  address="$(kubectl -n "$NAMESPACE" get gateway public -o jsonpath='{.status.addresses[0].value}')"
  https_port=443 http_port=80
  if [ "${ENTRY_PORT_FORWARD:-0}" = "1" ] || [ -z "$address" ] || ! curl -sk -o /dev/null --max-time 5 --resolve "$app_host:443:$address" "https://$app_host/login"; then
    proxy="$(kubectl -n envoy-gateway-system get service -l gateway.envoyproxy.io/owning-gateway-name=public,gateway.envoyproxy.io/owning-gateway-namespace="$NAMESPACE" -o name)"
    address=127.0.0.1 https_port=18443 http_port=18081
    keep_forwarding envoy-gateway-system "$proxy" "$https_port:443" "$http_port:80"
    for _ in $(seq 1 30); do
      curl -sk -o /dev/null --max-time 2 --resolve "$app_host:$https_port:$address" "https://$app_host:$https_port/login" && break
      sleep 1
    done
  fi
  # a certificate from a real authority must also be trusted; a self-signed one cannot be
  insecure=""
  [ "$issuer" = "selfsigned" ] && insecure="-k"

  failed=0
  expect() { # expect <description> <actual> <wanted>
    if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: got '$2', wanted '$3'"; failed=1; fi
  }
  https() { curl -s $insecure --max-time 15 --resolve "$1:$https_port:$address" "${@:2}"; }

  expect "https://$app_host serves the frontend" \
    "$(https "$app_host" -o /dev/null -w '%{http_code}' "https://$app_host:$https_port/login")" 200
  expect "https://$api_host serves the API gateway" \
    "$(https "$api_host" "https://$api_host:$https_port/health")" '{"service":"gateway","status":"ok"}'
  expect "the API is not exposed under the frontend's host" \
    "$(https "$app_host" -o /dev/null -w '%{http_code}' "https://$app_host:$https_port/health")" 307
  expect "plain HTTP is redirected to HTTPS" \
    "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 --resolve "$app_host:$http_port:$address" "http://$app_host:$http_port/login" | sed "s/:$http_port//")" \
    "301 https://$app_host/login"
  names="$(echo | openssl s_client -connect "$address:$https_port" -servername "$app_host" 2>/dev/null | openssl x509 -noout -ext subjectAltName 2>/dev/null | tr -d ' \n')"
  case "$names" in
    *"DNS:$app_host"*"DNS:$api_host"* | *"DNS:$api_host"*"DNS:$app_host"*) echo "ok    the certificate names both hosts (issuer: $issuer)" ;;
    *) echo "FAIL  the certificate does not name both hosts: $names"; failed=1 ;;
  esac
  return "$failed"
}

api() {
  echo "--- API tests through the gateway"
  forward gateway "${GATEWAY_PORT:-18080}" 8080
  python_env
  # some tests run a program inside a worker (the "worker" fixture in tests/integration/conftest.py)
  export WORKER_EXEC="kubectl -n $NAMESPACE exec -i deploy/simulation-worker -c worker --"
  # without the tests that send hundreds of requests at once: the forward
  # above does not carry that many connections (tests/integration/pytest.ini)
  python -m pytest -q -m "not burst"
}

# The same client as the API tests, used by the checks written in Python.
python_env() {
  # what the checks print appears as it happens, not when they end
  export PYTHONUNBUFFERED=1
  cd "$ROOT/tests/integration"
  if [ -z "${VIRTUAL_ENV:-}" ] && [ -z "${CI:-}" ]; then
    [ -d .venv ] || python3 -m venv .venv
    # shellcheck disable=SC1091
    . .venv/bin/activate
  fi
  python -m pip install --quiet --disable-pip-version-check -r requirements.txt
}

scaling() {
  echo "--- autoscaling"
  curl -s -o /dev/null "$GATEWAY_URL/health" || forward gateway "${GATEWAY_PORT:-18080}" 8080
  python_env
  python "$HERE/checks/scaling.py"
}

resilience() {
  echo "--- resilience"
  curl -s -o /dev/null "$GATEWAY_URL/health" || forward gateway "${GATEWAY_PORT:-18080}" 8080
  python_env
  python "$HERE/checks/resilience.py"
}

cleanup() {
  echo "--- cleanup"
  curl -s -o /dev/null "$GATEWAY_URL/health" || forward gateway "${GATEWAY_PORT:-18080}" 8080
  python_env
  python "$HERE/checks/cleanup.py"
}

# Only where monitoring is installed (Terraform, var.monitoring).
monitoring() {
  if ! kubectl get namespace monitoring >/dev/null 2>&1; then
    echo "--- monitoring: not installed, skipped"
    return 0
  fi
  echo "--- monitoring"
  python_env
  python "$HERE/checks/monitoring.py"
}

browser() {
  echo "--- browser tests through the frontend"
  forward frontend "${FRONTEND_PORT:-13000}" 3000
  # the browser tests prepare their data through the gateway
  curl -s -o /dev/null "$GATEWAY_URL/health" || forward gateway "${GATEWAY_PORT:-18080}" 8080
  cd "$ROOT/tests/e2e"
  npm ci --silent
  npx playwright install ${CI:+--with-deps} chromium >/dev/null
  npx playwright test
}

case "$WHAT" in
  all)
    if [ "${SKIP_ISOLATION:-0}" = "1" ]; then
      echo "--- network isolation: skipped (SKIP_ISOLATION=1)"
    else
      isolation
    fi
    entry
    api
    browser
    scaling
    resilience
    cleanup
    monitoring
    ;;
  isolation | entry | api | browser | scaling | resilience | cleanup | monitoring) "$WHAT" ;;
  *) echo "usage: verify.sh [isolation|entry|api|browser|scaling|resilience|cleanup|monitoring]" >&2; exit 2 ;;
esac
