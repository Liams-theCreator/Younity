# Local monitoring

Run these commands from the repository root. The monitoring Compose file extends
the normal Younity stack and uses its PostgreSQL database and Resend SMTP settings.

## Configure and start

For a fresh checkout, follow the [setup instructions](../README.md#instructions)
and run `./run.sh` once to generate private application and monitoring credentials.
Keep the generated `.env` and fill in the alert delivery settings below before
starting monitoring. For existing deployments, preserve the original credentials.

| Variable | Purpose |
| --- | --- |
| `GRAFANA_ADMIN_PASSWORD` | Initial password for Grafana's `admin` account. |
| `POSTGRES_MONITOR_PASSWORD` | Dedicated password for the `younity_monitor` PostgreSQL role. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Existing database administrator credentials and database name used to initialize the monitoring role. |
| `API_DATABASE_URL`, `JWT_SECRET` | Existing application settings required by the base Compose file. |
| `ALERT_SMTP_PASSWORD` | Resend sending key from the ignored root `.env`. Compose mounts it as `/run/secrets/alert_smtp_password` for Alertmanager. |
| `ALERT_EMAIL_FROM` | Plain sender address on your verified Resend domain. |
| `ALERT_EMAIL_TO` | Real inbox for firing and resolved notifications. |

Alertmanager connects to `smtp.resend.com:587` as `resend` and requires STARTTLS.
See the [email setup guide](email-verification-fix.md) for Resend's shared test sender.

Generate distinct passwords with `openssl rand -hex 24` and put them in the local
`.env`. Grafana uses its stored credentials after the first startup. On an
existing Grafana volume, sign in with the account's current password.

```sh
docker compose -f compose.yml -f compose.monitoring.yml config --quiet
./run.sh --monitoring
docker compose -f compose.yml -f compose.monitoring.yml ps
```

If Caddy was already running before you updated this checkout, recreate its
container to load the current bind-mounted configuration.

```sh
docker compose -f compose.yml -f compose.monitoring.yml up -d --no-deps --force-recreate caddy
```

The `postgres-monitor-init` service runs the [role setup SQL](../infra/monitoring/postgres-monitor.sql)
after PostgreSQL becomes healthy. It creates or updates the dedicated login and
grants `pg_monitor` and database connect access. It exits successfully before
the exporter starts. This works with fresh and existing volumes using the
administrator credentials for the actual database.

To initialize the role explicitly on an existing database or apply a new
`POSTGRES_MONITOR_PASSWORD`, run these commands after updating `.env`.

```sh
docker compose -f compose.yml -f compose.monitoring.yml up -d --wait db
docker compose -f compose.yml -f compose.monitoring.yml run --rm postgres-monitor-init
docker compose -f compose.yml -f compose.monitoring.yml up -d postgres-exporter
```

## Dashboard and scrape checks

Sign in at [Grafana](http://localhost:3001/login) and open
[Younity Operations](http://localhost:3001/d/younity-operations/younity-operations).
It shows API availability, requests per minute, 5xx responses per minute, p95
response time, PostgreSQL connections by database and PostgreSQL availability. Allow at least two
15-second scrapes for rate queries. Generate traffic between scrapes to see
changes in the request and latency panels.

```sh
curl --cacert .local/certs/root.crt -sS -o /dev/null -w '%{http_code}\n' https://localhost:8443/api/categories
curl --cacert .local/certs/root.crt -sS -o /dev/null -w '%{http_code}\n' https://localhost:8443/api/monitoring-demo-missing
curl --cacert .local/certs/root.crt -sS -o /dev/null -w '%{http_code}\n' https://localhost:8443/api/metrics
curl --cacert .local/certs/root.crt -sS -o /dev/null -w '%{http_code}\n' https://localhost:8443/api/metrics/
```

Expect `200`, `404`, `404`, and `404`, respectively. Prometheus continues
to scrape `http://api:3000/api/metrics` over Docker. Prometheus, Alertmanager,
and the PostgreSQL exporter have no published host ports. In Grafana Explore,
select **Younity Prometheus** and run these queries.

| Query | Expected result |
| --- | --- |
| `up{job="younity-api"}` | `1` |
| `up{job="younity-postgres"}` | `1` |
| `pg_up{job="younity-postgres"}` | `1`, confirming the database connection |
| `younity_http_requests_total{job="younity-api"}` | Separate `status_code` series for 200 and 404 after the requests |
| `younity_http_request_duration_seconds_count{job="younity-api"}` | Observations for both statuses |

## Outage demo

Start with API availability at **Up**, then stop only the API service. The rule
waits for 30 seconds of scrape failure. Allow about a minute and look for a
new email with `[FIRING]` in the subject in `ALERT_EMAIL_TO`.

```sh
docker compose -f compose.yml -f compose.monitoring.yml stop api
```

Restore the API even if the email did not arrive.

```sh
docker compose -f compose.yml -f compose.monitoring.yml start api
```

Wait for API availability to return to **Up** and look for a new `[RESOLVED]`
email in the same inbox. If either notification is missing, check spam and inspect
`docker compose -f compose.yml -f compose.monitoring.yml logs prometheus alertmanager`.
Stop the local stack with `./run.sh --down`.
