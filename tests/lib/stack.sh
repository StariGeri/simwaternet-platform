# Shared by the test runners. Sourced, not executed.
#
# Starts a fresh, isolated copy of the stack as its own compose project, on its
# own ports and volumes, so it does not touch a development stack running next
# to it. The stack is removed again when the calling script exits.
#
#   stack_up gateway simulation-worker     # services to start, with what they depend on
#
# Environment:
#   KEEP_STACK=1   leave the stack running afterwards
#   LOG_FILE       where to save the service logs of a failed run

STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STACK_PROJECT="${COMPOSE_PROJECT:-simiem-it}"

export GATEWAY_PORT="${GATEWAY_PORT:-18080}"
export FRONTEND_PORT="${FRONTEND_PORT:-13000}"
export POSTGRES_PORT="${POSTGRES_PORT:-15432}"
export TIMESCALE_PORT="${TIMESCALE_PORT:-15433}"
export REDIS_PORT="${REDIS_PORT:-16379}"
export GATEWAY_URL="http://localhost:${GATEWAY_PORT}"
export FRONTEND_URL="http://localhost:${FRONTEND_PORT}"

STACK_WORK="$(mktemp -d)"
STACK_ENV_FILE="$STACK_WORK/stack.env"

stack_compose() {
  docker compose -p "$STACK_PROJECT" --env-file "$STACK_ENV_FILE" -f "$STACK_ROOT/docker-compose.yml" "$@"
}

stack_cleanup() {
  status=$?
  if [ "$status" -ne 0 ] && [ -n "${LOG_FILE:-}" ]; then
    # Kept out of the way of the test summary: a file locally, a folded group in CI.
    stack_compose logs --no-color > "$LOG_FILE" 2>&1 || true
    if [ -n "${CI:-}" ]; then
      echo "::group::service logs"
      cat "$LOG_FILE"
      echo "::endgroup::"
    else
      echo "service logs saved to $LOG_FILE"
    fi
  fi
  if [ "${KEEP_STACK:-0}" = "1" ]; then
    echo "stack left running: gateway $GATEWAY_URL (stop with: docker compose -p $STACK_PROJECT down -v)"
  else
    stack_compose down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  rm -rf "$STACK_WORK"
  exit "$status"
}

stack_up() {
  trap stack_cleanup EXIT

  # A throwaway signing key for this run only.
  # genpkey writes PKCS#8 with every OpenSSL and LibreSSL, which is what the auth service reads
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$STACK_WORK/private.pem" 2>/dev/null
  openssl rsa -in "$STACK_WORK/private.pem" -pubout -out "$STACK_WORK/public.pem" 2>/dev/null
  _one_line() { awk 'BEGIN { ORS = "\\n" } { print }' "$1"; }
  {
    echo "JWT_PRIVATE_KEY=\"$(_one_line "$STACK_WORK/private.pem")\""
    echo "JWT_PUBLIC_KEY=\"$(_one_line "$STACK_WORK/public.pem")\""
  } > "$STACK_ENV_FILE"

  echo "--- starting stack '$STACK_PROJECT' ($*) ---"
  stack_compose down -v --remove-orphans >/dev/null 2>&1 || true
  stack_compose up -d --build --wait "$@"
}
