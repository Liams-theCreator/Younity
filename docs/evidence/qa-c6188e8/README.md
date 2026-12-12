# Phase two · failed-case retest and implementation plan

**Keep [#45](https://github.com/Liams-theCreator/Younity/issues/45) and [#46](https://github.com/Liams-theCreator/Younity/issues/46) open.** No previously failed application case was fixed in the audited range. Firefox still produced an intermittent font diagnostic on document replacement. Its impact on ordinary in-app navigation was not reproduced. The retest also exposed stale reset-page state after a fragment change.

## Revision boundary and evidence

Codex ran this focused retest on 12 December 2026 UTC. The [phase-one report](../qa-537d0d9/README.md) and its artifacts remain separate. The QA branch still starts at **537d0d99f50596b6d4412bdd648d0832a45975d5**. Git fetch, ls-remote and a subsequent GitHub main lookup agreed on **c6188e84a06a10e987a792d43c8dfcd85a40e846**. All results below are fresh on the latter SHA. See the [full comparison](https://github.com/Liams-theCreator/Younity/compare/537d0d99f50596b6d4412bdd648d0832a45975d5...c6188e84a06a10e987a792d43c8dfcd85a40e846).

Each row inherits the same environment. A clean git archive outside the checkout ran on Debian 13.8 x86-64 with Node 22.23.2, npm ci for both lockfiles, compiled Nest, production Vite bundle, local TLS preview proxy and disposable PostgreSQL 19.0 from embedded package 19.0.0-beta.20. Synthetic demo accounts and the local mail fixture were used. No external messages. Playwright 1.62.0 launched actual headless products. Chrome 159.0.8154.58, Edge 159.0.4402.55 and Firefox 162.0 via BiDi are C, E and F. Browser probes used isolated contexts, 1280×900 and 320×900 CSS pixels for layout, 1280×900 for timing and navigation. Selected WCAG 2.0/2.1 A/AA rules used axe-core 4.14.1. No human, reader or physical-device retest is inferred.

- [Browser observations](browser.txt) include 60 route/width scans, six fresh reset-form contrast checks, three user-detail checks, 48 footer activations and reset-fragment controls. The same-document rows show the previous invalid-link view. They cannot stand in for the fresh reset form.
- [Timing](timing.txt) records the natural expiry, actual writes and repeat reads. [Diagnostics](diagnostics.txt) distinguishes immediate loads, settled loads, in-app links and the separate delay experiment. Counts are scoped to their probe. Console messages are shortened and identifiers omitted.
- Both builds passed. The targeted Vitest run passed 70/70 across App, discovery and auth flows. The scanner still found defects. The phase-one full suite counts and earlier exploratory head results are not included in these totals.

### Commit review

There were 13 commits affecting 30 files, with 200 insertions and 59 deletions. No lockfile, Prisma migration, auth policy or Compose edits were present.

| Commits | Effect on these findings |
| --- | --- |
| b6f190a, 0fc81c3, merges 8f01fa5, dec1a2a and 8628a76 (#95) | Database Grafana panels, Prometheus alerts and Alertmanager message formatting. The email change affects monitoring, not recovery UI or session timing. The two intermediate merges incorporated earlier main commits. |
| bd37ba0, 7bdac5d, 3f09394, 0b32434, merge dd51eef (#96) | DiscoveryQueryDto and EventsService.list support start-date ordering. EventFilters and discoveryQuery propagate sorting, with responsive styling and tests. Rechecked /events at both widths. No positive document overflow. |
| 9ca3ce6, 43fff97, merge c6188e8 (#97) | New favicon, shared YounityLogo, artwork and styles across auth, discovery, organizer, footer, admin and verification. The visible admin suffix and explicit link name still differ. The Firefox exception allowance in tests/compatibility/journeys.py covers two aborted WebP GETs only. It does not address the TTF request. |

## Reproduction and verdicts

| Phase-one ID · issue | Steps and expectation | Actual on c6188e8 | C | E | F |
| --- | --- | --- | --- | --- | --- |
| A4 · #45 | Open student and organizer signup and invalid reset. Inline links should remain distinguishable without hue | Terms and Privacy Policy have no underline, 1.04:1 against adjacent text. Request a new link has no underline, 1.90:1 | FAIL | FAIL | FAIL |
| A5 · #45 | Open a new document with a 64-hex synthetic reset fragment. Check normal-size password guidance | Five checklist items flagged at both widths. First measured 4.31:1, 11px #64748b on #f1f4f9 | FAIL | FAIL | FAIL |
| A6 · #45 | Read titles on /forgot-password, /reset-password in both states, /admin/users and a user detail | Each actual page shows “Page not found” with the Younity suffix | FAIL | FAIL | FAIL |
| A7 · #45 | Compare admin brand link name and visible words on applications, events and users | Name “Younity Admin”, rendered wordmark plus “Admin workspace”. Logo loaded. Mismatch flagged at both widths | FAIL | FAIL | FAIL |
| F3/F4 · #46 | On /events and /help focus each button and press Enter, using a valid synthetic subscription address. Expect submission feedback or social navigation | Subscribe, Instagram, X and LinkedIn each produced zero requests, no tab, URL or footer-text change over 370 ms. Source confirms no action | FAIL | FAIL | FAIL |
| T1 · #45/#46 | Save a draft and read the same event after reauthentication | Original title persisted | PASS | PASS | PASS |
| T2 · #45 | Stay in the edited draft until expiry. Expect a timing option or qualifying advance warning | No timing controls or warning. Save returned 401. Expired notice only at login | FAIL | FAIL | FAIL |
| T3 · #45/#46 | Sign in again. Expect edit context to resume | Dashboard opened. Reopening the same editor showed only the original title | FAIL | FAIL | FAIL |
| B9 · #46 | Sign in as admin and immediately replace the queue document with /admin/users. Expect no diagnostic | Intermittent Firefox Admin Symbols download error, destination font loaded | PASS | PASS | FAIL |
| N1 · #46, newly observed | Replace only the fragment while staying on /reset-password. Expect the displayed state to match a fresh load of that URL | A malformed fragment left the form visible. A well-shaped fragment left the previous alert visible. Reload corrected both | FAIL | FAIL | FAIL |

N1 concerns client rendering. Only synthetic fragment shapes were used. No reset was submitted or token validity established. The affected component predates the comparison. This is a new observation, with no evidence of a newly introduced regression.

### Timing control

A test process used JWT_TTL_SECONDS=40. The source default remains 1,800 seconds. Log in as a verified organizer, create an online draft using the authenticated browser request context (201), open its edit URL and verify its saved title. Change the title in the UI. Poll for open dialogs and session/extension/expiry text every 400 ms until two seconds after natural expiry. Press Save draft in the dock. Sign in again and reload the same ID. This isolates the failed save path from the already-tested creation wizard.

There were 102/102/99 observations in C/E/F and zero matches in the controlled run. An initial broad pattern also matched the fixture description containing “expiry”. The recorded rerun used neutral copy. The protected PATCH 401 and associated C/E resource errors are expected. No forced logout, time manipulation or simulated API failure. The full default duration was not timed.

### Firefox control

In F, one of three immediate hard navigations to Users emitted a font failure and Playwright page error. A separate immediate admin reload emitted another. The settled Users run passed. Two additional real Users link clicks, one hard navigation and a settled control all loaded the font. No persistent missing glyph was established.

In a separate diagnostic run, hold the second material-symbols-outlined TTF request for 1.8 seconds after login, then navigate while document.fonts shows Admin Symbols loading. Two hard replacements cancelled that request with NS_BINDING_ABORTED and completed a third request. The in-app link retained the document and finished the second request. Waiting for fonts before replacement also passed. These delayed cancellations produced no matching page error or window error/rejection signal. This isolates a cancellation mechanism. It does not prove every cancellation produces a JS exception. Keep the runner diagnostic open while distinguishing it from a demonstrated user-facing rendering failure.

## Root causes and WCAG 2.1 review

Paths below are relative to apps/web/src unless prefixed with apps/api. Use the [audited source tree](https://github.com/Liams-theCreator/Younity/tree/c6188e84a06a10e987a792d43c8dfcd85a40e846) for line numbers. The QA checkout contains the earlier source.

**T2 · [2.2.1 Timing Adjustable, A](https://www.w3.org/WAI/WCAG21/Understanding/timing-adjustable.html).** apps/api/src/config/jwt.ts:3 jwtSettings supplies the duration to auth/auth.module.ts and auth/auth.controller.ts:73 login. auth/session-cookie.ts:3 writeSessionCookie sets the matching HTTP-only cookie lifetime. The UI has no pre-limit control or renewal workflow. auth/AuthProvider.tsx:175 requestProtected responds after a 401 by setting anonymous state with reason expired. pages/LoginPage.tsx:63 shows SessionExpiredNotice then. A protected save must reject an expired credential. The defect is the absence of an accessible way to manage time before the cutoff.

The criterion allows disabling the timer in advance, adjustment to at least ten times the default, or advance warning with 20 seconds or more to take a simple extension action, available at least ten times. Draft editing has no necessary real-time event. No evidence shows that extending the duration would invalidate the activity. Both configured limits are below the greater-than-20-hour exception. A security rationale alone establishes none of these exceptions. The tested flow fails.

**T3 · [2.2.5 Re-authenticating, AAA](https://www.w3.org/WAI/WCAG21/Understanding/re-authenticating.html).** events/EventCreationPage.tsx:48 Editor holds values and dirty status in React state. update changes the local copy. perform calls events/service.ts:333 organizerEventService.saveDraft. On 401, auth/ProtectedRoute.tsx renders the login redirect from auth/AuthRoutes.tsx:63, unmounting Editor. pages/LoginPage.tsx:11 only honors a student event return path. auth/getAuthDestination.ts routes an acknowledged organizer to /organizer/. SavedEditor at line 1003 reloads the persisted snapshot. T3 is a high-impact recovery defect and aligns with the AAA requirement. It is not a separate AA blocker or a substitute for T2.

**A4 · [1.4.1 Use of Color, A](https://www.w3.org/WAI/WCAG21/Understanding/use-of-color.html).** components/RegistrationForm.tsx:202 PolicyAcceptance and pages/PasswordResetPage.tsx:56 render inline anchors. index.css:1 imports Tailwind preflight, whose anchor rule inherits decoration. The global anchor style at line 29 sets color. Neither location restores a persistent distinguishing cue. These are inline actions in prose, unlike an obvious navigation group. The [G183 technique](https://www.w3.org/WAI/WCAG21/Techniques/general/G183) uses at least 3:1 against adjacent text with additional interaction cues. Neither measurement meets that option. A persistent underline avoids dependence on color. Link-to-background contrast is a different test.

**A5 · [1.4.3 Contrast Minimum, AA](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html).** pages/PasswordResetPage.tsx:70 renders components/PasswordFeedback.tsx:28 under AuthPageLayout. index.css:119 supplies the checklist color. The darker registration override in components/RegistrationLayout.module.css:55 is scoped to the registration pane. The required instructions are normal text, neither decorative nor incidental, part of an inactive component, or a logo. The 4.5:1 threshold applies without rounding.

**A6 · [2.4.2 Page Titled, A](https://www.w3.org/WAI/WCAG21/Understanding/page-titled.html).** auth/AuthRoutes.tsx:103,131–132 defines three route patterns absent from pageNames in auth/RouteAccessibility.tsx. Its pathname effect falls back to the unknown-page title. These distinct SPA destinations must communicate their topic. A correct H1 does not repair a misleading browser title.

**A7 · [2.5.3 Label in Name, A](https://www.w3.org/WAI/WCAG21/Understanding/label-in-name.html).** admin/AdminHeader.tsx:13 explicitly sets the brand link name, overriding descendant words. components/YounityLogo.tsx now renders the brand as an image with a name. The separate visible “Admin workspace” text remains inside the link. Even if the mark were decorative, the name omits “workspace”. The contrast exemption for logos does not exempt this control from label matching.

**F3/F4.** components/PortalFooter.tsx:12 PortalFooter renders a form whose only submit action prevents default (line 22). The social buttons at lines 51, 58 and 63 have labels but neither destinations nor handlers. These are functional failures for both input modes. An inert action alone does not establish a keyboard-specific WCAG failure.

**N1.** pages/PasswordResetPage.tsx:12–17 reads the current hash but initializes invalid with useState only at mount. auth/AuthRoutes.tsx:132 uses a fixed reset key. A hash-only transition preserves invalid, password, done and error state. A failed API response can also set invalid. Reset state must follow a change of recovery context without clearing a server rejection for the unchanged context.

**B9.** admin/AdminIcon.tsx applies the icon class from admin/review.module.css:1–9. Its Admin Symbols face and the Material Symbols Outlined face in registration/stitch.css:1–6 reference the same TTF. A new document can interrupt the second face's request. The router link in admin/AdminHeader.tsx:19 stays within the SPA. This accounts for the reproducible transport difference. The precise reason Firefox BiDi occasionally promotes the interruption to a page error remains unproven. No evidence supports changing authentication, server responses or the logo allowlist to fix it.

## Proposed implementation order

Estimates are relative engineering complexity. Small covers local UI and regression tests. Medium covers multiple states or navigation. Large crosses component or service boundaries. No implementation has been made.

| Priority and cases | Proposed change | Regression gate | Complexity and dependencies |
| --- | --- | --- | --- |
| P0 T2 | Agree a renewal policy, expose authoritative expiry metadata without exposing credentials, provide a keyboard-operable warning with a meaningful response window and a simple renewal action. Recalculate on focus and coordinate tabs | Test advance announcement, minimum 20 seconds, ten successive extensions, stale tabs, suspension, logout, denied renewal and both TTLs. Verify expired writes still fail | Large. API and auth lifecycle agreement first |
| P0 T3 | Capture the unsaved edit and allowed return path before unmount. Restore only after same-account verification, check draft version and permissions, clear on discard/logout and bound retention | Change text and staged media, expire, reauthenticate, compare saved and pending values. Test different account, deleted draft, conflict and duplicate save | Large. Share expiry events with T2 and agree privacy and retention rules |
| P1 A4/A5 | Underline prose links in both components. Share a tested guidance color across signup and reset | Check normal, visited and focus states, invalid link and all five met/unmet items at both widths. Confirm 4.5:1 on real backgrounds | Small. Independent CSS work |
| P1 A6/A7 | Add recovery and optional user-detail route titles. Keep generic titles free of identity data. Align the brand name with all visible words | Assert direct entry, history, list/detail, invalid reset and unknown fallback. Compare accessible name to visible text on all three admin lists | Small. Coordinate shared routing and header tests |
| P1 N1 | Reinitialize form state on recovery-context change and guard late responses from the previous form | Test both fragment directions, history traversal, well-shaped to different well-shaped fragment, server rejection, input clearing and pending response | Medium. Coordinate with A6 and reset tests |
| P1 F3/F4 | Remove unavailable actions pending approved destinations. If retained, use genuine links and a consent-aware subscription endpoint with announced outcomes | Tab and activate by keyboard and pointer. Check valid destinations, duplicate submit, errors and narrow layout | Small to remove or link. Subscription integration depends on product scope, consent and provider |
| P2 B9 | Compare a shared font-face declaration with the current aliases. Measure cold and cached requests before adopting a change. Preserve error reporting | Repeat immediate replacement, real SPA link and settled control, including delayed font. Assert loaded face, rendered icons and no unexpected JS errors | Medium investigation. Firefox BiDi and font loading evidence needed before any allowance |

P1 items can proceed independently of the session contract. P2 remains a #46 diagnostic sign-off gate. After changes run the full three-product matrix on one candidate SHA, repeat keyboard and reader journeys, and review newly merged features before closure.

## Boundaries and reproduction

- Commands included git fetch origin main, git ls-remote origin refs/heads/main, git log HEAD..origin/main, git diff HEAD origin/main, git archive origin/main, npm ci and npm run build for each app, API db:setup and db:demo-accounts. The targeted web command was `npm test --prefix apps/web -- --maxWorkers=2 src/events/discovery.test.tsx src/App.test.tsx src/auth/flows.test.tsx`. The probes were temporary Node scripts using the steps above.
- Docker socket access was unavailable during phase one. The same host-side isolation approach kept the database engine and proxy comparable. Production SMTP, real camera, physical audio, human assistive-technology evaluation and Compose parity remain outside phase two. Their absence is an evidence limitation.
- The Vite chunk advisory recurred. The earlier pg deprecation did not appear in this focused API log with deprecation tracing, including an organizer overview request returning 200. Its root cause remains unconfirmed. Neither advisory establishes a browser failure.
- This retest does not promote previous passing journeys to c6188e8 release evidence. No push, merge, issue change, application edit or production session change was performed.
