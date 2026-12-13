# Phase 4 review · 13 December 2026 UTC

Candidate `a5bfd759a9783b5fc21eab7de5bde84a91a793a0`. Baseline `d1df8b18b9d4078ab579ff132cf4bab11dd05b02` remained the tip of origin/main on fetch. The worktree was clean at 1b719fb before review. The implementation branch contains the main baseline. There were no intervening main commits. Phase 1 and 2 evidence matched ab403bb. Phase 3 evidence stayed unchanged. See [candidate commits](commits.txt) and [changed files](files.txt).

## Independent findings

| Finding | Resolution and verification |
|---|---|
| High · A previously authorized socket could receive notification IDs even after logout, account suspension, password reset or rotation. | Each notification now revalidates the original cookie and current account for each connected recipient. Validation failures disconnect without sending. Logout closes the local session room after database revocation, even when idle. The expiry timer remains. A real WebSocket test confirms an initial delivery, then observes disconnection and no second delivery in six cases including legacy logout. |
| High · Logout only cleared pre-migration cookies in the browser. | Derive a revocation key from signed legacy subject and expiry. Legacy tokens cannot renew. Tokens with the same subject and expiry share revocation. No bearer token is stored. Existing and legacy cookies were checked after logout. |
| High · Session state could change between guard validation and renewal. | Recheck role, verified email, non-suspended status and session version under a shared user-row lock, then atomically advance the expected unexpired generation. The response sets the cookie only after commit. Two simultaneous requests yielded one success. A stale count from a queued tab returns 409. |
| Medium · Cookie mutations could arrive out of order, including a second extension from another tab. | Serialize supported browsers' login, logout and extend calls with Web Locks. Broadcast only change events. Re-read the authoritative session on restore from the back-forward cache. Compare the remaining count when supplied. The backend enforces the ceiling independently. |
| Medium · An older editor could publish the latest saved content without seeing it. | Pass the saved version to publication and edit. Compare again under the published event lock where applicable. Every edit advances the timestamp by at least one millisecond. The database test advances a competing revision, rejects both stale operations and verifies the newer draft survives. |
| Medium · Repeated expiry could refresh retention and a mounted editor held an extra reference to its restored snapshot. | Move the active snapshot once, zero the deadline on clear and stop keeping a second snapshot in editor state. Tests cover repeated expiry, owner changes, cleanup, navigation and explicit logout. |

### Security and design limits

The HTTP cookie remains Secure, HttpOnly and SameSite=Lax with path /. The browser cannot read the JWT. Renewal is POST-only with exact frontend Origin and expected user ID. Logout rejects a foreign supplied Origin and still accepts non-browser requests without one. SameSite is additional protection. The account ID and remaining count are consistency checks, never authentication. The auth guard requires a valid HS256 signature and current account and session state. Logout alone can verify an expired signature to revoke the chain. Role guards still load effective permissions from the database. Suspension blocks use while suspended. The existing account-management contract permits an otherwise live session again on reactivation. Product and security should confirm whether suspension should permanently revoke all sessions instead.

One extension restores one configured interval. Ten rotations cap the lifetime of a chain at roughly eleven intervals, or 5.5 hours at the unchanged 1,800-second default. The server cannot establish human intent from a request. A stolen active cookie remains a bearer credential. Confirm this cumulative duration against any deployment-specific absolute timeout before release. Concurrent responses outside Web Locks may still cause a sign-in prompt. No client may override revocation.

The gateway uses the existing in-process notification publisher. Immediate idle disconnect on logout is local to that API process. Other processes and suspension or password reset rely on delivery-time checks and expiry. There is a small in-flight window for a send already authorized before a change commits. Cross-instance push invalidation and load under large fan-out were not exercised. Each active recipient now incurs JWT verification and user and session reads. Monitor database pool saturation. See [OWASP WebSocket security guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).

The alert dialog offers a focused keyboard action, Escape, a reminder and a visible countdown. The [W3C timing criterion](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) requires at least 20 seconds to act and at least ten extensions for this option. The expiry and recovery tests exercised one renewal per product. The API exercised ten plus denial of an eleventh. This supports the active-page timing path. Short custom lifetimes, severely delayed responses, frozen pages, legacy sessions and human announcements require separate assessment. Require ordinary production sessions to receive timing metadata and keep the configured duration above the warning window.

### Draft lifecycle

The return path is constructed from an organizer route and encoded event ID. A saved event requires an authorized read. Only the matching owner and event receive pending values. A new event has no ID and uses the single new-event slot for that tab. A changed revision or interrupted write locks the restored form for copying. The synchronous request guard blocks repeated submits. No blind retry, background save or automatic publication occurs. Optional If-Match preserves compatibility for older clients, which cannot detect a stale tab before the server read. This is optimistic concurrency, not a general idempotency guarantee across arbitrary clients.

No approved 15-minute requirement was found. This is an implementation choice limiting the pending snapshot after expiry, independent of the cookie lifetime. A deadline check guards late timer callbacks. Timer cleanup releases the reference, without guaranteeing physical memory erasure. Explicit logout, account changes and normal editor unmount clear or detach state. There is no draft or token in local storage, URL history or tab messages. Closing or reloading can lose work. In-flight uploads and unapplied schedule picker changes are outside the snapshot. Verify uploaded media lifetime, deletion, interrupted writes, frozen-tab restores and shared-device expectations manually. A restored edit is active again, outside the pending retention window.

### Scope and complexity

Reviewed API and web changes including the reset remount, route labels, CSS, notification connection lifecycle, organizer service adapters, database constraints, tests and compatibility scripts. The duplicate font face was removed and the extension limit and version comparisons are now centralized. Existing transports, RxJS, socket rooms, React and Prisma were reused. The API manifest declares the already locked ws packages as direct development dependencies for the live socket test. No new production package, footer integration or infrastructure was added. Historical evidence makes the branch larger. Keep it separate from the runtime review using the commit list. A remaining maintenance risk is coupling socket reconnection to the extension count. A second same-user login with the same count can keep the old socket until expiry. Treat that as a reconnect scenario to check before deployment.

## Migration rehearsal and recovery

Migration `20261212000000_session_rotation` creates only `session_rotations` with a UUID primary key `id`, a required integer `generation` and required `expiresAt` of type timestamptz(3). The UUID identifies a session chain. Generation zero initially needs no row, 1–10 represent renewal and −1 marks revocation. The expiry timestamp bounds cleanup. The primary key enforces uniqueness and supports point reads and compare-and-set updates. A separate B-tree on expiry supports deletion of expired rows at login. No additional check constraint, user foreign key, data backfill or change to a user row. Invalid or deleted users still fail the account lookup. Cleanup is demand-driven, so a long idle period can increase the next login's work.

On temporary PostgreSQL 19, Prisma deployed all 19 migrations to an empty database. Separately, an archive of the main baseline deployed 18 migrations. Category seed and three synthetic verified accounts populated the prior schema. The upgrade applied only the session migration. Ordered row digests and counts matched across all 21 pre-existing application tables, excluding Prisma metadata. The new table was empty and both indexes existed on both paths. No production data or service was used.

1. Back up and rehearse restore on the actual target PostgreSQL version. Run `npm run db:status` in apps/api with a verified target and review pending migrations.
2. Drain old API and websocket instances before enabling rotation. Apply `npm run db:migrate:deploy` once and verify status and indexes. Build with regenerated Prisma client. Deploy compatible API instances together, then the web assets. Validate origin, HTTPS cookies, logout, renewal and draft preconditions before reopening traffic.
3. Avoid mixed API versions. Older validators ignore rotation and can accept revoked tokens. Prefer a forward fix. On failure keep traffic drained, inspect Prisma migration history and actual schema, and reconcile partial DDL before retrying. Do not reset the database or mark unapplied work complete.
4. If reverting the auth implementation is unavoidable, invalidate outstanding cookies across all instances by coordinated signing-key rotation, disconnect sockets and require fresh sign-in. Leave the additive table intact. Never drop revocation rows while credentials they protect could still be accepted. A restored older database also requires invalidation. Rehearse operational rollback separately.

## Automated verification

Both production builds and both lint commands completed. The API lockfile dry run resolved the existing package graph. Vitest ran 339 API unit tests and 278 integration tests across 17 suites. Web Vitest ran 611 tests by default. See [summaries](tests.txt). The first full API run used the browser preview origin instead of the suite's configured localhost origin and failed the CORS assertion. Repeating with the repository test origins passed without changing the assertion. Transaction rollback fixtures deliberately log exceptions. The pg concurrent-query deprecation and Vite chunk advisory remain.

### The nine conditional web tests

All nine cases in apps/web/src/admin/live.test.tsx share one skip condition. A normal run lacks ADMIN_REVIEW_TEST_BASE_URL and ADMIN_REVIEW_TEST_FIXTURE. The suite exercises live writes and requires the isolated runner, which injects both values and validates database results. Ran npm run test:admin-integration from apps/api against a separate copy of the compiled candidate, real Nest HTTP and a disposable database ending in _test. The gated cases covered the following.

1. Real login and eligible submission filtering.
2. Approval with validation and refreshed list and detail.
3. Rejection with reason validation.
4. Requesting changes with reason validation.
5. Concurrent administrator decision and stale review refresh.
6. Private corrections, resubmission and stale revision rejection.
7. Double-submit protection while the first request is pending.
8. Backend permission denial after a browser session change.
9. Student navigation restrictions and ineligible detail URLs.

### Browser methodology

Debian 13.8, Node 26.14.0, Python Playwright, real headless browser binaries, TLS Vite preview and compiled API. Each timing test used a separate API configuration with a 40-second interval. Other journeys used 1,800 seconds. Replaced only the Docker psql fixture invocation in a temporary runner copy with the same parameterized event-date update using node-postgres. Reseeded accounts between products. Kept the deliberate discovery 503, network records and diagnostic assertions. The timing probe reports aborted fetches without identifying the endpoint. No production configuration was edited. Docker Compose configuration validated with temporary settings. Daemon access was denied even outside the sandbox. Compose targets PostgreSQL 17 and development images, so local PostgreSQL 19 results do not establish deployment parity.

| Product | Functional journeys | Diagnostic audit | Focused axe route and width checks | Initial time left on the 40 s clock |
|---|---|---|---|---|
| Chrome 159.0.8154.58 | 18/18 | Failed, aborted favicon GET | 18/18 | 29.087 s |
| Firefox 162.0 | 18/18 | Passed | 18/18 | 29.375 s |
| Edge 159.0.4402.55 | 18/18 | Passed | 18/18 | 29.510 s |

See [journeys](journeys.txt), [route checks](axe.txt), [expiry checks](time.txt) and [migration results](migration.txt). Chrome reported a cancelled favicon read during the event editor journey. Earlier f49f242 checks recorded the same cancellation on Chrome and Edge during registration. All three diagnostic audits passed on 0c1ef0a. On the final candidate an independent settled image decode returned a width of 64 pixels in each product. The intermittent cancellation remains recorded. No evidence established a persistent missing icon or a cause for every cancelled fetch. No exceptions were added to the compatibility runner.

The 40-second probes confirmed one extension consumed across two tabs, natural expiry, a denied write, same-owner reauthentication, restoration, manual persistence, stale write rejection, cross-tab logout and student denial on the organizer event. A separate 35-second process checked repeated extensions using the admin fixture. For reproduction, open the admin screen, wait for the dialog, read remaining time and count via the authenticated session probe, verify focus, press Enter and require 204 from extension. Repeat until zero, when only Return to work should remain. No production TTL or environment files were changed.

[Ten-extension observations](extensions.txt) passed on all three browsers. Every observed warning had at least 28.503 seconds left. Each extension consumed one allowance. At zero, focus moved to Return to work and no extension action was exposed. All nine gated admin cases passed separately, bringing the web total to 620.

Vite logged websocket proxy writes after the peer closed. The realtime journey and revocation assertions passed. Some temporary Nest processes remained after SIGTERM and required forced termination. The cause was not isolated. Verify proxy draining and bounded shutdown under the target supervisor before release.

## Decision

**Ready for pull request review.** The [proposed pull request](../../phase-4-pull-request.md) identifies open diagnostics and review boundaries. **Not ready for production.** Require staging parity and recovery rehearsal, security review of cumulative lifetime and multi-instance behavior, human accessibility checks and a decision on remaining compatibility and product gaps. Physical device and external checks remain open. No issue closure is recommended.
