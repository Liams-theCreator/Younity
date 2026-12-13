#!/usr/bin/env bash
# From an isolated checkout with the API and web lockfiles installed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if (( $# != 1 )) || [[ ! "$1" =~ ^(chrome|firefox|edge)$ ]]; then
  echo "Usage: $0 chrome|firefox|edge" >&2
  exit 2
fi
base_port=${COMPAT_PORT:-19463}
export FRONTEND_ORIGIN="https://localhost:$base_port"
pg_port=$((base_port + 2))
export PORT=$((base_port + 3))
python - "$base_port" <<'PORTS'
import socket, sys
base = int(sys.argv[1])
for port in (base, base + 2, base + 3):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(("127.0.0.1", port))
PORTS
git rev-parse HEAD
uname -srmo
node --version
tmp=$(mktemp -d)
export EVENT_IMAGE_DIRECTORY="$tmp/images"
export VERIFICATION_TEST_MAIL_DIR="$tmp/verification-mail"
mkdir -m 700 "$VERIFICATION_TEST_MAIL_DIR"
export EMAIL_VERIFICATION_CODE_SECRET="$(openssl rand -hex 32)"
prefix="younity-compat-$$"
export COMPAT_DB_CONTAINER="$prefix-db"
api_pid=
cleanup() {
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true; fi
  for file in "$tmp"/*.cid; do
    [[ -s "$file" ]] && docker rm -fv "$(cat "$file")" >/dev/null 2>&1 || true
  done
  rm -rf "$tmp"
}
trap cleanup EXIT
export DEMO_ACCOUNT_PASSWORD="Demo-1-$(openssl rand -hex 16)"
export JWT_SECRET="$(openssl rand -hex 32)" JWT_TTL_SECONDS=3600
pg_password=$(openssl rand -hex 20)
export DATABASE_URL="postgresql://checks:$pg_password@127.0.0.1:$pg_port/compat_browser_test"
export CORS_ORIGINS="$FRONTEND_ORIGIN"
export NODE_ENV=development SMTP_PASSWORD=verification-test-fixture MAIL_FROM=checks@younity.test ADMIN_DECISION_EMAIL_ENABLED=false
docker run -d --cidfile "$tmp/db.cid" --name "$prefix-db" -p 127.0.0.1:$pg_port:5432 -e POSTGRES_USER=checks -e POSTGRES_DB=compat_browser_test -e POSTGRES_PASSWORD="$pg_password" postgres:17 >/dev/null
for i in {1..60}; do docker exec "$prefix-db" pg_isready -h localhost -U checks >/dev/null && break; sleep 1; done
(cd apps/api && npm run build && npm run db:setup && npm run db:demo-accounts) >"$tmp/setup.log" || { tail -30 "$tmp/setup.log"; exit 1; }
(cd apps/api && exec node --import ../../tests/mock-verification-mail.mjs dist/main.js) >"$tmp/api.log" 2>&1 &
api_pid=$!
npm run build --prefix apps/web
cat >"$tmp/Caddyfile" <<CADDY
$FRONTEND_ORIGIN {
  bind 127.0.0.1
  tls internal
  handle /api/* {
    reverse_proxy 127.0.0.1:$PORT
  }
  handle {
    root * /srv
    try_files {path} /index.html
    file_server
  }
}
CADDY
docker run -d --cidfile "$tmp/web.cid" --name "$prefix-web" --network host -v "$tmp/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/apps/web/dist:/srv:ro" caddy:2-alpine >/dev/null
for i in {1..60}; do curl -kfsS "$FRONTEND_ORIGIN/api/health" >/dev/null 2>&1 && break; sleep 1; done
curl -kfsS "$FRONTEND_ORIGIN/api/health" >/dev/null
python tests/compatibility/journeys.py "$@"
