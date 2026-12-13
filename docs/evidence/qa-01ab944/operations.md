# Operations rehearsal · isolated fixtures only

## Runtime and reproducibility

Reviewed `.github/workflows/ci.yml` and `.github/workflows/browser-compatibility.yml`. The tested code is a Git archive of 01ab944. Node 22.23.2 ran builds and suites on Debian 13.8. Both apps were installed from their locks with npm ci. PostgreSQL 17.12 came from the temporary @embedded-postgres/linux-x64 17.12.0-beta.19 package. The archive of d1df8b1 shared the installed API dependencies and built its own Prisma client and Nest output. Use a private temporary work directory, synthetic secrets, local mail capture, loopback listeners and separate empty databases. Never reuse deployment credentials. No shared environment was used.

### Docker diagnosis

Run these read-only commands in the target execution context.

```sh
id
docker context show
docker context inspect --format '{{.Endpoints.docker.Host}}'
systemctl is-active docker
stat -c '%a %U %G' /run/docker.sock
docker info
docker compose --env-file /dev/null config -q
docker compose --env-file /dev/null -f compose.yml -f tests/compose.startup.yml config -q
```

The default context points to unix:///var/run/docker.sock. On the host the daemon was active and the socket was mode 0660, root:docker. The user belonged to back and users. Docker returned permission denied both under and outside sandboxing. Compose configuration passed with temporary POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, API_DATABASE_URL, JWT_SECRET, STARTUP_TEST_GID and mail directory settings. No permissions, group memberships, contexts or daemon settings were changed.

**Outstanding on a Docker-enabled runner.** Follow CI's startup job using an isolated checkout, an unused project name and free ports. Use a private fixture directory and generated test environment. Do not reuse a project or named volume. Example after setting those inputs and COMPOSE_PROJECT_NAME to a unique test project:

```sh
export COMPOSE_FILE=compose.yml:tests/compose.startup.yml
docker compose config -q
docker compose up -d --build --wait
docker compose ps
docker compose exec -T api npm run db:status
docker compose port caddy 443
docker compose restart
docker compose up -d --wait
docker compose stop
docker compose up -d --wait
docker compose down
```

Check the actual mapped HTTPS port, health, frontend and a protected route after each start. Verify Caddy blocks public metrics, passes Origin and forwards websocket upgrades. Write a uniquely named synthetic event before restart and compare the same ID and fields after restart and recreation with the same project volume. Exercise SIGTERM and upstream loss while connected. Inspect logs with credentials redacted. Verify the standalone run.sh workflow separately per CI. Release only the disposable fixture volume after validating the project identity. None of these container runtime checks is recorded as passed.

### Commands used on the host

With the temporary PG binaries on PATH, a private generated password file and the temporary directory set as WORK, initialize a new instance. Use a different unused port if necessary and update all local URLs consistently.

```sh
initdb -D "$WORK/db" --pwfile="$WORK/pw" -A scram-sha-256
pg_ctl -D "$WORK/db" -o "-h 127.0.0.1 -p 20465 -k $WORK" -l "$WORK/db.log" start
```

Create ci_test, upgrade_test, fail_test, dep_test and browser_test on that instance. Set DATABASE_URL and TEST_DATABASE_URL explicitly to ci_test for the main API suites. Use the CI frontend origin and CORS settings. From the archived candidate root:

```sh
bash -n run.sh
python3 -m unittest discover -s tests -v
(cd apps/api && npm ci && npm run prisma:validate && npm run build && npm run db:setup && npm run db:status && npx prisma migrate diff --config ./prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code && npm run lint && npm test -- --maxWorkers=3 && npm run test:e2e)
(cd apps/web && npm ci && npm run build && npm run lint && npm test -- --maxWorkers=3)
```

Build invokes Prisma generation and web build runs TypeScript. For live admin tests, use the dependency checkout d9db156b00804d84252e97f56ba16e9249018da0 and the prepare-admin-backend.mjs step in CI. Point both database URLs at dep_test. This run reused the installed candidate API dependencies for that checkout. Build, run db:setup and the 32 admin-applications integration cases there. Run test:admin-integration in the candidate API with ADMIN_REVIEW_API_DIRECTORY pointing at that dependency. The nine cases skipped by the standard web suite passed here.

## Migration and failure recovery

- Clean path applied 19 migrations, checked status and compared the live database against schema.prisma with no drift.
- Upgrade path applied the baseline's 18 migrations, seed and demo accounts. The old API issued a real session and created an organizer draft. Stopped it, compared all 21 application tables before and after the sole new migration, excluding Prisma metadata and the new table. For each table, used row count and MD5 over ordered row text as a change detector. All matched. Six tables had rows. Both new indexes were present. This is a functional rehearsal, not a large-volume performance test.
- Failure path used only fail_test at migration 18. A deliberately created empty relation named session_rotations caused P3018 / 42P07. After inspecting and removing only that known fixture, ran the following in the candidate API against fail_test.

```sh
npx prisma migrate resolve --config ./prisma7.config.ts --rolled-back 20261212000000_session_rotation
npm run db:migrate:deploy
npm run db:status
```

Status was current. Never apply this repair blindly to a real table. Inspect data, partial DDL and migration history, take a backup and choose an appropriate forward repair or restore. A failed migration, a code rollback and a database restore are different procedures. No full backup restore was exercised.

## Proxy, two API processes and rollback

Temporary Caddy 2.11.9 used a local TLS certificate for localhost, bound to 127.0.0.1:20463, blocked /api/metrics, redirected /api, and proxied API paths to A on 20466 or B on 20467. A test-only X-Test-Instance header selected B deterministically. This is not a production routing rule. Each API ran in a separate Node process with the same PostgreSQL database, signing key and frontend origin. An isolated bootstrap copy bound to loopback and allowed the parent test process to invoke the real NotificationDeliveryService through process IPC. No HTTP test endpoint was added. Delivery events used random fixture IDs, not business writes. Browser business notifications were tested separately.

1. Check /api/health on both upstreams and public metrics denial. Use a seeded organizer login through A. Probe and extend on B, then verify the prior credential is anonymous on A. Test the pre-upgrade cookie, which can read but cannot renew, then log it out.
2. Open an authenticated Socket.IO websocket on B and deliver one control event on B. Emitting only on A did not reach B in the observation window. Log out through A. After two seconds of idle time the B socket was still connected. Publish on B and require disconnect with no second notification. Check renewal denial. Repeat with a suspended fixture. Change the role to student and check organizer denial before and after renewal. Restore the test account.
3. Race both renewal requests with one cookie five times. Race logout and renewal in each iteration. Check both API instances after completion. Separately use two same-origin browser tabs sharing a cookie, with concurrent browser requests routed to A and B. The tab test uses a protected probe and direct requests to exercise the backend independently of the UI lock.
4. Stop B with an active socket, verify 502 for the unavailable target and continued access through A. Restart B, stop and restart the proxy and reconnect using the live session. Reconnection was explicit. Do not infer automatic production failover. Issue a four-second session in a separate process to test natural expiry, socket closure, renewal denial and expired-row cleanup on login. This short process tested backend expiry only.
5. Revoke an active credential, drain both processes and restart PostgreSQL using pg_ctl restart -m fast. A fresh candidate process still rejected that credential. Stop the candidate before the isolated negative control. The baseline API with the unchanged signing key accepted the revoked credential. Stop the baseline, replace the key, restart the baseline and check rejection and fresh login. Reopen the candidate with the replacement key and verify both rejection of the former token and acceptance of the fresh legacy login. The session table remained intact.

**Operational rule.** Drain every incompatible validator, including old socket processes, before enabling rotation. On downgrade never reopen the old API with a key that verifies candidate cookies. Use a new key across the fleet, invalidate prior credentials, disconnect sessions and force fresh sign-in. Prefer a forward repair. Before removing any schema, account for revocation history and retained credentials. See the [release checklists](../../phase-4-pull-request.md).

## Browser method

A second Caddy TLS listener on 20563 served the production static build with SPA fallback and proxied /api to the compiled Nest server on 20566. The browser database was independent and used the project's test mail preload. From the test archive run each of the following for chrome, firefox and edge with the corresponding binary paths and local AXE_FILE set.

```sh
python3 tests/compatibility/session.py "$product"
python3 tests/compatibility/accessibility.py "$product"
python3 tests/compatibility/journeys.py "$product"
```

Use the 40-second API only for session.py. Restart with the 1,800-second default for the other probes. Reseed the deleted demo student before each journey. The canonical journey needs Docker. This rehearsal substituted only the Docker psql event-date fixture call in a temporary copy with the same parameterized update via node-postgres. All diagnostic predicates remained unchanged. For the favicon control, run five fresh Chrome contexts per mode. Navigate from an invalid reset to recovery immediately, after 500 ms or via the in-app link. Record favicon response statuses and failures, then decode the linked image and measure its natural dimensions. The explicit decode can itself generate a request.
