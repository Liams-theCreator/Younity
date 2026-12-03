#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../apps/api"
# Docker picks a free loopback port. Only this container holds the demo data.
export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
db=$(docker run -d --rm --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD -e POSTGRES_DB=analytics_test -p 127.0.0.1::5432 postgres:17)
trap 'docker rm -f "$db" >/dev/null' EXIT
for ((attempt=0; attempt<30; attempt++)); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d analytics_test >/dev/null; then break; fi
  sleep 1
done
docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d analytics_test

address=$(docker port "$db" 5432/tcp)
export DATABASE_URL="postgresql://postgres:${POSTGRES_PASSWORD}@${address}/analytics_test"
export TEST_DATABASE_URL="$DATABASE_URL" NODE_ENV=test FRONTEND_ORIGIN=https://localhost:8443
export JWT_SECRET
JWT_SECRET=$(node -p "require('node:crypto').randomBytes(32).toString('hex')")
export JWT_TTL_SECONDS=900

npm run prisma:generate
npm run db:setup
npm run test:e2e -- test/bookings.e2e-spec.ts -t 'organizer activity analytics' --reporter=verbose --hideSkippedTests
