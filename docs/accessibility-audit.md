# Accessibility audit for issue 45

## Phase 3 · 13 December 2026

**#45 remains open.** Recovery and admin titles, label matching, link cues and password guidance passed focused checks. Chrome 159, Firefox 162 and Edge 159 showed at least 28.596 seconds remaining and supported keyboard renewal and draft restoration. Human keyboard and screen-reader review remains outstanding. See the [8167ce4 report and evidence](evidence/qa-8167ce4/README.md).

## Target retest, 12 December 2026

**#45 remains open.** On `537d0d99f50596b6d4412bdd648d0832a45975d5`, a 35-second isolated session expired without advance warning in Chrome 159, Firefox 162 and Edge 159. Saving the reopened draft returned 401. Sign-in led to the dashboard. The saved version survived and the edited title was lost. The Compose default on this revision is 1,800 seconds. The historical 900-second figure below belongs to an earlier run.

The [case register and redacted evidence](evidence/qa-537d0d9/README.md) cover §III.2–3 and §IV.2. Registration and reset links, password guidance contrast, admin branding and recovery and user-management titles failed checks. All 126 base snapshots fit horizontally. Chrome keyboard automation completed signup, booking, publishing and admin review. [Orca speech excerpts](evidence/qa-537d0d9/speech.txt) cover these journeys and registration errors in all three products. Human sign-off is outstanding. The earlier criterion inventory is historical and does not establish current AA conformance.

## Historical audit

Tested on 3 December 2026. The release baseline was `806060246c4844f024d043d71a9d8763b83897fa`. The web fixes under test are in `ce7ad0b`. The four core journeys worked by keyboard with real accounts, mail, API writes and PostgreSQL. One confirmed timing issue prevents a WCAG 2.1 AA conformance claim. The audit targets the two-point major module in [subject §IV.2](resources/ft-transcendence-v21.2.pdf) and the [WCAG 2.1 Recommendation](https://www.w3.org/TR/WCAG21/).

## Reproduce the audit

Use an isolated local checkout, a fresh Compose project and an unused database. Run `./run.sh` with the settings in the [project README](../README.md). Open `https://localhost:8443` and configure an inbox using the [email setup guide](email-verification-fix.md). Keep three separate browser profiles for student, organizer and admin. On the disposable stack, the following seeds a verified student, approved organizer and admin. Keep the generated password in the local shell or password manager. Do not include it in evidence.

```sh
export DEMO_ACCOUNT_PASSWORD="$(openssl rand -hex 24)"
docker compose exec -T -e DEMO_ACCOUNT_PASSWORD api npm run db:demo-accounts
```

Use `student@younity.test`, `organizer@younity.test` and `admin@younity.test` for those roles. For the first journey, register a fresh student with your test inbox and enter the code from the email. For admin review, register and verify a fresh organizer with a test proof. For the four different status views, use separate organizer applications and choose the appropriate decision in admin review. Keep one pending and open the newly approved account before acknowledging its approval. For booking, publish an upcoming event with automatic reservations, spare capacity and a future deadline. Keep another event as a draft.

### Keyboard and screen reader walkthrough

Start Orca with Chromium or NVDA with Firefox. Use Tab and Shift+Tab for focus, Enter for links and buttons, Space for checkboxes and radio buttons, and arrow keys within radio groups and calendars. In each journey check the visible focus indicator, read the focused control, and wait for the outcome after each write. Exact punctuation and spoken roles depend on reader settings.

| Journey | Actions | Observed result |
| --- | --- | --- |
| Signup | Open student registration, submit it empty, then complete the name, email, password and policy fields. Activate the link in the test email and choose **Verify email**. Choose two interests and save. | Focus reached the invalid first name. Orca read “invalid entry” and “Enter your first name.” The email verification view and interest checkboxes were exposed. Saving opened campus events. |
| Student booking | Search for the published test event. Tab to **View event**. Reserve, wait, then cancel on the detail page. | The link identifies the event. Orca read “Your place is confirmed”, “Cancel booking push button” and “Your booking is cancelled”. |
| Organizer publishing | In **Create Event**, try **Continue** with empty details. Enter a title and description, select a category, choose Online, enter a meeting URL, choose the schedule and a registration deadline with the arrow keys, and save. Open the saved draft from **My events** and publish it. | Orca read the validation summary, the deadline control and its collapsed state, and “Draft saved”. On publication the success heading received focus. Orca read “Event published! heading level 1”. The separate database acceptance run verified the same event ID was published. |
| Admin application review | In the queue open a pending application. Activate **Confirm decision** without selecting an option, select **Approve**, type a review reason, then **Confirm: Approve**. Follow **Back to applications**. | Orca announced “Choose a decision” and “Decision saved”. The decision was persisted, the confirmation received focus, and the queue was reachable by keyboard. |

Tests ran with Node 22.23.2, PostgreSQL 17, Nest, Vite, Mailpit, and isolated signed sessions. The scans used Chromium 151.0.7922.173, Playwright 1.62.0 and axe-core 4.14.1. For assistive technology we used **Orca 43.1 with headful Chromium 156.0.8078.114 on Linux**. The quotations are from Orca's speech-output log with Speech Dispatcher and eSpeak NG using a virtual audio sink. They establish the generated utterances. Pronunciation, physical audio output and braille were outside this run. Raw logs can contain form data and are excluded from the repository.

### Repeat the rendered-page scan

The optional scanner installs outside the project. Run it from the repository root.

```sh
python3 -m venv /tmp/younity-audit-venv
. /tmp/younity-audit-venv/bin/activate
python -m pip install playwright==1.62.0
python -m playwright install chromium
npm install --prefix /tmp/younity-audit-tools axe-core@4.14.1
axe_file=/tmp/younity-audit-tools/node_modules/axe-core/axe.min.js
python tests/accessibility_scan.py --axe "$axe_file" /login /register/student /register/organizer /verify-email /events /missing-page
AUDIT_EMAIL=organizer@younity.test AUDIT_PASSWORD="$DEMO_ACCOUNT_PASSWORD" \
  python tests/accessibility_scan.py --axe "$axe_file" /organizer/ /organizer/events /organizer/events/new /organizer/bookings
```

Pass a local Chromium executable with `--chromium` if using a system installation. Supply actual local IDs for details and edit screens. For an expected redirect pass a quoted pair such as `'/student/preferences=>/student/profile'` for an already onboarded student. The command checks the arrival path and runs the WCAG 2.0 and 2.1 A/AA axe tags at both 1280 and 320 CSS pixels. An unexpected redirect, reported violation, or document wider than the viewport fails the run. A zero result only covers automated rules in the rendered state.

## Coverage by role

| Role | Route or state | Additional checks |
| --- | --- | --- |
| Guest | `/login`, `/register/student`, `/register/organizer`, `/verify-email`, `/events`, `/events/:id`, unknown path | Invalid registration, verification token, keyword search and removal, delayed results, empty results, detail error and retry. The retry check induced a 503 and then restored the real API. |
| Student | First-time `/student/preferences`, completed `/student/profile`, `/student/bookings`, event detail | New student completed preferences. An onboarded student requesting preferences reached the profile. On events, Escape closed the account menu and returned focus to its opener. Confirmed and cancelled outcomes were tested on the detail page. |
| Organizer | `/organizer/`, `/organizer/events`, `/organizer/events/new`, `/organizer/events/:id/edit`, `/organizer/bookings` | Analytics cards with booking activity, drafts, creation and publication, mobile drawer, open category selector, deadline calendar. Escape closed the delete-draft dialog and restored focus to its named delete button. |
| Applicant | `/organizer/pending`, `/organizer/approved`, `/organizer/status` for rejected and changes requested, `/organizer/application` for corrections | Status text, review steps, optional proof correction and permitted actions inspected. Separate applicant sessions were used. |
| Admin | `/admin/applications`, `/admin/applications/:applicationId`, `/admin/events` | Review queue, decision error and successful real write. The original baseline exposed the service-unavailable view. See the live moderation retest below. |
| Redirects | `/` and `/register` to login, `/student/dashboard` to the appropriate student destination, `/organizer/dashboard` to the organizer workspace | Route definitions inspected. Scan the destination in the intended role. |

### Live integration retest, 4 December

After PRs #52 and #53 merged, this branch integrated main `acded25` at `745c806`. The default app now connects both services. These checks used Chromium, a fresh PostgreSQL database, the real API and the ticket renderer with its system dependencies. The previously recorded Orca transcripts cover the four core journeys. The following additional interactions were keyboard tested.

1. As a student, open **My bookings** with no reservations. Reserve an online fixture with automatic registration and reload the list. Tab to **Download ticket**, press Enter and verify that a PDF downloads. Activate **Join online** and verify navigation to the event's stored HTTPS meeting URL. The test intercepted only the external meeting page.
2. As an admin, open **Event moderation** and review that event's details. Activate **Remove event**, then **Review removal** with an empty reason. The error appears and focus returns to the reason field. Type a reason and review it. Focus lands on **Back to reason**. Activate **Confirm removal**.
3. Reopen the student's list. It now reads **Event removed**. All three steps passed. Axe flagged zero rules and the document had no horizontal overflow at both 320 and 1280 CSS pixels in all five states (empty, confirmed, expanded details, confirmation, removed). PDF download was verified. The accessibility of the PDF document itself was not assessed.

## Verification results

- All 48 axe scans across 24 role/route combinations returned zero flagged rules and zero document overflow at 1280 and 320 CSS pixels. Eight additional snapshots covered opened controls, invalid registration, empty results and the detail error.
- Web ESLint, the TypeScript/Vite production build and `git diff --check` passed. Vitest reported 549 passing and nine skipped on the baseline and 563 passing and nine skipped after integration. The CI workflow runs the separate live integration job.
- `tests/s3-02-browser.mjs` passed against a second disposable PostgreSQL database, including keyboard save/publish, duplicate activation prevention, retained fields after API errors and a fresh read of the published row.

## Findings and retests

| Role and reproduction | Expected | Before | After |
| --- | --- | --- | --- |
| Any role, move between routes and focus through the header | A descriptive tab title and a way past repeated navigation | Routes shared “Younity” and had no common bypass | Route-specific titles. The keyboard-accessible skip control moves focus to the page heading or main content. Two protected routes have regression coverage. |
| Guest/student, inspect a result card and an active keyword filter | The accessible name contains the visible action or label | Card link had only the title. Chip name omitted the visible filter label. | One full-card link named “View event: [title]”. Filter removal names include the visible label and value. Retested with search and a booking. |
| Organizer, inspect the account menu, delete a draft, or open the deadline picker | Control names identify the visible text, current value and action | Names omitted visible text or the selected date/action | Account and delete names identify the target. Deadline exposes label, value, action, and expanded state. Browser and unit tests cover the interactions. |
| Admin queue and organizer calendars, draft list and dashboard, including mobile recent activity | Small text reaches 4.5:1 and keyboard focus is distinct | Examples measured at 3.83:1 for queue text, 4.31:1 for draft metadata and 2.58:1 for adjacent-month dates. Translucent editor/dashboard focus rings blended into the surface. | Darker text on the affected surfaces and solid focus outlines. Both widths rescanned, including cancelled activity on the dashboard. |
| Organizer, read a status badge using an English document voice | French phrases carry a language change | The badge inherited English | All four badges declare French. The surrounding English content keeps the document language. |
| Guest, organizer, admin, hold a data request open alongside other controls | Loading is announced and decorative motion stops | Skeleton animations could continue past five seconds | Loading text remains accessible. Discovery stops pulsing after four seconds and respects reduced motion. The organizer and admin skeletons also have finite animation counts under five seconds. |
| Pending organizer, leave the review page visible | The applicant can pause automatic updates and still check manually | Background refresh ran every 30 seconds and on return to the page | The labelled checkbox disables both triggers. Manual refresh is still available. The provider test exercises pausing and resuming. |
| Organizer, edit a saved draft, let the session expire, then save | A way to obtain more time before expiry | The default session lasts 900 seconds. The next protected write takes the user to sign-in | **Open, 2.2.1.** Reproduced with a real nine-second JWT on a disposable API. The last saved draft survives, but the unsaved edit cannot be submitted from that screen. Retest with the release authentication policy. |

## WCAG 2.1 A and AA criteria

Each row identifies the evidence used or why a criterion does not apply. Manual coverage is sampled across the routes and states above. For 1.4.4 and 1.4.12 the four representative screens were student registration, student event detail, organizer event creation and admin queue.

| Criteria | Assessment and evidence |
| --- | --- |
| 1.1.1 Non-text Content | Artwork is decorative beside the event text. Icon-only actions have names. The publication QR has an equivalent shareable text URL. Review future user-uploaded content in context. |
| 1.2.1 Audio-only and Video-only, 1.2.2 Captions, 1.2.3 Audio Description or Media Alternative, 1.2.4 Captions (Live), 1.2.5 Audio Description | Each is inapplicable to the released screens. They provide no audio-only recording, video-only presentation, prerecorded synchronized media or live synchronized media. The optional camera takes ticket input and outbound meeting links open an external service. |
| 1.3.1 Info and Relationships, 1.3.2 Meaningful Sequence, 1.3.3 Sensory Characteristics | Scanned rendered headings, labels, radio groups and tables. Orca read the application queue as a table and identified form fields. The four journeys followed reading order and used text instructions. |
| 1.3.4 Orientation, 1.3.5 Identify Input Purpose | Desktop landscape and narrow portrait views were usable without an orientation lock. Browser autocomplete tokens identify given/family name, email/username, password and national telephone inputs. |
| 1.4.1 Use of Color, 1.4.2 Audio Control, 1.4.3 Contrast (Minimum) | Booking and moderation states have text. Invalid inputs carry text errors. Audio control is inapplicable because pages do not autoplay audio. Measured contrast failures and retests are above. |
| 1.4.4 Resize Text, 1.4.5 Images of Text | Chromium browser zoom at 200% on the four screens produced no document-width overflow (521 CSS-pixel viewport). Interface labels and headings are text. Brand marks are logos. |
| 1.4.10 Reflow, 1.4.11 Non-text Contrast | Scanned at 320 CSS pixels. Tables can scroll within their own containers. Inspected interactive controls, focus indicators and visible selection cues. The solid organizer focus ring replaces a low-contrast translucent outline. |
| 1.4.12 Text Spacing, 1.4.13 Content on Hover or Focus | At 200% applied 1.5 line height, .12em letter spacing, .16em word spacing and 2em paragraph spacing. Representative pages remained within viewport width. Browser zoom and width measurements do not certify every text box. The account menu opens on activation and is dismissible with Escape. |
| 2.1.1 Keyboard, 2.1.2 No Keyboard Trap, 2.1.4 Character Key Shortcuts | Four end-to-end keyboard journeys and popup dismissals. Dates accept arrow keys and Enter. Single-key interactions found in the calendar and booking tabs are scoped to the focused widget. |
| 2.2.1 Timing Adjustable, 2.2.2 Pause, Stop, Hide | **2.2.1 is open** for authenticated sessions. See reproduction above. Verification supports requesting another email. Pending status updates can be paused, and nonessential skeleton motion stops after a short interval. |
| 2.3.1 Three Flashes or Below Threshold | Examined loading and status indicators. Fade animations use slow transitions. No strobe or rapid flashing content was found in the audited UI. |
| 2.4.1 Bypass Blocks, 2.4.2 Page Titled, 2.4.3 Focus Order, 2.4.4 Link Purpose | Skip control and route titles retested. Keyboard journeys exercised focus on error, dialog dismissal, published event heading and saved decision. Event links now include the title and action. |
| 2.4.5 Multiple Ways, 2.4.6 Headings and Labels, 2.4.7 Focus Visible | Search and browse reach public details. Role navigation and dashboard links reach workspace screens. Sequential verification and wizard steps are parts of processes. Inspected headings, labels and focus outlines during the journeys. |
| 2.5.1 Pointer Gestures, 2.5.2 Pointer Cancellation, 2.5.3 Label in Name, 2.5.4 Motion Actuation | Actions offer single-pointer or keyboard activation. Booking and decision submissions use native click/submit. Fixed the names listed above. Motion actuation is inapplicable because no action requires device or body motion. |
| 3.1.1 Language of Page, 3.1.2 Language of Parts | The root HTML declares English. French status badges now declare French. Proper names and organization names may retain their original spelling. |
| 3.2.1 On Focus, 3.2.2 On Input, 3.2.3 Consistent Navigation, 3.2.4 Consistent Identification | Tabbing did not submit the exercised forms. Confirmation or submission requires activation. Checked repeated role navigation and the shared account, filter, date and form controls. |
| 3.3.1 Error Identification, 3.3.2 Labels or Instructions, 3.3.3 Error Suggestion, 3.3.4 Error Prevention (Legal, Financial, Data) | Signup, creation and review errors identify what to correct. Admins choose a decision and have a labelled confirmation action. The draft-delete dialog can be cancelled. Booking actions can be reversed on the exercised event. |
| 4.1.1 Parsing, 4.1.2 Name, Role, Value, 4.1.3 Status Messages | W3C marks 4.1.1 obsolete in the current WCAG 2.1 text. Rendered controls were checked with axe and Orca. Confirmed/cancelled, invalid input, draft saved, publication and decision saved were observable without a pointer. |

## Release decision

The four keyboard journeys and their screen-reader outcomes have been exercised on the audited revision. Before claiming the major module, resolve the session timing finding and repeat affected checks on the final merged release. Repeat the authenticated scans for subsequent changes to either integration. Axe results alone cannot establish full conformance.
