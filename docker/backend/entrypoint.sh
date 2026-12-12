#!/bin/sh
set -e

echo "=== Waiting for PostgreSQL ==="

DB_HOST_FILE="/run/secrets/DB_HOST"
DB_PORT_FILE="/run/secrets/DB_PORT"

if [ -f "$DB_HOST_FILE" ] && [ -f "$DB_PORT_FILE" ]; then
  DB_HOST="$(cat "$DB_HOST_FILE")"
  DB_PORT="$(cat "$DB_PORT_FILE")"
else
  DB_HOST="${DB_HOST:-postgres}"
  DB_PORT="${DB_PORT:-5432}"
fi

until nc -z "$DB_HOST" "$DB_PORT"; do
  echo "PostgreSQL unavailable at $DB_HOST:$DB_PORT - retrying..."
  sleep 3
done

echo "=== Running create-admin.js ==="
if node /app/scripts/create-admin.js; then
  echo "Admin script succeeded - starting the backend"
else
  status=$?
  echo "Admin script failed (exit $status)" >&2
  exit "$status"
fi

echo "=== Starting Node.js application ==="
exec node /app/dist/src/main.js