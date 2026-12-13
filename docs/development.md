# Development and verification

Use Node 22.23.2 from [.nvmrc](../.nvmrc). Install dependencies independently; this repository does not use a root npm workspace.

```bash
nvm install
nvm use
npm ci --prefix apps/api
npm ci --prefix apps/web
npm --prefix apps/api run prisma:generate
```

The simplest integrated environment is ./run.sh --watch from the repository root. It runs PostgreSQL, the API, Vite and the HTTPS proxy with source watching. See [setup](../README.md#instructions) and [SMTP configuration](email-verification-fix.md). Host-side API development additionally needs its database environment variables and the PDF runtime dependencies installed by the [API Dockerfile](../apps/api/Dockerfile); using the container avoids differences in Pango/Cairo bindings.

## Checks

Run these from the repository root:

```bash
npm --prefix apps/api run prisma:validate
npm --prefix apps/api run lint
npm --prefix apps/api test
npm --prefix apps/api run build
npm --prefix apps/web run lint
npm --prefix apps/web test
npm --prefix apps/web run build
git diff --check
```

The web build includes TypeScript checking. On Debian or Ubuntu, install `python3-gi-cairo`, `gir1.2-pango-1.0` and `poppler-utils` for host-side ticket tests. Run database suites sequentially because some tests count the entire review queue. Individual concurrency tests still issue simultaneous requests. Database-dependent tests require a dedicated disposable PostgreSQL database and the environment required by the relevant test suite. Never point integration tests or fixture commands at a shared or production database.

```bash
npm --prefix apps/api run test:e2e -- --maxWorkers=1
```

Read [.github/workflows](../.github/workflows) for the exact service setup, database URLs, migration sequence and environment used in CI. Reproduce that setup before interpreting a missing database, SMTP or PDF dependency as an application failure. The workflows also cover HTTPS startup/auth journeys and browser compatibility; plain unit tests are not a substitute for them.

## Reproducible feature checks

- [Analytics](organizer-activity-analytics.md): disposable database and authenticated booking/cancellation journey.
- [Browser matrix](browser-compatibility.md): browser products, fixtures and recorded outcomes.
- [Accessibility](accessibility-audit.md): automated and manual checks plus known limitations.
- [Admin integration](admin-review-integration.md): application review with real persistence.
- [Public API](../apps/api/README.md): key creation, rate limits and draft operations.
- [Monitoring](monitoring.md): dashboard, metrics and alert verification.

For manual multi-role tests use separate browser profiles/private sessions. A shared cookie jar can silently switch the acting user. Check persisted state after reload, not only success messages. Physical camera scanning must be tested with an actual camera even when automated QR decoding passes.

## Changes and pull requests

Fetch main, preserve existing work and create an isolated branch. Keep changes focused, run affected checks, document skipped checks and reference the issue in the PR. Do not commit .env, credentials, private proofs, session cookies or generated local artifacts. Follow repository instructions and existing component/API conventions. Keep migrations committed and avoid rewriting migrations already applied elsewhere.

Update the current guides when behavior changes. Historical records retain their original scope; do not use them as current acceptance evidence without rerunning the checks.
