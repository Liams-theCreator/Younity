# Phase 3 regression report · 13 December 2026 UTC

**Keep #45 and #46 open.** Candidate `8167ce4b9f64903ec379b0c2dfc9504d31a0558f` includes the [implementation files](files.txt) and [local commits](commits.txt). This report is a subsequent documentation commit. No push, merge or issue changes.

The clean implementation branch already contained work through 8d89abb. The local backup branch backup/phase3-8d89abb preserves it. QA remains at ab403bb. Its documentation matched the rebased candidate byte for byte before these additions. See [Phase 1](../qa-537d0d9/README.md) and [Phase 2](../qa-c6188e8/README.md). Fetched main advanced from c6188e8 to d1df8b1 through #98. Reviewed ended-event queries, organization history routes and navigation, title mapping and runner changes. Rebased the implementation branch and exercised the new history journey. Local main was untouched.

## Findings and decisions

| Case | Baseline and change | Candidate evidence |
|---|---|---|
| A4–A5 | Inline policy and invalid-link actions lacked visible cues. Reset guidance measured 4.31 to 1. Persistent underlines and darker guidance preserve the existing palette. | Registration and both reset states cleared selected axe checks at 320 and 1280 CSS pixels. |
| A6–A7 | Missing routes fell through to the unknown title. An explicit brand label omitted “workspace”. Added route names and aligned the link with “Younity Admin workspace”. | Browser title and accessible-name assertions including user detail. |
| N1 | A mount-only flag survived hash changes. The reset form now remounts per fragment so fields, errors and late completions stay with their original context. | Both directions and history traversal in all three products. Component tests cover pending responses. A well-shaped fragment only selects a form. The API still validates and consumes the token. |
| T2 | The first indication of expiry used to follow a failed write. The authenticated probe now supplies remaining time and renewal count. A native modal alert dialog offers keyboard renewal at 30 seconds, dismissal and a reminder. | Enter extended both tabs. Escape returned to work. Natural expiry led to login and an expired write returned 401. API tests exercised ten successful rotations, the limit, concurrent attempts, origin, expiry and logout. |
| T3 | The editor unmounted on expiry and login returned to the dashboard. Same-account login now resumes the event with unsaved values. | The stored title stayed unchanged until explicit save. A stale If-Match returned 409. |
| B9 | Two aliases referenced the same TTF. Firefox cancelled the second load on immediate replacement and reported a download error. The destination loaded correctly. | One shared face removed the redundant load. Before and after probes counted 5/4/4 then 3/3/3 total font requests for replacement, in-app link and settled replacement. No evidence of persistent glyph loss. No diagnostic filter changed. |

### Session and deployment boundaries

Apply the session_rotations Prisma migration before rollout. The 1,800-second default and Secure, HttpOnly, SameSite=Lax cookie settings remain. Renewal requires the configured frontend origin, matching user, a valid signed cookie and current generation. JWT authentication checks user status, verification and session version. Atomic generation changes reject stale replays. Logout invalidates the session chain. Pre-deployment credentials without a session ID cannot extend and must sign in again for renewal. The notification connection now reauthenticates on rotation. An existing socket can still reach its original expiry before server disconnect. Test immediate forced revocation of live connections separately.

Tab messages trigger backend checks without sharing credentials. A pending edit lives only in its tab's memory for up to 15 minutes after expiry. Logout or an account change clears recovery. Returning to a saved event requires an authorized read and matching ID. Changed versions and interrupted saves lock automatic reuse and allow copying edits. No automatic save or replay. Reloading or closing the tab loses recovery. In-flight file bytes are outside the snapshot. Staged media, deleted events, suspended tabs and simultaneous login/logout across tabs need further end-to-end coverage. Browser checks used one extension per run. Ten renewals were tested at the API. The full default interval was not timed.

### Open product decisions

F3 and F4 remain open. PortalFooter prevents submission and the social buttons have no destinations. The archived acquisition-channel proposal provides no official URLs. Product must either authorize removal or provide each official Instagram, X and LinkedIn destination. For Subscribe, decide whether to remove the form or approve a list owner, subscription endpoint, consent and unsubscribe policy, retention, and duplicate, success and failure behavior. No integration was invented.

## Reproduction and evidence limits

Debian Linux, Node 26.14.0, compiled Nest, production Vite bundle over a loopback TLS preview, disposable PostgreSQL 19, synthetic accounts and local mail fixture. Docker was inaccessible. The temporary copy of journeys.py replaced only the Docker psql fixture update with the same parameterized UPDATE via node-postgres. Demo accounts were reseeded between products because the user management test deletes one. No runner expectations were relaxed. Python Playwright 1.66 drove actual headless installations. Firefox ESR 153 lacked a BiDi command, so Firefox 162 ran the checks.

Both npm production builds passed. API Vitest passed 339 tests, web passed 608 with nine skipped. The email-verification and organizer-events integration suites passed 62 on a migrated test database. Initial sandbox socket failures and an unmigrated test database were corrected before rerunning. Vite still warns about chunk size and pg emitted a concurrent-query deprecation. See [test summaries](tests.txt).

The focused probes in tests/compatibility use axe-core 4.14.1 and a separate process with JWT_TTL_SECONDS=40. The normal preview used 1800. The timed probes record aborted fetches without endpoint attribution. The full journeys deliberately inject a 503 and retain navigation cancellations. No physical camera, audio, human screen reader, human keyboard review, production mail, external integration, full WCAG conformance or Compose parity is certified.

## Release matrix

| Product | Functional journeys | Diagnostic audit | Focused route and width scans | Warning time left | Recovery |
|---|---|---|---|---|---|
| Chrome 159.0.8154.58 | 18/18 | Pass | 18/18 | 29.494 s | Pass |
| Firefox 162.0 | 18/18 | Pass | 18/18 | 29.258 s | Pass |
| Edge 159.0.4402.55 | 18/18 | Pass | 18/18 | 28.596 s | Pass |
| Additional Edge 155.0.4283.62 | 18/18 | Fail, cancelled favicon GET | 18/18 | 28.990 s | Pass |

See [journeys and diagnostics](journeys.txt), [focused checks](browser.txt), [session observations](timing.txt) and [Firefox controls](fonts.txt). The first Chrome run reported aborted login responses. The client now finishes reading the response body before verifying the session. The separate Edge 155 cancellation remains unexplained. No repeat on Edge 159.

[Footer Enter checks](footer.txt) covered two routes on the three Phase 2 versions. No text change, new tab or navigation occurred. Firefox recorded one unattributed request during Subscribe on Events. The source has no submission handler beyond preventDefault.

**#45** needs human keyboard and assistive technology review, including focus return and announcement of the timing option. **#46** needs the footer decisions, follow-up on Edge 155 and remaining hardware and external checks. Automated results apply to the listed cases and versions only.
