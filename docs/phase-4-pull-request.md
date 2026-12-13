# Improve accessibility, secure session renewal and recover organizer drafts

Related issues [#45](https://github.com/Liams-theCreator/Younity/issues/45) and [#46](https://github.com/Liams-theCreator/Younity/issues/46) remain open.

## Summary

- Correct recovery and admin titles, admin branding, inline link cues and password guidance contrast. Share one symbol font face.
- Reset password form state on fragment changes and isolate late responses during history navigation.
- Warn before session expiry, offer keyboard extension, synchronize tabs and restore unsaved organizer values after reauthentication.
- Check the version of an edited or published event and stop stale writes. Never automatically replay interrupted saves.

## Architecture and security

The browser receives remaining time and extension count from the session probe. Session cookies remain HttpOnly, Secure and SameSite=Lax. A same-origin renewal request checks the user, locks current account state and rotates the signed cookie by advancing its database generation. No refresh token is stored in the browser. Ten extensions allow up to eleven configured intervals per chain. Explicit logout revokes the chain and disconnects local sockets. Real-time notification delivery checks authorization again. An idle connection on another process may remain open until the next delivery or expiry.

Pending edits are retained in tab memory for 15 minutes and scoped to the organizer and event. Explicit logout and account changes clear them. A changed version or uncertain save requires review. Refresh, tab closure, incomplete uploads and unapplied picker state can lose work. Older API clients that omit If-Match lack the browser's stale-version protection.

## Deployment and rollback

1. Review the [migration rehearsal and security assessment](evidence/qa-a5bfd75/README.md). Back up the target database and verify restore. Check HTTPS proxy and websocket routing, exact FRONTEND_ORIGIN, permitted CORS origins, secrets and the existing 1,800-second default.
2. Install locked dependencies and run the build in each app. Verify Prisma client generation. Drain incompatible API and socket instances. From apps/api check `npm run db:status`, apply `npm run db:migrate:deploy` once and check status again. The only new object group is session_rotations with a UUID primary key, generation, expiration and expiry index.
3. Start the compatible API fleet, then publish the web build. Verify session probes, cookies, admin and organizer permissions, renewal, logout and notification isolation. Watch database load, login cleanup, 401/403/409 responses and reconnect rates.
4. Prefer a forward repair. Old validators ignore revocations. Before any downgrade, drain traffic, invalidate all outstanding credentials with coordinated signing-key rotation, disconnect sockets and require fresh login. Retain the additive table.

## Tests and review

Both builds and linters completed. API passed 339 unit and 278 integration tests. Web passed 611 default cases and all nine conditional cases via the separate real HTTP/PostgreSQL runner. Both clean and populated migration paths passed. See [automated results](evidence/qa-a5bfd75/tests.txt), [timing](evidence/qa-a5bfd75/time.txt) and [browser diagnostics](evidence/qa-a5bfd75/journeys.txt). Compose configuration validated. Docker runtime parity is unverified because daemon access was denied.

## Manual verification before deployment

- [ ] With keyboard and screen readers, check titles, link cues, reset history, dialog announcement, extension, dismissal, final warning and focus return.
- [ ] Time default-length sessions, sleep and resume, simultaneous tab changes, interrupted saves and uploads, draft deletion and different-account sign-in on shared devices.
- [ ] Validate target PostgreSQL 17, HTTPS proxy and migration recovery in staging. Exercise logout, revoked cookies, suspension and realtime delivery across instances and under load.
- [ ] Review browser request cancellations, pg deprecation and bundle advisory. Verify physical camera, audio, mobile devices and external mail with approved fixtures.
- [ ] Confirm the 15-minute pending-edit window, cumulative session ceiling and reactivation policy. Decide whether to remove inactive footer controls or supply approved subscription consent, provider and failure handling plus official Instagram, X and LinkedIn URLs.

This draft does not authorize a merge, deployment or issue closure.

**Reviewer note.** On a5bfd75 all 18 functional journeys passed on each of Chrome 159, Firefox 162 and Edge 159. Firefox and Edge passed the diagnostic audit. Chrome failed that audit on a cancelled favicon read during navigation. A settled decode succeeded in all three. Keep this observation open.

All three products completed ten successive keyboard renewals and the final warning. Vite also logged writes to closed websocket peers. Verify proxy draining and graceful process shutdown in staging. Several temporary API processes required forced shutdown after SIGTERM.
