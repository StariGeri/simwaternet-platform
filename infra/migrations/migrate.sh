#!/bin/sh
# Brings the databases to the schema of this image with dbmate, which applies
# every file once, each in its own transaction, and records it in
# schema_migrations. This wrapper adds what dbmate does not do: two databases,
# retrying until a deadline, and waiting.
#
#   DATABASE_URL    -> /migrations/postgres    a database whose URL is not
#   TIMESCALE_URL   -> /migrations/timescale   set is left alone
#
#   migrate         apply what is missing
#   migrate wait    apply nothing, block until every migration of this image
#                   is recorded: the gate that keeps a release off an older
#                   schema
set -eu

WAIT_SECONDS="${WAIT_SECONDS:-120}"

# dbmate_on <name> <variable> <command...>: dbmate on one database. It gets the
# variable's name, not the URL, so the password is never on a command line.
dbmate_on() (
  name="$1" var="$2"
  shift 2
  exec dbmate --env "$var" --migrations-dir "/migrations/$name" --no-dump-schema "$@"
)

# retry <command...>: runs it every 2 s until it succeeds, for WAIT_SECONDS
retry() (
  deadline=$(($(date +%s) + WAIT_SECONDS))
  until "$@"; do
    [ "$(date +%s)" -lt "$deadline" ] || return 1
    sleep 2
  done
)

# The whole pass is retried, not only the connection: in Kubernetes the
# database's name briefly fails to resolve right after its pod becomes ready.
apply() {
  if ! retry dbmate_on "$1" "$2" migrate; then
    echo "$1: not migrated after ${WAIT_SECONDS}s" >&2
    exit 1
  fi
  echo "$1: up to date"
}

is_current() {
  dbmate_on "$1" "$2" status --quiet 2>/dev/null
}

wait_current() {
  if ! retry is_current "$1" "$2"; then
    echo "$1: schema still behind this release after ${WAIT_SECONDS}s" >&2
    dbmate_on "$1" "$2" status >&2 || true
    exit 1
  fi
  echo "$1: schema is current"
}

# run <action>: the action for every database that was given
run() {
  given=0
  if [ -n "${DATABASE_URL:-}" ]; then
    "$1" postgres DATABASE_URL
    given=1
  fi
  if [ -n "${TIMESCALE_URL:-}" ]; then
    "$1" timescale TIMESCALE_URL
    given=1
  fi
  if [ "$given" = "0" ]; then
    echo "neither DATABASE_URL nor TIMESCALE_URL is set" >&2
    exit 2
  fi
}

case "${1:-apply}" in
  apply) run apply ;;
  wait) run wait_current ;;
  *)
    echo "usage: migrate [apply|wait]" >&2
    exit 2
    ;;
esac
