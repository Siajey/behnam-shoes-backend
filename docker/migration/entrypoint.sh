#!/bin/sh
set -e

echo "Waiting for PostgreSQL..."

until nc -z "$(cat /run/secrets/BEHNAM_SHOES_DB_HOST)" "$(cat /run/secrets/BEHNAM_SHOES_DB_PORT)"
do
    echo "PostgreSQL unavailable..."
    sleep 3
done

echo "PostgreSQL reachable."

npm run migrate

echo "Migration finished."