#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

usage() {
  cat <<'HELP'
Usage: ./run.sh [--watch] [--monitoring] [-d|--detach]
       ./run.sh --down
       ./run.sh [-h|--help]

  (default)       Start services detached and return to your shell when ready.
  -d, --detach    Same as the default (kept for compatibility).
  --watch         Watch source changes in the foreground; Ctrl+C stops services.
  --monitoring    Start Grafana, Prometheus, and the monitoring services.
  --down          Stop and remove all Younity containers, including monitoring.
  -h, --help      Show this help.

Logs: docker compose logs -f
Logs with monitoring: docker compose -f compose.yml -f compose.monitoring.yml logs -f
Reset: ./clean --help
HELP
}

detach=true
monitoring=false
down=false

for argument in "$@"; do
  case "$argument" in
    -d|--detach) detach=true ;;
    --watch) detach=false ;;
    --monitoring) monitoring=true ;;
    --down) down=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $argument" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "$down" == true ]]; then
  exec docker compose down --remove-orphans
fi

compose_cmd=(docker compose)
if [[ "$monitoring" == true ]]; then
  compose_cmd+=(-f compose.yml -f compose.monitoring.yml)
fi

compose() {
  "${compose_cmd[@]}" "$@"
}

if [[ "$detach" == false ]]; then
  echo "Foreground mode (source watching). Use --detach for background mode."
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. Install Docker Engine and Docker Compose 2.32 or newer." >&2
  exit 1
fi
if ! compose_version=$(docker compose version --short 2>/dev/null); then
  echo "Docker Compose is required (version 2.32 or newer)." >&2
  exit 1
fi
if [[ "$compose_version" =~ ^v?([0-9]+)\.([0-9]+)\.[0-9]+([-+].*)?$ ]]; then
  compose_major=$((10#${BASH_REMATCH[1]}))
  compose_minor=$((10#${BASH_REMATCH[2]}))
else
  echo "Could not determine Docker Compose version: $compose_version" >&2
  exit 1
fi
if (( compose_major < 2 || (compose_major == 2 && compose_minor < 32) )); then
  echo "Docker Compose 2.32 or newer is required (found $compose_version). Upgrade Docker Compose." >&2
  exit 1
fi
if [[ "$detach" == false ]] && ! docker compose watch --help | grep -- '--no-up' >/dev/null; then
  echo "Upgrade Docker Compose to version 2.32 or newer for Watch support." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not available. Start the daemon and check your user's Docker permissions." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  if ! command -v openssl >/dev/null 2>&1; then
    echo "Install OpenSSL, or copy .env.example to .env and configure matching database credentials." >&2
    exit 1
  fi

  database_password=$(openssl rand -hex 24)
  jwt_secret=$(openssl rand -hex 48)
  verification_secret=$(openssl rand -hex 32)
  grafana_password=$(openssl rand -hex 24)
  postgres_monitor_password=$(openssl rand -hex 24)

  (
    umask 077
    sed \
      -e "s/REPLACE_WITH_LOCAL_PASSWORD/$database_password/g" \
      -e "s/REPLACE_WITH_GENERATED_JWT_SECRET/$jwt_secret/g" \
      -e "s/REPLACE_WITH_LOCAL_GRAFANA_PASSWORD/$grafana_password/g" \
      -e "s/REPLACE_WITH_LOCAL_MONITOR_PASSWORD/$postgres_monitor_password/g" \
      -e "s/REPLACE_WITH_GENERATED_CODE_SECRET/$verification_secret/g" \
      .env.example > .env
  )

  unset database_password jwt_secret verification_secret grafana_password postgres_monitor_password
  echo "Created .env with generated local database, JWT, and monitoring credentials."
fi

if ! grep -q '^JWT_SECRET=' .env; then
  jwt_secret=$(openssl rand -hex 48)
  (umask 077; printf '\nJWT_SECRET=%s\nJWT_TTL_SECONDS=1800\n' "$jwt_secret" >> .env)
  unset jwt_secret
fi

if ! awk -F= '/^EMAIL_VERIFICATION_CODE_SECRET=/ { value = $2 }
  END { exit !(value != "" && value != "REPLACE_WITH_GENERATED_CODE_SECRET") }' .env; then
  verification_secret=$(openssl rand -hex 32)
  (umask 077; printf '\nEMAIL_VERIFICATION_CODE_SECRET=%s\n' "$verification_secret" >> .env)
  unset verification_secret
fi

compose config --quiet

# Stop services on failure or exit and retain database and certificate volumes.
watch_pid=""

stop_watcher() {
  if [[ -n "$watch_pid" ]]; then
    kill "$watch_pid" 2>/dev/null || true
    wait "$watch_pid" 2>/dev/null || true
    watch_pid=""
  fi
}

cleanup() {
  stop_watcher
  compose stop || true
}

detach_services() {
  stop_watcher
  trap - EXIT INT TERM
  echo "Services are running in the background (source watching is disabled)."
  echo "Logs: ${compose_cmd[*]} logs -f"
  echo "Stop and remove: ./run.sh --down"
  exit 0
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if ! compose up --build --wait --wait-timeout 180; then
  echo "Startup failed. Service status and recent logs:" >&2
  compose ps -a >&2 || true
  compose logs --no-color --tail 60 >&2 || true
  exit 1
fi

mkdir -p .local/certs
if compose exec -T caddy sh -c '
  for attempt in $(seq 1 30); do
    test -f /data/caddy/pki/authorities/local/root.crt && exit 0
    sleep 1
  done
  exit 1
' && compose cp caddy:/data/caddy/pki/authorities/local/root.crt .local/certs/root.crt; then
  echo "Local HTTPS certificate: $PWD/.local/certs/root.crt"
  echo "First run on Ubuntu/Debian:"
  echo "  sudo install -m 0644 '$PWD/.local/certs/root.crt' /usr/local/share/ca-certificates/younity-caddy.crt"
  echo "  sudo update-ca-certificates"
  echo "Restart your browser; import the certificate there if it uses a separate trust store."
else
  echo "Could not export Caddy's certificate. Check: ${compose_cmd[*]} logs caddy" >&2
  exit 1
fi

echo "Frontend: https://localhost:8443"
echo "Backend:  https://localhost:8443/api/"
if [[ "$monitoring" == true ]]; then
  echo "Grafana:  http://localhost:3001"
fi

if [[ "$detach" == true ]]; then
  detach_services
fi

echo "Watching source changes. Press Ctrl+C to stop."
echo "Logs: ${compose_cmd[*]} logs -f"
"${compose_cmd[@]}" watch --no-up </dev/null &
watch_pid=$!
wait "$watch_pid"
