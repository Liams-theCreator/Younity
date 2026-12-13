# Younity verification record · 12 December 2026 UTC

**Hold both issues.** The browser runner passed in three vendor products. The broader audit found failures outside its coverage.

## Scope and common case metadata

Every case below inherits this setup unless its row says otherwise. Each browser column represents a separate execution. IDs in this register also identify the corresponding route, action or test stage in the linked text extracts.

- Codex, automated testing and source and screenshot review on Debian 13.8 Linux x86-64. No human walkthrough. Branch `qa/accessibility-browser-verification`, clean source archive of **537d0d99f50596b6d4412bdd648d0832a45975d5** (PR #89). No production data or real mail.
- Read [#45](https://github.com/Liams-theCreator/Younity/issues/45) and [#46](https://github.com/Liams-theCreator/Younity/issues/46) via GitHub connector, both with no comments returned. Temporary gh 2.46 lacked login. Git and GitHub agreed on remote main **c6188e84a06a10e987a792d43c8dfcd85a40e846**. PRs #95–97 changed discovery, verification UI, branding and Firefox diagnostics after the requested target. [Initial head observations](prior-head.txt) are supplemental only. The first Firefox ESR admin export timed out and Edge hit missing student data there. No cross-revision sign-off.
- Compared application trees against 8060602, 745c806 and febf789 (223, 209 and 205 changed files respectively). Prior Orca, axe and PR #59 results remain historical. No assumption of unchanged behavior.
- Google Chrome 159.0.8154.58, Microsoft Edge 159.0.4402.55 and Mozilla Firefox 162.0 (Mozilla release, BiDi). C, E and F below refer to these products. Extra Firefox ESR 153.8.0 probes are excluded from verdicts. Playwright Python 1.62.0, axe-core 4.14.1. Headless 1280×720 default, 390×844 mobile detail, 1280×900 and 320×900 layout probes, 1280×800 session and resend. Zoom and speech used headed browsers under Xvfb with xdotool.
- Docker socket denied. Used Node 22.23.2, locked dependencies, Vite production bundle with local HTTPS preview proxy including WebSockets, compiled Nest in development, generated secrets, disposable PostgreSQL 19.0 (embedded package 19.0.0-beta.20) instead of Compose PostgreSQL 17, local self-signed certificate accepted. Dedicated databases for each successful browser journey and backend tests. Separate browser contexts and demo roles. Used the repository's verification-mail preload, restricted to local synthetic addresses. External destinations intercepted as in the runner. Production SMTP, Caddy, real cameras and mobile operating systems were outside this setup.
- [Matrix](matrix.txt) aggregates diagnostics by method and path with IDs masked. [Session and resend](sessions-resend.txt), [keyboard and zoom](keyboard.txt), [scans](scans.txt) and [test outputs](tests.txt) are selected, sanitized observations. Request bodies, codes, cookies, raw mail, uploaded documents, detailed user records and raw traces are excluded.

## #46 · §III.2–3 and §IV.2

Run [journeys.py](../../../tests/compatibility/journeys.py) against a fresh seed per product. Each B row requires all named operations to finish with the saved or downloaded result verified by the runner. See corresponding PASS stages in [matrix.txt](matrix.txt).

| ID and steps | Expected and observed | C | E | F |
| --- | --- | --- | --- | --- |
| B1 Register student, verify, onboard, change profile, reload, log out and in | Original code accepted, preferences and name retained, logout 204 and secure HTTP-only session on login | PASS | PASS | PASS |
| B2 Register organizer, export queue, preview/download proof, request corrections, resubmit and approve | CSV and proof matched, transitions completed, rejection and recovery paths also passed | PASS | PASS | PASS |
| B3 Upload cover, set schedule and category, save, reopen, publish, edit and delete a spare draft | Persisted title, image and update, external navigation and deletion confirmed | PASS | PASS | PASS |
| B4 Filter and paginate, force discovery error, retry, view narrow detail | Empty state and recovery worked, one injected 503 per browser | PASS | PASS | PASS |
| B5 Reserve, reschedule, reconnect, download ticket, join, cancel and reload | Recipient isolation, realtime recovery, PDF content, meeting navigation and cancellation verified | PASS | PASS | PASS |
| B6 Book physical fixture and feed PDF QR to scanner twice | First check-in and repeat recognition worked with simulated stream | PASS | PASS | PASS |
| B7 Remove event, inspect history, edit names, toggle access, change roles and delete fixture | Removed booking retained, public listing gone and account operations succeeded | PASS | PASS | PASS |
| B8 Monitor warnings, exceptions and failed requests throughout B1–7 | No unexpected diagnostics under runner rules | PASS | PASS | PASS |
| B9 Immediately after admin login navigate from queue to /admin/users before fonts settle | Expected clean navigation. Firefox twice reported Admin Symbols download exception with NS_BINDING_ABORTED. Waiting for document.fonts.ready first produced loaded fonts and no exception | PASS | PASS | FAIL |
| B10 Scan a real ticket with a physical camera | Permission and capture required, hardware unavailable | BLOCKED | BLOCKED | BLOCKED |

B9 is a navigation-sensitive exception, with no persistent missing glyph established. [Scan evidence](scans.txt) includes the download error and successful 200/304 font responses. Check shared font declarations and early loading across admin routes. Retest rapid navigation with cold cache before changing any diagnostic allowance. Its introduction revision is unknown.

B8 counted 190 cancelled reads across products, including read-only recovery-status POSTs. Intentional discovery 503s also generated resource errors in Chrome and Edge. The session 401s and superseded-code 400s below were deliberate. The compiled API logged a pg concurrent-query deprecation warning. Inspect overlapping queries on a shared client before the next pg upgrade. The build emitted the existing chunk-size advisory. These are separate from browser JavaScript diagnostics.

An initial shared-stack Edge login timeout and three failed role-scan logins followed Chrome's deletion of the seeded student in B7. Reseeding restored role access. Independent browser databases resolved the matrix timeout. An initial Firefox binary launch occurred mid-extraction. The complete release binary ran successfully. These are setup failures.

## #45 and #46 · registration and session timing

For R1–R4 use a new student, inspect captured local mail and browser requests, then observe the button on arrival, reload and return from Help. Times are seconds since the first settled observation, subject to polling delay. [Trace](sessions-resend.txt) lists seconds, label and disabled state. Check both the UI guard and server response.

| ID and expectation | Observed C / E / F | Status |
| --- | --- | --- |
| R1 Register once and receive one initial code | One registration POST 201 each. Local six-digit delivery confirmed. B1 verified the original without resend | PASS |
| R2 Five immediate DOM activations should send nothing and preserve the one-minute cooldown across reload and return | Disabled at 60s each. Reload showed 60/60/60, return 58/59/59. C and E used history back, F reopened /verify-email. Three completed status reads and three cancelled reads each, zero retry writes during cooldown from the UI | PASS |
| R3 Wait for enablement, issue five synchronous click events, expect one replacement and renewed feedback | Enabled by 60.1/61.2/60.3s. One retry POST 200 per product, changed captured code and disabled countdown at 59s. No email-only fallback calls | PASS |
| R4 Submit previous then replacement code | One 400 each, then one 200 each and /student/preferences. Service retires previous codes on issue. This matches the ten-minute validity and replacement rules | PASS |
| R5 Direct early retry and concurrent issuance must be throttled | Separate early POST returned 429 in C and E. F request body unavailable via BiDi, direct probe NOT TESTED there. API integration covered concurrent 200/429, generic public suppression and request 31 returning 429 within 60s | PASS for backend |
| R6 Verify real SMTP arrival and provider duplicates | Local fixture overwrites per address. It proves code capture and replacement only | BLOCKED |

The three aborted status reads correspond to non-mutating checks. Review focus and mount refresh deduplication if avoiding this overhead. No duplicate resend was observed. The [API implementation](../../../apps/api/src/auth/email-verification/email-verification.service.ts) serializes issuance. The public recovery endpoint intentionally conceals whether it sent mail.

### T1–T3 · WCAG 2.1 SC 2.2.1, Level A

Use the organizer steps of B3 with a complete upcoming online draft. Run an isolated second API with JWT_TTL_SECONDS=35, versus 3600 in the harness and 1800 in Compose and .env.example. Sign in, save, reopen by title and edit the title without saving. Poll for session, expiry or extension text and dialogs every 500 ms until two seconds beyond cookie expiry. Activate Save draft from the action dock. Sign in again and reload the same edit path. No clock changes, forced logout or simulated 401.

| ID | Expected | Observed in C, E and F · [trace](sessions-resend.txt) | Status |
| --- | --- | --- | --- |
| T1 | Persist saved work | Create 201 and correct reopened title before and after expiry | PASS |
| T2 | Offer time control or timely extension | 33.5/33.6/32.7 seconds remained after editing. No advance warning, adjustment, disable or extension found. Cookies expired and PATCH returned 401. Expiry notice appeared at login only | FAIL |
| T3 | Recover the in-progress edit after authentication | Login 200 led to /organizer/ without resuming the editor. Manually reopening showed only the prior title | FAIL |

[W3C Timing Adjustable](https://www.w3.org/TR/WCAG21/#timing-adjustable) permits disabling the limit beforehand, adjustment to at least ten times the default, or advance warning with at least 20 seconds for a simple extension, repeatable at least ten times. No option was found in the tested flow or release UI. Editing a draft has no real-time dependency, no demonstrated necessity for an unchangeable duration, and neither duration exceeds 20 hours. Authentication security alone does not establish an exception. T2 fails. T3 records a separate recovery problem and is not the basis for that verdict. The normal 30-minute duration was inspected in configuration, not timed end to end.

Provide an accessible advance warning with a keyboard-operable extension meeting those limits. Preserve pending edits safely for the same reauthenticated account and resume the edit route. Test both shortened and normal durations, repeated extensions and account isolation. No session policy was edited.

## #45 · WCAG 2.1 A and AA sample

All three products returned the same base rule groups. [Scans](scans.txt) records width, path, title, H1 count, document width minus viewport width and axe results. A negative width difference reflects scrollbar space. Run the repository scanner with the four WCAG 2.0/2.1 A/AA tags. For the other products launch their actual binaries and repeat the same axe call after role login, waiting for the page heading and data. The base sample has 11 guest, three student, four organizer and three admin routes at both widths per browser. The additional reset form used a syntactically valid synthetic fragment without submitting a password.

| ID and criterion | Steps and expected result | Observation and proposed fix | Status C/E/F |
| --- | --- | --- | --- |
| A1 1.3.1, 2.4.6 | Visit every listed route. Check for one main heading, semantic form labels and named controls | One H1 per snapshot. No automated missing-label or heading-order finding. Semantics outside those checks still require review | PASS sample |
| A2 1.4.10 | Check document width against viewport at 1280 and 320 CSS px | No positive overflow across 126 base snapshots. Footer screenshots show separate controls without overlap. Internal clipping and every expanded state were not exhaustively checked | PASS sample |
| A3 1.4.4, 1.4.10 | In a 1280×850 browser window on student registration use native Ctrl+plus. Expect content to fit at 200% and 400% | At 200% inner widths were 640/636/635. At 400% they were 320/318/318. No horizontal overflow. Reset zoom before submitting. [Log](keyboard.txt) gives pixel ratio, width, height and scroll width | PASS width only |
| A4 1.4.1 | Read inline policy links on both registrations and the replacement-link action on invalid reset. Expect a non-color cue or adequate differentiation | No underline, link-to-text contrast 1.04 and 1.90 respectively. Add permanent underlines and retain distinct focus | FAIL |
| A5 1.4.3 | Open the password reset form with a 64-hex-character test fragment. Expect small text contrast of at least 4.5 | First password checklist item measured 4.31 on Chrome, 11px #64748b on #f1f4f9. Rule flagged across products. Darken the guidance and retest unmet and met states | FAIL |
| A6 2.4.2 | Open /forgot-password, /reset-password with and without fragment, /admin/users and a user detail. Expect descriptive tab titles | All show “Page not found” with the Younity suffix. Add missing patterns including optional user ID to RouteAccessibility.tsx and regression cases. The unknown-route fallback itself works | FAIL |
| A7 2.5.3 | Compare the admin brand's visible label to its accessible name on all three admin lists | “Younity Admin workspace” is shortened to “Younity Admin”. Use the visible text as the name. Check AdminHeader.tsx at both widths | FAIL |
| A8 2.1.1, 2.4.3, 2.4.7, 3.3.1 | Tab through empty student registration, Enter on submit, then Shift+Tab. Expect ordered reachable fields, focus styling and first invalid focus | [Tab log](keyboard.txt) shows first name through submit, focus-visible with shadow or outline, six invalid fields, focus on firstName and reverse movement to a link. Computed style does not prove perceptibility on every background | PASS sample |
| A9 2.1.2, 2.4.3 | Open draft deletion by Enter, Tab twice, Shift+Tab, Escape. Expect dismissal without deletion and restored focus | Focus advanced to a button, then document BODY at the boundary and back to a dialog button. Escape restored the opener in every browser. No trap observed. Check browser chrome transition manually | PASS escape |
| A10 4.1.3 | Submit a synthetic unknown address on forgot-password and expect neutral feedback | One 204 and one status region per browser. No registered address used | PASS DOM |

## #45 and #46 · §III.2–3 footer and public information

In [keyboard.txt](keyboard.txt), KEY rows give source, width, action, focus match, href, arrival path, fragment, requests over 350 ms and tab count. Tests started from /events and /help at 1280 and 320, focused the preceding control, pressed Tab then Enter and checked location. The first brand link used direct focus. The subscription field used a valid synthetic address. The [shared footer](../../../apps/web/src/components/PortalFooter.tsx) confirms the missing actions.

| ID | Expected and observed in all products | Status |
| --- | --- | --- |
| F1 2.1.1, 2.4.4 | Terms, Privacy and Help Center have names and open /terms, /privacy and /help. Information pages have the expected titles and headings, with no unexpected navigation errors | PASS |
| F2 | Brand and Events reach /events, Organizers reaches registration for guests, Discovery targets the results heading or #discovery. Keyboard activation and href destinations matched | PASS |
| F3 | Subscribe should submit or explain the result. Zero requests, no navigation and no outcome. The submit handler only prevents default. Implement an announced result or remove the unavailable form | FAIL |
| F4 | Named Instagram, X and LinkedIn buttons should open intended destinations. Zero requests, no new tabs or location changes. No handlers. Supply real destination links or omit the buttons | FAIL |

Screenshot pairs show the event footer at desktop and narrow widths. [Chrome desktop](chrome-footer1280.png) · [Chrome narrow](chrome-footer320.png) · [Edge desktop](edge-footer1280.png) · [Edge narrow](edge-footer320.png) · [Firefox desktop](firefox-footer1280.png) · [Firefox narrow](firefox-footer320.png).

## #45 · keyboard and actual screen reader

[Speech extracts and keyboard action counts](speech.txt) come from GNOME Orca 48.1 under Xvfb and D-Bus. Speech Dispatcher stalled during speech and cancellation, so a temporary Python launcher routed Orca's generated utterances to a text sink and disabled backend cancellation. Orca handled browser accessibility events, focus, navigation and speech generation. These are selected generated utterances. Physical audio, braille and human comprehension were not assessed. No accessibility tree or automated scan was used as a substitute. No submitted credentials or codes are retained in the extracts.

| ID · 2.1.1, 2.4.3, 3.3.1, 4.1.2 and 4.1.3 | Reproduction and expectation | Actual | Status |
| --- | --- | --- | --- |
| K1 · C/E/F | Tab through student signup under Orca. Submit empty. Expect control names, invalid state and first error | Excerpts 10 and 13 include the university selector, policy links, account button, invalid entry and first-name instruction. The separate Edge pass completed the initial partial reading | PASS |
| K2 · C | Tab to student fields, insert synthetic text, use arrow and Space for university and consent, Enter to register and verify with captured code, Space for two interests, save | Reached events. Orca generated the verification button and preference-save status. Excerpts 11–12 | PASS |
| K3 · C | As onboarded student search for the published online fixture using Tab, text and Enter. Open result, reserve then cancel. Expect both statuses | Excerpt 12 and journey output show reservation 201 and cancellation 200, confirmation and cancellation speech | PASS |
| K4 · C | Open an existing complete draft from My Events and Tab to Publish in the action dock. Expect a published heading and a single successful response | Excerpt 13 and publish output show POST 200, heading and completed assertion. Earlier six-second response waits included 40 Tabs and timed out. A 35-second wait resolved the harness issue | PASS |
| K5 · C | Seed a pending application through the registration fixture. As admin Tab to search, enter organization, open review, confirm empty, select Approve with Space, enter reason and confirm | “Choose a decision” and “Decision saved” generated, 201 and visible success. Excerpt 11 | PASS |
| K7 · C | From a blank organizer form, Enter on Continue, correct required fields, choose category and online format, schedule with grid ArrowDown and Enter, choose deadline with ArrowLeft and Enter, save, reopen and publish | Excerpts 14–15. Typing a digit sequence into segmented date widgets left an empty date. Calendar navigation selected 19 December with deadline 18 December. Orca generated validation, deadline and draft-save speech. Creation 201 and publication 200, success heading asserted | PASS calendar path |
| K6 · all | Human walkthrough of all four journeys, perceptibility of focus, actual audio and dynamic content in context | No human or physical audio assessment. Full assisted booking, publishing and review on Edge and Firefox were not run | BLOCKED human, NOT TESTED extended products |

K2–K5 and K7 used Playwright Tab traversal to the target, Enter, arrow keys, Space and keyboard text insertion. Programmatic page entry, existing role login, data seeding and reading the local mailbox were setup steps. The runner's ordinary pointer flows and Firefox input setter are separate. The initial numeric date automation did not establish a native-input defect. An initial booking selector timed out before reservation. Selecting the article by heading and using its link completed the journey.

## Execution record and remaining acceptance

Run these from a disposable source export with the [compatibility harness](../../../tests/compatibility/run.sh) environment. Each test DB must be isolated. Set product paths, temporary origins and secrets in the process only. For integration tests use CI's default CORS environment and a separate migrated test database. A stray browser CORS override caused one initial exploratory failure. The clean CI run passed. Local tools lived outside the working tree.

```sh
git status -sb
git ls-remote origin HEAD
git log --oneline 537d0d9..main
git diff --name-only 537d0d9 main
gh issue view 45 --comments
gh issue view 46 --comments
npm ci --prefix apps/api
npm ci --prefix apps/web
npm run build --prefix apps/api
npm run build --prefix apps/web
npm run db:setup --prefix apps/api
npm run db:demo-accounts --prefix apps/api
npm test --prefix apps/api -- --maxWorkers=2
npm test --prefix apps/web -- --maxWorkers=2
npm run test:e2e --prefix apps/api -- --maxWorkers=1
npm run test:admin-integration --prefix apps/api
node tests/auth-journeys.mjs
python tests/compatibility/journeys.py chrome
python tests/compatibility/journeys.py edge
python tests/compatibility/journeys.py firefox
python tests/accessibility_scan.py --base "$FRONTEND_ORIGIN" --chromium "$CHROME_BIN" --axe "$AXE_FILE" /login /register/student /register/organizer /verify-email /events /forgot-password /reset-password /help /terms /privacy /missing
git diff --check
```

| ID · both issues | Expected | Observed and evidence | Status |
| --- | --- | --- | --- |
| U1 | Both builds and unit suites complete | Both built. API 339 passed. Web 597 passed, 9 skipped. [Test extracts](tests.txt) | PASS executed tests |
| U2 | Real persistence and HTTP auth | 270 API integration and 9 live admin cases passed. HTTP smoke covered cookie expiry, roles and logout. Separate built backend copy for live admin | PASS |
| U3 | Real organizer writes without duplicates | Temporary copy of tests/s3-02-browser.mjs with only certificate acceptance added to the context. Chrome and PostgreSQL verified pending locks, saved ID, direct publish, retained values on deliberate 400s and two final rows | PASS |
| U4 | Automated scanner exits cleanly | Existing Chrome scanner flagged six snapshots. Expanded scans found the additional admin and password guidance defects above | FAIL |
| U5 | Compose startup, PostgreSQL 17, real deployment mail and physical devices | Docker unavailable. Email verification integration spec ran under U2. Compose-specific provisioning wrapper and deployment checks unverified | BLOCKED |

Before closing #45, address T2–3 and A4–7, verify all remaining routes and states against the historical criterion inventory, and repeat human keyboard and assistive-technology checks on the chosen final SHA. Before closing #46, resolve B9 and F3–4, retest all affected products including hardware and cover remaining released features beyond the runner, including complete password-reset delivery and social interactions. Recheck the latest stable product versions when evaluating the final release. No app fix, external mutation or conformance claim is included.

### Final checks

Verified 54 matrix stage passes, 126 base snapshots plus six reset-form snapshots, 132 footer activations and three saved-versus-unsaved comparisons. Reviewed narrow screenshots and checked evidence links and redaction. Stopped temporary APIs, proxies and database, verified all QA ports closed, and removed disposable data, tools, credentials and raw captures. The 35-second configuration existed only in the temporary process. No production settings changed.
