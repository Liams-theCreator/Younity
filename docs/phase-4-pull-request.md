# fix: improve accessibility, session security and organizer draft recovery

Related issues [#45](https://github.com/Liams-theCreator/Younity/issues/45) and [#46](https://github.com/Liams-theCreator/Younity/issues/46) remain open. Publication for team review was authorized. Manual acceptance, merge and deployment remain outstanding. **This change is not production-ready.**

Incorrect page titles and low contrast hindered navigation. Reset forms retained stale state, session expiry interrupted editing, and socket authorization could outlive the original login. See the [operational report](evidence/qa-01ab944/README.md) and [Phase 4 security review](evidence/qa-a5bfd75/README.md).

## Implementation

- **Frontend** — Correct recovery and admin titles, admin brand naming, inline link differentiation and password guidance contrast. Share the symbol font face.
- Remount the recovery form when its fragment changes. Clear stale fields and errors, isolate old responses and keep token consumption on the server.
- **Authentication** — Warn 30 seconds before session expiry. Provide a keyboard action, dismissal and reminder. Coordinate login, extension and logout across tabs. Recheck the session on back-forward cache restoration.
- **Organizer** — Recover unsaved edits after same-owner reauthentication. Check event ownership and version for edits and publication. Reject stale versions with 409. Never replay an uncertain save automatically.
- Add regression probes, live socket coverage and historical evidence. No new production dependency or external integration.

## Backend and realtime authorization

An authenticated probe returns remaining time and renewal count. POST renewal checks the frontend Origin, expected user, account eligibility, session version and unexpired generation. A shared user-row lock and atomic generation update protect against stale authorization and competing renewals. The browser uses Web Locks where supported, broadcasts change events and re-reads the session. The API remains authoritative. Cookies stay HttpOnly, Secure and SameSite=Lax. No refresh token or draft is written to browser storage.

Logout revokes the session chain and closes local sockets. Pre-upgrade cookies cannot renew and can be revoked via a derived key. Socket delivery revalidates the original credential, addressing the prior handshake-only authorization gap. Extra database reads per recipient and login cleanup need load monitoring. Suspension blocks use while suspended. Reactivation can restore use of an otherwise live cookie.

**Two-instance result.** Login and rotation worked across A and B. Five competing renewal trials and three browser tab pairs had exactly one winner each. Logout defeated concurrent renewal in all five trials. A socket on B stayed open after logout on A, then disconnected without receiving the next notification. A's in-process publisher did not fan out to B. Use a single instance initially. No guarantee of immediate distributed disconnect or cluster-wide realtime delivery.

Pending edits live in one tab for up to 15 minutes after expiry. Logout and account changes clear them. Reload, closure, ordinary navigation, deletion, unfinished uploads and unapplied picker changes can lose work. Older clients omitting If-Match lack the browser's stale-version check.

## Regression results

- Production builds, type compilation, lint, Prisma validation and schema diff passed. API passed 339 unit and 278 integration tests. Web passed 611 default cases and all nine separately gated live cases. The isolated admin dependency passed 32 tests. Eleven startup unit tests passed.
- PostgreSQL 17.12 passed clean installation, populated upgrade, failed migration repair, persistence across restart and credential-invalidating rollback. Both Compose configurations validated. [GitHub startup smoke test](https://github.com/Liams-theCreator/Younity/actions/runs/49137297962/job/151153925770) passed on 180f182 with Docker, HTTPS, auth journeys and migration status. Full runtime verification remains outstanding, including volume recreation, proxy recovery and graceful shutdown.
- Chrome 159, Firefox 162 and Edge 159 each passed 18 business journeys, 18 focused route and width scans and timed recovery. CI's Playwright 1.62.0 diagnostic audits passed. An additional Chrome audit with 1.66.0 failed on a cancelled favicon GET. All 15 destination icons decoded in navigation controls. No diagnostic filter changed.
- The 40-second tests used isolated settings. Earlier [ten-extension runs](evidence/qa-a5bfd75/extensions.txt) passed on all products. No human accessibility or external integration sign-off. Caddy logged cancelled reads. The pg deprecation and Vite chunk advisory remain.

## Deployment checklist

- [ ] Obtain security and product decisions below. Run the [Docker and staging procedure](evidence/qa-01ab944/operations.md) on an authorized host. Validate backups and restore, persistent volumes, private metrics, TLS, websocket upgrades, exact FRONTEND_ORIGIN, CORS and approved secrets.
- [ ] Install locked dependencies and build both apps. Generate Prisma client. Check the target with `npm run db:status` in apps/api. The only new migration is 20261212000000_session_rotation. It adds session_rotations with a UUID primary key, required generation and expiration, plus an expiry index. No user backfill.
- [ ] Drain old API and socket processes. Apply `npm run db:migrate:deploy` once and check status and indexes. Start only compatible API instances, then serve the matching web assets. Never mix validators that ignore rotation with the new ones.
- [ ] Smoke-test health, fresh and legacy login, protected roles, renewal, logout, revocation, draft conflicts and reconnect. Check notification isolation, 401/403/409 rates, database load and shutdown time before admitting traffic.

## Rollback checklist

- [ ] Halt traffic and disconnect sockets. Prefer forward repair. Inspect failed migration history and actual DDL before resolving. Preserve data and revocation records.
- [ ] **Before any downgrade, replace the signing key across all validators and force fresh authentication.** The isolated baseline accepted a previously revoked cookie when given the unchanged key. After key replacement it rejected that cookie and accepted fresh login. Treat restoration of older database state as another invalidation event.
- [ ] Leave the additive table intact. Verify old credentials fail, new sessions work and event data is preserved before reopening. Do not reset the database or return an old signing key to service.

## Reviewer checklist and approvals

- [ ] Navigate recovery links with Back and Forward, inspect titles and focus, then race renewal in two tabs. Log out and check that no protected notifications arrive.
- [ ] Expire a session mid-edit. Restore as the same owner, repeat with another account and verify isolation. Change the event elsewhere and confirm stale save and publication fail.
- [ ] Security reviews cumulative lifetime, reactivation and distributed guarantees. The unchanged 1,800-second interval and ten explicit renewals allow up to 5.5 hours per chain.
- [ ] Product and privacy approve pending-edit retention, shared-device behavior and communication of loss scenarios.
- [ ] Product approves removal or supplies newsletter ownership, consent, unsubscribe, failure handling and official Instagram, X and LinkedIn URLs. Current actions remain inert. See [decision options](phase-5-decisions.md).
- [ ] Perform the [human checklist](evidence/qa-01ab944/human-checklist.md), including keyboard focus, NVDA, VoiceOver, timing, validation, reflow and contrast. Verify sleep and resume, interrupted saves, physical camera, audio and approved mail delivery separately.
- [ ] Review browser cancellations and check proxy failure, reconnection and graceful shutdown under representative load. Local Caddy shutdown succeeded. Prior Vite shutdown delays remain a staging check.
