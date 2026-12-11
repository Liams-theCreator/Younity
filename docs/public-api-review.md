# Issue #41 · Public event drafts API

## Summary

Branch `feat/41-public-event-drafts-api` implements issue #41. External scripts can create, list, read, replace and delete an approved organizer’s drafts at `/api/v1/event-drafts`. An API-created draft is the same event the organizer sees in the dashboard and can edit and publish with their website session. All work is local and uncommitted.

## Changes by file

| File | Changes and purpose |
| --- | --- |
| [Prisma schema](../apps/api/prisma/schema.prisma#L147) | Adds the user’s key collection. The [key model](../apps/api/prisma/schema.prisma#L152) stores the owner, unique SHA-256 digest, issuance and revocation times, and per-key rate window. |
| [SQL migration](../apps/api/prisma/migrations/20261204000000_organizer_api_keys/migration.sql#L1) | Creates the key table, defines the [owner foreign key](../apps/api/prisma/migrations/20261204000000_organizer_api_keys/migration.sql#L10) with cascading cleanup, and adds [digest and owner indexes](../apps/api/prisma/migrations/20261204000000_organizer_api_keys/migration.sql#L14). |
| [API package scripts](../apps/api/package.json#L31) | Exposes the local administration command as `npm run draft-key`. |
| [Key CLI](../apps/api/prisma/draft-key.ts#L10) | Validates the action and UUID, [issues and prints a secret once](../apps/api/prisma/draft-key.ts#L23), or [revokes by key ID](../apps/api/prisma/draft-key.ts#L31). |
| [Shared organizer access rule](../apps/api/src/auth/organizer-access.ts#L7) | Requires the ORGANIZER role, ACTIVE account and exactly one approved organization. |
| [Website role guard](../apps/api/src/auth/guards/roles.guard.ts#L44) | Uses that shared rule for the organizer’s effective website role. The existing JWT strategy still verifies email. |
| [Draft key operations](../apps/api/src/public-api/draft-key.ts#L5) | Selects the current access fields, [checks email and organizer eligibility](../apps/api/src/public-api/draft-key.ts#L16), [hashes keys](../apps/api/src/public-api/draft-key.ts#L20), [issues 32 random bytes](../apps/api/src/public-api/draft-key.ts#L24) and [records revocation](../apps/api/src/public-api/draft-key.ts#L39). |
| [API key guard](../apps/api/src/public-api/api-key.guard.ts#L26) | Authenticates the header, [counts requests in PostgreSQL](../apps/api/src/public-api/api-key.guard.ts#L47), [returns 429 when the window is full](../apps/api/src/public-api/api-key.guard.ts#L56) and hands the verified user ID to the [route parameter decorator](../apps/api/src/public-api/api-key.guard.ts#L17). |
| [Public API module](../apps/api/src/public-api/public-api.module.ts#L7) | Registers the guard and controller with the organizer and Prisma modules. |
| [Root module](../apps/api/src/app.module.ts#L39) | Mounts the public module alongside the existing website modules. |
| [Public controller](../apps/api/src/public-api/event-drafts.controller.ts#L98) | Protects every route and documents shared errors, [request and response examples](../apps/api/src/public-api/event-drafts.controller.ts#L40), and the [quota](../apps/api/src/public-api/event-drafts.controller.ts#L116). Individual handlers document [list and curl](../apps/api/src/public-api/event-drafts.controller.ts#L131), [read](../apps/api/src/public-api/event-drafts.controller.ts#L145), [create](../apps/api/src/public-api/event-drafts.controller.ts#L161), [replace](../apps/api/src/public-api/event-drafts.controller.ts#L175) and [delete](../apps/api/src/public-api/event-drafts.controller.ts#L200). |
| [Swagger configuration](../apps/api/src/config/application.ts#L38) | Registers the header security scheme and documents the CLI commands to issue and revoke credentials. |
| [Organizer event DTO](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L51) | Describes category IDs as UUID array items. Supplies concrete Swagger types for [location](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L60), [online URL](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L67), [image URL](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L73), [deadline](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L80), [capacity](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L85) and [external registration URL](../apps/api/src/organizer-events/dto/create-organizer-event.dto.ts#L92). |
| [Organizer module](../apps/api/src/organizer-events/organizer-events.module.ts#L12) | Exports the existing service so both controllers use the same draft business rules. |
| [Organizer event service](../apps/api/src/organizer-events/organizer-events.service.ts#L137) | Shares the [owned-event reader](../apps/api/src/organizer-events/organizer-events.service.ts#L165), adds a [draft-only read](../apps/api/src/organizer-events/organizer-events.service.ts#L141) and [full replacement](../apps/api/src/organizer-events/organizer-events.service.ts#L145), and scopes the [delete lock and write](../apps/api/src/organizer-events/organizer-events.service.ts#L193) to eligible records. Replacement reuses the [conditional update](../apps/api/src/organizer-events/organizer-events.service.ts#L360) and its conflict handling. |
| [Organizer service unit tests](../apps/api/src/organizer-events/organizer-events.service.spec.ts#L299) | Updates assertions for the narrower row lock and the final delete predicate. |
| [Public HTTPS integration tests](../apps/api/test/public-event-drafts.e2e-spec.ts#L67) | Creates isolated fixtures and a loopback TLS listener. Covers [all five operations and the dashboard](../apps/api/test/public-event-drafts.e2e-spec.ts#L162), [CLI lifecycle and rejected credentials](../apps/api/test/public-event-drafts.e2e-spec.ts#L218), [ownership and concurrent publication](../apps/api/test/public-event-drafts.e2e-spec.ts#L248), [eligibility changes](../apps/api/test/public-event-drafts.e2e-spec.ts#L308), [rate limiting](../apps/api/test/public-event-drafts.e2e-spec.ts#L356) and [the served Swagger document](../apps/api/test/public-event-drafts.e2e-spec.ts#L382). |
| [API README](../apps/api/README.md#L7) | Adds operator commands, an [HTTPS curl example](../apps/api/README.md#L26), [PUT semantics and dashboard review](../apps/api/README.md#L30), and [quota and error guidance](../apps/api/README.md#L34). |
| [Review report](public-api-review.md#L1) | Records the implementation, reproduction steps, checks and working-tree inventory. |

## How it works

1. For a PUT, the guard reads `X-API-Key`, checks its encoding, hashes the supplied secret and looks up an unrevoked key by digest. Missing, unknown and revoked credentials receive 401. The guard loads the owner’s current role, status, email verification and organization approval. Loss of eligibility returns 403. [Guard](../apps/api/src/public-api/api-key.guard.ts#L31) · [Eligibility](../apps/api/src/public-api/draft-key.ts#L16)
2. A conditional PostgreSQL update consumes one of **60 requests per key per 60 seconds**, shared across all five operations and API processes. The first accepted request opens the window. Concurrent requests serialize on that key’s row. Once the quota is exhausted the guard returns 429 with `Retry-After: 60`. The guard places the verified organizer ID on the request. [Quota and identity](../apps/api/src/public-api/api-key.guard.ts#L47)
3. Nest validates the UUID and creation DTO. Unknown properties such as `createdById`, `organizationId` and `status` are rejected. The service loads an unremoved DRAFT whose creator and approved organization owner match the verified user. Another organizer’s ID returns 404. [PUT handler](../apps/api/src/public-api/event-drafts.controller.ts#L175) · [Validation pipe](../apps/api/src/config/application.ts#L9) · [Draft query](../apps/api/src/organizer-events/organizer-events.service.ts#L141) · [Ownership filter](../apps/api/src/organizer-events/organizer-events.service.ts#L508)
4. PUT requires title, description, format, start date, end date and registration mode. Omitted optional scalars become `null` and omitted `categoryIds` becomes `[]`. Date and category validation precedes the write. The event update and category replacement are atomic. The write checks ownership, approval, DRAFT status, removal state and the previously read timestamp. If the dashboard publishes between read and write, PUT returns 409. DELETE locks and checks the event, then removes the links and conditionally deletes the owned draft in one transaction. [Replacement](../apps/api/src/organizer-events/organizer-events.service.ts#L145) · [Category and date handling](../apps/api/src/organizer-events/organizer-events.service.ts#L215) · [Conditional write](../apps/api/src/organizer-events/organizer-events.service.ts#L360) · [Deletion](../apps/api/src/organizer-events/organizer-events.service.ts#L193)
5. POST assigns DRAFT, the verified creator and their approved organization. The public list and dashboard both read these same event rows. The organizer can open the draft, edit it and publish it through the website’s existing validation. [Creation](../apps/api/src/organizer-events/organizer-events.service.ts#L70) · [Persisted ownership](../apps/api/src/organizer-events/organizer-events.service.ts#L123) · [Dashboard list](../apps/web/src/events/service.ts#L244) · [Website publish action](../apps/web/src/events/service.ts#L330)

## How to try it locally

Run the following in Bash from the checkout root with Docker Compose, OpenSSL, curl and jq available. This example uses a new Compose project and local database. It needs the repo’s usual local ports, including 5432 and 8443, to be free. Keep the shell open for all blocks.

```bash
export COMPOSE_PROJECT_NAME=younity41review
export POSTGRES_DB=younity_drafts_test POSTGRES_USER=younity41
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export JWT_SECRET="$(openssl rand -hex 32)"
export API_DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}"
export FRONTEND_ORIGIN=https://localhost:8443
export DEMO_ACCOUNT_PASSWORD="$(openssl rand -hex 16)"

docker compose up -d --wait db
docker compose build api
docker compose run --rm --no-deps api npm run db:migrate:deploy
docker compose up -d --build --wait
docker compose exec -T -e DEMO_ACCOUNT_PASSWORD api npm run db:demo-accounts

organizer_id="$(docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
  "SELECT id FROM users WHERE email = 'organizer@younity.test'")"
issued="$(docker compose exec -T api npm run --silent draft-key -- issue "$organizer_id")"
key_id="$(jq -er .id <<<"$issued")"
api_key="$(jq -er .secret <<<"$issued")"
unset issued
```

The CLI returns the secret once. The commands above capture it in shell memory. The following helper passes the header to curl through standard input. The copied file contains only the local Caddy CA’s public certificate.

```bash
ca_file="$(mktemp)"
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$ca_file"
base=https://localhost:8443/api/v1/event-drafts
draft_api() {
  printf 'X-API-Key: %s\n' "$api_key" | curl --silent --show-error --fail-with-body \
    --cacert "$ca_file" --header @- "$@"
}

body='{"title":"Campus open day","description":"Meet the organizers","format":"IN_PERSON","startDate":"2030-03-09T10:00:00Z","endDate":"2030-03-09T11:00:00Z","registrationMode":"EXTERNAL","location":"Main hall"}'
draft_id="$(draft_api --json "$body" "$base" | jq -er .id)"
draft_api "$base"
draft_api "$base/$draft_id"
replacement="$(jq -c '.title = "Reviewed open day" | del(.location)' <<<"$body")"
draft_api --request PUT --json "$replacement" "$base/$draft_id"
```

Sign in as `organizer@younity.test` with the demo password from this shell. Open the organizer’s draft list to review the updated title and cleared location. To try publication, complete the required fields in the editor and publish. To try deletion, keep this example as a draft and run the following commands. DELETE returns 204 with an empty body. Revocation takes the non-secret key ID and the next GET returns 401.

```bash
draft_api --request DELETE --write-out 'HTTP %{http_code}\n' "$base/$draft_id"
docker compose exec -T api npm run --silent draft-key -- revoke "$key_id"
draft_api --write-out '\nHTTP %{http_code}\n' "$base"
unset api_key key_id
```

Swagger is served at `https://localhost:8443/api/docs`. For a standalone request, substitute an active key for the placeholder.

```bash
curl --cacert "$ca_file" 'https://localhost:8443/api/v1/event-drafts' \
  -H 'X-API-Key: <YOUR_API_KEY>'
```

## Verification

Tests ran on a disposable PostgreSQL 17 container with temporary storage and a loopback port. Both database URL variables pointed to `younity_i41_test`. The HTTPS suite generated its own temporary certificate, trusted it in the client and exercised the real Nest guard, Prisma writes and website JWT routes.

| Working directory | Command or check | Result |
| --- | --- | --- |
| `apps/api` | `npm run prisma:validate`, `npm run prisma:generate` | Schema valid and client generated. |
| `apps/api` | `npm run db:migrate:deploy`, `npm run db:seed` | Applied all 12 migrations to the fresh local database and seeded 10 categories. |
| `apps/api` | `npm test` | 316 unit tests passed across 24 files, including website role and delete guard regressions. |
| `apps/api` | `npm run test:e2e` | 251 integration tests passed. Two existing SMTP delivery cases were skipped because their opt-in Mailpit modes were disabled. |
| `apps/api` | `npm run test:e2e -- public-event-drafts organizer-events` | 48 passed, including all six new HTTPS cases. |
| `apps/api` | `./node_modules/.bin/tsc --noEmit --incremental false`, `npm run lint`, `npm run build` | API type check, lint and Nest build passed. |
| `apps/web` | `npm test -- src/events/events.test.tsx src/events/service.test.ts` | All 88 dashboard, editor and service regression tests passed. |
| `apps/web` | `npm run build` | Web type check and build passed. Vite reported a bundle-size warning. |
| Checkout root | `git diff --check`, `git diff`, `git status --short --branch --untracked-files=all` | Reviewed tracked changes, inventoried new files separately and checked the report’s file and line links. |

The first local integration run exposed a missing seed category in an existing test. The first web run exposed two missing installed packages. Loading the standard category seed and restoring the lockfile versions of `jsqr` and `qrcode.react` from the local npm cache allowed the checks to pass. The full database-backed dashboard handoff was exercised over HTTPS. Frontend interaction was covered by the existing component tests. [Handoff and publish race](../apps/api/test/public-event-drafts.e2e-spec.ts#L248) · [Frontend regression suite](../apps/web/src/events/events.test.tsx#L942)

## Git status

At the end of the original implementation, the checkout was on `feat/41-public-event-drafts-api`. The original file inventory accounts for ten modified tracked files and nine new untracked files, including this report. All changes are local, unstaged and uncommitted.

## Organizer self-service follow-up

Approved organizers can now open **API access** beside **Create event** to issue, copy, list and revoke draft keys. The organizer’s session authorizes key management. The issued secret authorizes draft requests through the existing `X-API-Key` guard. The original migration and CLI also support the keys created in the dashboard.

| File | Changes and purpose |
| --- | --- |
| [Dashboard page](../apps/web/src/pages/OrganizerDashboardPage.tsx#L59) | Pairs the API access button with Create event, then [mounts the dialog and restores trigger focus](../apps/web/src/pages/OrganizerDashboardPage.tsx#L67). |
| [Dashboard styles](../apps/web/src/pages/OrganizerDashboardPage.module.css#L352) | Allows the action pair to wrap on narrow screens, gives both actions equal dimensions and color with hover and press feedback and [contains long URLs and key text](../apps/web/src/pages/OrganizerDashboardPage.module.css#L416). |
| [API access dialog](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L9) | Uses the native modal pattern for keyboard navigation. [Loads metadata and runs mutations](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L36), [clears the secret on close and handles focus and clipboard feedback](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L100), and [shows dates, statuses and inline revocation confirmation](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L183). |
| [Session key controller](../apps/api/src/public-api/organizer-draft-keys.controller.ts#L24) | Applies JWT and organizer role guards. Implements [owner-scoped metadata listing](../apps/api/src/public-api/organizer-draft-keys.controller.ts#L34), [one-time issuance with no-store](../apps/api/src/public-api/organizer-draft-keys.controller.ts#L46) and [owner-scoped revocation](../apps/api/src/public-api/organizer-draft-keys.controller.ts#L54). |
| [Draft key helpers](../apps/api/src/public-api/draft-key.ts#L39) | Adds an organizer filter to the revocation write when called by the session controller. The existing CLI revokes by key UUID. |
| [API module](../apps/api/src/public-api/public-api.module.ts#L9) | Imports session authentication and registers the management controller alongside the draft controller. |
| [HTTPS integration test](../apps/api/test/public-event-drafts.e2e-spec.ts#L218) | Verifies authentication, metadata-only listing, cross-organizer isolation, session issuance, draft creation and dashboard visibility, and 401 after revocation. |
| [Review report](public-api-review.md#L123) | Records the self-service changes and their verification. |

### Follow-up verification

- `npm run db:setup` migrated and seeded the disposable PostgreSQL 17 database `younity_i41_self_test` on loopback.
- `npm run test:e2e -- public-event-drafts organizer-events` passed all 49 API integration tests, including the existing CLI and public endpoints.
- The API type check (`./node_modules/.bin/tsc --noEmit --incremental false`), lint and build passed.
- The web build and type check passed with a Vite bundle-size warning. `npm test -- src/events/events.test.tsx src/events/service.test.ts` passed all 88 tests.
- Chromium at 320 px against local Vite, Nest and PostgreSQL confirmed both header actions fit, Tab stays in the modal, Enter activates controls, Escape cancels revocation or closes the dialog and restores focus, and the issued key creates a draft visible on the dashboard. Reload showed key metadata only. Confirmed revocation changed the status to Revoked.
- `git diff --check` passed. The follow-up started from a clean working tree on `feat/41-public-event-drafts-api`. The eight files in the follow-up inventory are local, unstaged and uncommitted.

## API access dialog redesign

- The dialog now introduces the draft workflow, links to Swagger, and provides separate copy controls for the URL, placeholder curl example, and one-time secret. Key management has the only primary button, date and status rows, and inline revocation confirmation. [Dialog header](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L133) · [Connection instructions](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L141) · [Key management](../apps/web/src/pages/OrganizerApiAccessDialog.tsx#L159)
- Dashboard styles keep Create event visually primary beside API access. The dialog uses ice-blue fields, wrapping code, subtle revocation controls, and hover, focus, pressed and disabled styles. [Dashboard actions](../apps/web/src/pages/OrganizerDashboardPage.module.css#L408) · [Code fields](../apps/web/src/pages/OrganizerDashboardPage.module.css#L448) · [Button states](../apps/web/src/pages/OrganizerDashboardPage.module.css#L474)
- This report records the UI changes and verification.

The web type check and build passed via `npm run build`, with Vite’s bundle-size warning. Headless Chromium at 320 px verified that the dialog fits, keyboard navigation and focus return work, the URL, curl example, and placeholder key copy correctly, and the generate → copy → revoke flow works with mocked session and key responses. The browser check used a placeholder secret. Git’s whitespace check passed.
