#!/usr/bin/env bash
# Apply migrations 001-004 (in order) to the throwaway harness container only.
# Usage: tests/rls/run-migrations.sh [database]   (default: cleancall_rls_test)
# Each file runs with ON_ERROR_STOP and --single-transaction, as the production
# operator is told to apply them.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
MIGRATIONS="$HERE/../../supabase/migrations"
CONTAINER="cleancall-rls-pg"
DB="${1:-cleancall_rls_test}"

case "$DB" in
  cleancall_rls_test|cleancall_rls_test_*) ;;
  *) echo "refusing database '$DB': not a harness database" >&2; exit 1 ;;
esac

if [ "$(docker inspect -f '{{ index .Config.Labels "cleancall.rls-harness" }}' "$CONTAINER" 2>/dev/null)" != "true" ]; then
  echo "container $CONTAINER is not the RLS harness container" >&2
  exit 1
fi

for f in 001_initial_schema 002_phase2_admin 003_phase3_collection_requests 004_phase4_auth_self_service; do
  echo "applying $f.sql to $DB"
  docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$CONTAINER" psql -X -q -U postgres -d "$DB" \
    -v ON_ERROR_STOP=1 --single-transaction -f - < "$MIGRATIONS/$f.sql"
done
