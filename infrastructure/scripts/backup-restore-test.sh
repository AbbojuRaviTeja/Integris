#!/usr/bin/env bash
# Proves that a backup of the local database can be restored, and that what comes back matches.
# It makes a backup, restores it into a separate scratch database, compares row counts of every
# table, and removes the scratch database. The real database is only read.
# Needs the Docker Compose postgres service to be running. Reports how long the steps took.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
user="${POSTGRES_MIGRATION_USER:-integris_migrator}"
scratch="integris_restore_test"
psql_in() { docker compose exec -T -e PGPASSWORD="$POSTGRES_MIGRATION_PASSWORD" postgres psql -h 127.0.0.1 -U "$user" -v ON_ERROR_STOP=1 -At "$@"; }

start=$(date +%s)
docker compose exec -T -e PGPASSWORD="$POSTGRES_MIGRATION_PASSWORD" postgres \
  pg_dump -h 127.0.0.1 -U "$user" -Fc integris > /tmp/integris-backup.dump
backed=$(date +%s)
size=$(wc -c < /tmp/integris-backup.dump)

psql_in -d postgres -c "DROP DATABASE IF EXISTS $scratch" >/dev/null
psql_in -d postgres -c "CREATE DATABASE $scratch" >/dev/null
docker compose exec -T -e PGPASSWORD="$POSTGRES_MIGRATION_PASSWORD" postgres \
  pg_restore -h 127.0.0.1 -U "$user" -d "$scratch" --no-owner --no-privileges < /tmp/integris-backup.dump
restored=$(date +%s)

tables=$(psql_in -d integris -c "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY 1")
mismatch=0
count_all() {
  local database="$1" sql=""
  for table in $tables; do sql+="SELECT '$table', count(*) FROM \"$table\" UNION ALL "; done
  psql_in -d "$database" -c "${sql% UNION ALL } ORDER BY 1"
}
original=$(count_all integris)
copy=$(count_all "$scratch")
if [ "$original" != "$copy" ]; then mismatch=1; diff <(echo "$original") <(echo "$copy") || true; fi
psql_in -d postgres -c "DROP DATABASE $scratch" >/dev/null
rm -f /tmp/integris-backup.dump

echo "Tables compared: $(echo "$tables" | wc -w). Backup: $((backed - start))s, ${size} bytes. Restore: $((restored - backed))s."
if [ "$mismatch" = 0 ]; then echo "RESTORE TEST PASSED: every table has the same number of rows."; else echo "RESTORE TEST FAILED: row counts differ." >&2; exit 1; fi
