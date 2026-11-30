#!/usr/bin/env bash
# Start/stop/reset the throwaway RLS test Postgres 17 container.
#   tests/rls/harness.sh up      start container (data in tmpfs), wait ready, apply 001-004
#   tests/rls/harness.sh down    stop and remove the container
#   tests/rls/harness.sh reset   down + up
#   tests/rls/harness.sh status  print container state
# Touches only the container "cleancall-rls-pg". Never reads .env*/.db.local.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
COMPOSE=(docker compose -f "$HERE/docker-compose.rls.yml")
CONTAINER="cleancall-rls-pg"

wait_ready() {
  # TCP check through 127.0.0.1 inside the container: the init-phase temporary
  # server only listens on a unix socket, so this passes only for the real one.
  for _ in $(seq 1 60); do
    if docker exec "$CONTAINER" psql -h 127.0.0.1 -U postgres -d cleancall_rls_test -tAc 'select 1' >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "container did not become ready" >&2
  return 1
}

case "${1:-}" in
  up)
    "${COMPOSE[@]}" up -d
    wait_ready
    "$HERE/run-migrations.sh"
    echo "RLS harness ready. export RLS_TEST_DATABASE_URL=postgresql://postgres:rls_test_only@127.0.0.1:54329/cleancall_rls_test"
    ;;
  down)
    "${COMPOSE[@]}" down --volumes --remove-orphans
    ;;
  reset)
    "$0" down
    "$0" up
    ;;
  status)
    docker ps -a --filter "name=^${CONTAINER}$" --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
    ;;
  *)
    echo "usage: $0 {up|down|reset|status}" >&2
    exit 2
    ;;
esac
