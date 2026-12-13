# Phase 5 · Operational validation and readiness

13 December 2026 UTC. Candidate `01ab94496119df74fb9a9701420398b9e2416790` on fix/accessibility-browser-compliance. Fetch returned `d1df8b18b9d4078ab579ff132cf4bab11dd05b02`, the existing main baseline. No intervening changes or overlap. The original worktree was clean. Compared Phase 1 and 2 evidence with ab403bb, Phase 3 with 1b719fb and Phase 4 with 01ab944. All matched. No changes to main, earlier commits, issues or remote branches.

**Recommendation.** Ready to open a PR for review. Hold merge. Ready for an authorized, isolated staging validation with a single API instance, disposable data and the controls below. Hold shared rollout and production. No deployment was performed.

## Results

- [CI and migration evidence](tests.txt) and [reproduction procedure](operations.md). Both app builds, type compilation and lint passed. API passed 339 unit and 278 integration tests. Web passed 611 default tests and all nine fixture-gated cases in the dedicated runner. The pinned admin dependency passed 32 additional tests. All 11 Python startup unit tests and bash syntax checks passed. The dependency checkout used the candidate dependency installation. These are local equivalents, not GitHub Actions results.
- Docker is active. The default Unix socket is owned by root:docker with mode 0660. The account lacks group access even outside sandboxing. Both Compose configurations validated. Container builds, service health checks, volume persistence, network isolation and Compose restart and recovery remain untested. Native Caddy, PostgreSQL and API checks do not certify those behaviors.
- PostgreSQL 17.12 passed clean installation, schema comparison and a populated upgrade. Counts and ordered digests matched across 21 application tables, six populated. The failed migration rehearsal recovered from an intentional relation collision. PostgreSQL restart preserved revocation. A baseline API restored without changing the signing key accepted a revoked cookie. Changing the key rejected it and fresh authentication worked. No production-size performance test or backup restore was run.
- [Two-process evidence](instances.txt). Login on A worked on B. Renewal on B invalidated the original on A. All five renewal races produced one success and one rejection. Five concurrent logout/renewal trials left the chain revoked. All three real two-tab request races consumed one extension. Expired and legacy credentials could not renew. Expired records were removed at login. Suspension denied delivery and renewal. A demoted organizer lost protected access before and after renewal.
- The socket on B remained idle and open two seconds after logout on A. B disconnected it before the next notification, with no unauthorized delivery observed. An authorized control reached B when published on B. Publishing on A alone did not reach B during the observation window. The current shared database checks are sufficient for the tested delivery authorization cases. They do not guarantee immediate remote disconnection, delivery across processes, or cancellation of an already authorized in-flight send. A durable inbox read remains necessary. Do not promise cluster-wide realtime behavior or scale out until requirements and load tests justify it. No broker was introduced.
- A stopped upstream returned 502 through the selected proxy route. A remained healthy. Restarting B preserved the live session. Restarting Caddy closed the connection and explicit reconnection succeeded. The separate business journey exercised inbox reconnection. API and proxy processes stopped on SIGTERM without forced kills in this run. Phase 4's shutdown delay was not reproduced. Automatic failover, high-load drain and supervisor behavior remain open.
- No additional application security defect was demonstrated that required a code change. The unsafe downgrade and process-local notification delivery are verified operational constraints. This phase adds evidence and review materials only.

## Browser and accessibility evidence

| Product | Functional journeys per run | CI Playwright 1.62.0 audit | Playwright 1.66.0 audit | Axe route and width checks | Warning time left |
|---|---|---|---|---|---|
| Chrome 159.0.8154.58 | 18/18 | Pass | Fail, cancelled favicon | 18/18 | 29.197 s |
| Firefox 162.0 | 18/18 | Pass | Pass | 18/18 | 28.661 s |
| Edge 159.0.4402.55 | 18/18 | Pass | Pass | 18/18 | 29.185 s |

[CI-version journeys](browser-ci-version.txt) and [first run](browser.txt) retain diagnostics, including the deliberate retry fixture's 503. Caddy logged 60 incomplete GET responses with cancelled contexts during the first browser stack. No failed writes were inferred from these reads. Vite's chunk advisory and pg's concurrent-query deprecation remain.

[Chrome controls and keyboard probes](keyboard-favicon.txt) found one aborted icon request in five immediate document replacements, none in five settled transitions and none in five SPA transitions. All 15 images decoded at 64×64. This supports navigation cancellation without persistent resource failure. Timing varied across runs, so no causal claim about Playwright versions is warranted. The audit failure was retained.

[Focused scans](accessibility.txt) used axe-core 4.14.1 at 320 and 1280 CSS pixels. [Session probes](timing.txt) used an isolated 40-second interval. The three products passed keyboard renewal, cross-tab update, expiration, reauthentication, restoration, explicit save, conflict rejection and different-account denial. Automated Tab, Shift+Tab and Enter checks reached the invalid-reset link, followed it, detected a malformed email and verified correction. See [prior ten-extension checks](../qa-a5bfd75/extensions.txt) on the same application. No human tester, screen reader, physical hardware or production integration is certified. Use the [human checklist](human-checklist.md).

## Release blockers and next actions

| Severity | Open item | Required action |
|---|---|---|
| Critical for deployment | Old validators ignore revoked generations | Release engineering must enforce draining, single-version cutover and coordinated key replacement before any downgrade. Rehearse backup restore and fresh sign-in on the target. |
| High | Docker and target parity | Run the Compose startup and browser jobs on an authorized Docker host. Check persistent data, reverse proxy, actual health checks and bounded shutdown. |
| High for scale-out | Process-local realtime notifications | Keep staging single-instance initially. Decide required disconnect latency and delivery guarantees. Test the chosen topology and fan-out under load before scaling. |
| High | Security and accessibility approval | Review session lifetime and account reactivation. Complete the human keyboard, NVDA, VoiceOver, zoom, contrast and recovery checks. |
| Medium | Draft retention, footer and external integrations | Obtain the [product decisions](../../phase-5-decisions.md), then verify approved behavior, camera, audio and mail. |
| Medium | Intermittent browser audit and operational warnings | Review cancellation records with CI maintainers, monitor repeatability and investigate pg usage and bundle size. Do not suppress failures. |

Use the [PR draft and checklists](../../phase-4-pull-request.md). Keep #45 and #46 open.
