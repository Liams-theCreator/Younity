# Browser compatibility

## Phase 3 · 13 December 2026

**#46 remains open.** Chrome 159, Firefox 162 and Edge 159 passed 18 journeys each and the diagnostic audit. Reset history, session recovery and shared font loading passed. An additional Edge 155 run cancelled a favicon request. Footer actions await approved destinations and subscription requirements. Hardware and external checks remain outstanding. See the [8167ce4 report and evidence](evidence/qa-8167ce4/README.md).

## Target retest, 12 December 2026

**#46 remains open.** All 18 runner stages passed separately on `537d0d99f50596b6d4412bdd648d0832a45975d5` in Google Chrome 159.0.8154.58, Mozilla Firefox 162.0 and Microsoft Edge 159.0.4402.55. A separate rapid admin navigation reproduced a Firefox font exception twice. Waiting for fonts before navigating succeeded. Footer subscription and three social buttons were inert across products.

See the [case register](evidence/qa-537d0d9/README.md), [browser stages and network counts](evidence/qa-537d0d9/matrix.txt) and [session and resend traces](evidence/qa-537d0d9/sessions-resend.txt). These results cover the requested target. Remote main had advanced to `c6188e8`. Its partial exploratory results are separate.

## Historical browser evidence

Issue #46 targets the additional-browser minor module in ft_transcendence v21.2 §IV.2. §III.2 also requires the latest stable Chrome and a clean JavaScript console.

The application source under test is main revision `febf789ed7c994d65f7f53b85f73d5e97cb3d4c9`. This branch adds acceptance tooling and evidence. Its commits leave application source identical to that revision. Each run prints its full checkout SHA, OS, Node version and browser version. PR #54 remains open and has no overlapping files with this change. Open PRs #56 and #57 are outside this released revision. Their eventual merges require affected journeys to be rerun.

## Recorded local evidence

Tests ran against the production Vite bundle, compiled Nest API, isolated PostgreSQL 17, Mailpit and HTTPS Caddy on Debian 13, headless. Google Chrome 158.0.8127.107 and Microsoft Edge 158.0.4370.61 used their vendor Linux distributions. Mozilla Firefox 161.0.1 used Mozilla's release download through Playwright's Firefox BiDi channel. The earlier patched Playwright Firefox 153 run was exploratory.

| Journey | Chrome | Firefox | Edge |
| --- | --- | --- | --- |
| Student registration, Mailpit verification, preferences and profile persistence | Pass | Pass | Pass |
| Secure session cookie, logout and sign-in | Pass | Pass | Pass |
| Organizer registration, proof preview/download, corrections and approval | Pass | Pass | Pass |
| Cover upload, date/category selection, draft restoration and publish | Pass | Pass | Pass |
| Public filtering, pagination, empty results, injected 503 and successful Retry | Pass | Pass | Pass |
| Responsive event detail at 390px | Pass | Pass | Pass |
| Reservation, My bookings and nonempty PDF with attendee/event text | Pass | Pass | Pass |
| Online meeting navigation, cancellation persisted after reload | Pass | Pass | Pass |
| Downloaded physical ticket QR, first check-in and repeat detection | Pass | Pass | Pass |
| Admin removal, public disappearance and retained removed booking | Pass | Pass | Pass |
| Admin account names, deactivation, reactivation and role change | Pass | Pass | Pass |

The expanded runner also checks CSV export, draft deletion, published description edits, external registration, organizer activity, both booking-directory tabs, account deletion, rejected applications and verification recovery. The current automated result is published in the three browser jobs on [PR #59](https://github.com/Liams-theCreator/Younity/pull/59/checks). Each artifact records its checkout SHA and product version. All three jobs must pass on the same PR head before using that run as release evidence.

## Reproduce on Linux

Use an isolated checkout of this branch. Install Docker, curl, OpenSSL and the Node version in `.nvmrc`. Each invocation creates fresh database and mail containers, random credentials, temporary image storage and four independent role sessions. Containers and temporary storage are removed on exit. The five ports starting at 19463 must be available. Set `COMPAT_PORT` to use another range.

```bash
npm ci --prefix apps/api
npm ci --prefix apps/web
python3 -m venv .local/compat-venv
source .local/compat-venv/bin/activate
pip install -r tests/compatibility/requirements.txt
sudo apt-get update
sudo apt-get install -y python3-gi-cairo gir1.2-pango-1.0 poppler-utils
python -m playwright install-deps
python -m playwright install chrome msedge
mkdir -p .local/mozilla
curl --fail --location --retry 3 'https://download.mozilla.org/?product=firefox-latest-ssl&os=linux64&lang=en-US' -o .local/mozilla/firefox.tar.xz
tar -xf .local/mozilla/firefox.tar.xz -C .local/mozilla
export FIREFOX_BIN="$PWD/.local/mozilla/firefox/firefox"
bash tests/compatibility/run.sh chrome
bash tests/compatibility/run.sh firefox
bash tests/compatibility/run.sh edge
```

Optional `CHROME_BIN`, `EDGE_BIN` and `FIREFOX_BIN` select installed vendor executables. The script compiles both apps, migrates/seeds the disposable database and creates demo accounts using the existing opt-in provisioning script. Passwords are generated per run. Keep API/database environment variables confined to this script.

The browser workflow in GitHub Actions runs each product against an independent stack on the same checkout. Download its sanitized text artifacts to see the actual product versions and completed stages. Browser installation follows the current stable channel, so versions can advance between runs.

## Findings and boundaries

No application compatibility defect was established in the core journeys. Release Firefox's BiDi input helpers left DOM, React state and form serialization out of sync. Its runner uses the native input value setter and input/change events. This verifies browser rendering and application actions, with physical keyboard interaction remaining a manual verification gap. A corrupt one-pixel proof fixture was replaced with a valid PNG. The local host also needed the Cairo GI bridge already specified in the project's Dockerfile and CI. API unit tests subsequently passed 316 tests. Web tests passed 567 with nine existing skips. API and web lint passed.

Unauthenticated session discovery deliberately returns 401. The retry test injects exactly one discovery 503 and requires successful recovery. Route changes can cancel GET requests and the read-only POST recovery-status request through AbortController. Diagnostics retain those records and check explicit paths, methods and error codes. Other HTTP failures, console warnings/errors and page exceptions fail the suite. Build output includes the existing large-chunk advisory.

Meeting and external-registration destinations use exact test URLs with local responses. The tests verify the application's navigation without relying on an external meeting provider. Ticket content is parsed with Poppler. The scanner receives a video stream generated from the actual downloaded PDF and runs the released QR decoder and authenticated check-in endpoint. Physical-camera permission prompts, hardware capture and mobile operating-system browsers remain unverified. The local self-signed certificate is accepted explicitly. The API uses development configuration for the disposable account seed and SMTP, with compiled code and production-built web assets.

These results provide evidence toward the 1-point module. A final claim of full browser support still requires the remaining camera checks and a green expanded matrix for the revision being evaluated.

## Short manual check

On the normal local stack, open the same event in Chrome, Firefox and Edge. Use a separate eligible student account per browser. Reserve, open My bookings, download the ticket and inspect its title and attendee. Cancel, reload and confirm the cancelled state. For physical admission, use an event within its check-in window and scan the ticket with a real camera from the owning organizer session. Confirm the first scan succeeds and a repeat retains the original check-in.

## CI acceptance

The browser matrix includes the expanded journeys above and fails for unexpected diagnostics.
Standard API, web and startup jobs also run on the PR. CI checks execute against the PR merge
revision. The application source matches the recorded main revision because this PR changes
only tests, workflow configuration and this document.

The browser suite deliberately records cancelled reads caused by navigation. Expected
cancellations include only GETs on the enumerated API resource paths and the read-only POST
verification recovery-status request. All booking, review, publication, upload and removal
writes must complete successfully. A final green CI run is reproducible evidence for the
automated matrix. The manual hardware and Firefox keyboard gaps above remain explicit.
