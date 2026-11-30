# S4-02 · Ticket downloads and organizer check-in

## Ready-to-send update for Said

> I added `20261130000000_add_ticket_attendance` and registered `TicketsModule` in `AppModule`. Attendance has one row per booking, with `checkedInById` and `checkedInAt`. For the S4-03 moderation API that S4-05 consumes, set the nullable `Event.removedAt` (`events.removed_at`) inside the same transaction that locks the event row with `SELECT … FOR UPDATE`. Lock before reading mutable state or writing. Downloads and scans reject the marker with `EVENT_REMOVED`. Under your delegation I chose an inclusive opening 60 minutes before start and an exclusive cutoff at end for first check-ins. Eligible repeats return the original attendance after close. The S4-03 removal writer and discovery filtering are pending with you. I own the student bookings list API, and S4-05 tracks the frontend adapters. The ticket tests use a database writer with this lock protocol. We'll need endpoint acceptance once your writer is available.

## Eligibility and timing

These are **Aadel’s initial product decisions under Said’s delegation**. The earlier S4-02 proposal had no check-in time window. The rule below supersedes that proposal. The existing public discovery visibility window and booking mutation deadline retain their own behavior.

| Operation | Requirements |
| --- | --- |
| Download | Existing verified, active student session and completed student onboarding. The student owns the current CONFIRMED booking. The AUTOMATIC event is PUBLISHED or FULL and has no removal timestamp. IN_PERSON, HYBRID and ONLINE are supported. Registration closure and elapsed event time have no effect. |
| First scan | Existing eligible organizer session. The caller created the event and owns its approved organization. The signed ticket matches the requested event and its current CONFIRMED booking. The AUTOMATIC event is PUBLISHED or FULL, has no removal timestamp and is IN_PERSON or HYBRID. Server time sampled after acquiring the event lock must satisfy `startDate - 60 minutes <= now < endDate`. |
| Repeat scan | The same organizer, ticket, booking and event eligibility checks run. If attendance exists, return its original ID and time with `ALREADY_CHECKED_IN`, including after the window closes. The original actor remains stored. Cancellation or removal still rejects the scan. |

The QR is an opaque versioned HMAC-authenticated booking/event credential. It carries no name, email, joining URL, or session cookie. The signing key is derived from `JWT_SECRET` with a ticket-specific HKDF purpose. Use the same secret across API replicas. After secret rotation, eligible students can download replacement tickets.

## Smail · Download example

`GET /api/student/bookings/:bookingId/ticket` takes the booking UUID and the existing `access_token` session cookie. On success the API sends a binary PDF with `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="younity-ticket-<booking-uuid>.pdf"`, `Cache-Control: private, no-store`, and `Access-Control-Expose-Headers: Content-Disposition`. For browser requests, include credentials, branch on HTTP status, then use the blob and filename on success or parse the JSON error.

```bash
curl --fail-with-body --silent --show-error \
  --cookie "$STUDENT_COOKIE_JAR" --dump-header ticket.headers \
  --output ticket.pdf "$API_BASE/api/student/bookings/$BOOKING_ID/ticket"
```

The PDF contains title, organization, attendee, format, UTC start/end and booking reference. IN_PERSON and HYBRID include an admission QR and show the location when supplied. ONLINE provides event information only.

## Oussama · Scan example

`POST /api/organizer/events/:eventId/check-ins` takes the organizer’s existing cookie and `{"ticketToken":"<exact scanner output>"}`. Keep the QR value in memory in the browser and out of logs.

```bash
# TICKET_BODY is a private file containing the scan JSON shown above.
curl --silent --show-error --include --cookie "$ORGANIZER_COOKIE_JAR" \
  -H 'Content-Type: application/json' --data-binary "@$TICKET_BODY" \
  "$API_BASE/api/organizer/events/$EVENT_ID/check-ins"
```

A first scan returns HTTP 200.

```json
{
  "result": "CHECKED_IN",
  "attendance": {
    "id": "ea1727bd-62df-4079-b56d-abec438b30f9",
    "bookingId": "d51bd465-9138-4be2-9633-5cdc27efc64a",
    "eventId": "4483dcfc-7536-48f2-9c20-2ffc6198c0a8",
    "checkedInAt": "2027-01-10T10:00:00.000Z"
  }
}
```

A valid repeat returns HTTP 200 with `result: "ALREADY_CHECKED_IN"` and the same `attendance` object. Use the attendance ID and timestamp returned by the server.

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | Existing validation response | Malformed UUID or invalid scan DTO |
| 400 | `INVALID_TICKET` | Malformed or tampered credential, unknown booking behind the QR, or wrong event |
| 401 | Existing session response | Missing or invalid session |
| 403 | Existing guard response / `STUDENT_INELIGIBLE` | Account, role or onboarding prevents access |
| 404 | `BOOKING_NOT_FOUND` / `EVENT_NOT_FOUND` | Booking/event missing or outside caller ownership |
| 409 | `BOOKING_CANCELLED` / `BOOKING_NOT_CONFIRMED` | Current booking is cancelled, pending or rejected |
| 409 | `EVENT_REMOVED` / `EVENT_INELIGIBLE` | Moderation marker, external registration or event status prevents admission or download |
| 409 | `CHECK_IN_UNAVAILABLE` | ONLINE does not support check-in |
| 409 | `CHECK_IN_NOT_OPEN` / `CHECK_IN_CLOSED` | First scan fell outside the admission window |
| 500 | `TICKET_RENDER_FAILED` | Renderer failed or encountered unsupported text |
| 503 | `TICKET_RENDER_BUSY` | All render slots are in use. A retry can succeed. |

```json
{"code":"CHECK_IN_NOT_OPEN","message":"Check-in opens 60 minutes before the event starts."}
```

```json
{"code":"EVENT_REMOVED","message":"This event was removed."}
```

## Schema and removal writer

The additive [migration](../apps/api/prisma/migrations/20261130000000_add_ticket_attendance/migration.sql) adds `events.removed_at TIMESTAMPTZ(6) NULL`, a new `attendances` table, and a unique index on `booking_id`. The required UUID foreign keys reference `event_registrations.id` and `users.id` with NO ACTION. Prisma reverse relations are `EventRegistration.attendance` and `User.recordedAttendances`. The event is reached through the booking. Raw inserts supply a Node-generated UUID explicitly and use the database’s `CURRENT_TIMESTAMP` default for `checked_in_at`. That timestamp is the PostgreSQL transaction timestamp. The separate check-in eligibility clock is sampled after locking.

Said’s moderation writer must do the following in one transaction.

1. Lock the target event row by ID using a parameterized `SELECT id FROM events WHERE id = $1::uuid FOR UPDATE`.
2. Re-read event state and validate the removal under the lock.
3. Update `Event.removedAt` to the removal timestamp and apply any related writes before committing. Keep the event, booking and attendance rows for history.

Booking cancellation, download eligibility and check-in acquire the same row lock. A scan committed first stays recorded when a later writer cancels or removes. A cancellation or removal committed first prevents check-in. Attendance uses `ON CONFLICT (booking_id) DO NOTHING` as a database backstop. Repeats return the existing record after authorization and eligibility checks. The PDF is rendered once download eligibility is decided and the transaction has released the lock.

Pending discovery and list integration is split across the existing workstreams.

- **Said · S4-03 moderation and S3-05/S3-06 discovery API.** Implement the moderation writer and add `removedAt: null` to discovery’s shared `publicEvents` predicate in `events.service.ts` so search, counts, groupings and detail agree. [Discovery ownership](s3-07-discovery-contract.md) · [S4-05 API handoffs](https://github.com/Liams-theCreator/Younity/blob/4de6b019e439cab2a64cd321894236c0074557b6/docs/s4-05-moderation-and-bookings.md#api-handoffs)
- **Aadel · student booking reads and list API.** Align public event booking access in `bookings.service.ts` with the removal marker. The separate student bookings list API must expose removal state, preserve booking history and mark unavailable actions. [Booking ownership](s3-03-student-reservations.md) · [S4-05 API handoffs](https://github.com/Liams-theCreator/Younity/blob/4de6b019e439cab2a64cd321894236c0074557b6/docs/s4-05-moderation-and-bookings.md#api-handoffs)
- **S4-05 frontend · PR #32.** Wire the admin moderation and student bookings screens to the real adapters. The organizer workspace and dashboard are additional consumers to coordinate with their maintainers. [S4-05 frontend PR](https://github.com/Liams-theCreator/Younity/pull/32)

## PDF renderer

Pango shapes and wraps text using Cairo to write the PDF and draw the physical ticket’s vector QR with a quiet zone. Fontconfig loads the two bundled fonts from `apps/api/scripts/ticket-renderer/fonts`. Their SIL Open Font License notices ship next to the font files. The renderer uses local assets and runs without network access. It accepts structured JSON over stdin and streams PDF bytes to stdout. The API caps input at 32 KiB, subprocess output at 2 MiB, concurrent renders at four per API process, and each helper at five seconds. Timeouts terminate the child. Unsupported glyphs fail the request with `TICKET_RENDER_FAILED`. Coverage is limited to the bundled fonts.

The Dockerfile already installs the runtime packages. On Debian or Ubuntu hosts, install these packages before running the API or its tests. Poppler is used by tests to rasterize PDFs and is unnecessary in the API runtime image.

```bash
sudo apt-get install --no-install-recommends python3-gi-cairo gir1.2-pango-1.0 poppler-utils
```

Visual inspection of rasterized prototype pages at 110 dpi showed Arabic joining, positioned diacritics in `مُحَمَّد بن علي`, French accents, coherent Arabic/Latin runs with parentheses and digits, and wrapped long fields across two pages. Both Noto fonts were embedded as subsets with Unicode maps. Both physical PDFs decoded to the exact sample token and ONLINE had no decodable QR. Poppler text extraction preserved French and recovered Arabic glyphs, but introduced direction markers, spaces inside words and detached vowel marks. Exact Arabic search, copying and logical-order extraction remain limited.

The same checks passed using the integrated renderer in the rebuilt project API image with networking disabled. The three Node-to-PDF sample timings were 838 ms for IN_PERSON, 258 ms for HYBRID and 381 ms for ONLINE. The physical outputs were about 27 KB each and the ONLINE output was about 14 KB.

The Bookworm prototype used Pango 1.50.12 and Cairo 1.16.0. It ran inside an API-derived image with networking disabled. Three cold helper renders took 296–367 ms and peaked at roughly 27 MiB RSS apiece. This measures each helper including startup, excluding Docker startup and the API. Adding the Debian renderer packages to the prior API image installed approximately 54 MB of dependencies. The bundled fonts add about 2.8 MB. Font inputs are identifiable by SHA-256.

| Font | SHA-256 |
| --- | --- |
| Noto Sans | `bfb7bb691513f12e734dc346c03a03f784912432d7e3fa8e56efcf906fe86b3d` |
| Noto Sans Arabic | `63111b5b2e074dd48cc67692e0a2726d86ee94c1c37fe8598257b7b4e87e869e` |

## Verification

The fetched references were main `6a3a757`, S4-01 `8c331ff`, and S4-05 `4de6b01`. No overlapping migration or moderation API was present. The S4-05 changes at that tip were web-side.

Use Node `v22.23.2` and run from `apps/api`. Use an isolated PostgreSQL database ending in `_test` for both database URLs. Set `NODE_ENV=test`, `CORS_ORIGINS=https://localhost,http://localhost:5173` and `FRONTEND_ORIGIN=https://localhost:8443` for the HTTP suite.

```bash
npm ci
npm run prisma:validate
npm run prisma:generate
npm run db:setup
npm run db:status
npx prisma migrate diff --config ./prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code
npm test -- ticket.spec.ts
npm test
npm run test:e2e -- tickets.e2e-spec.ts
npm run test:e2e
npm run lint
npm run build
```

Prisma validation and generation passed, all ten migrations applied, and the PostgreSQL 17 schema diff was empty. Five focused tests and 277 API unit/controller tests passed. API lint and build passed. The Docker image built successfully with its pinned Node runtime and a clean `npm ci`.

All 18 ticket HTTP tests passed through `AppModule`, the real session guards and PostgreSQL. This includes all 13 formerly blocked tests and three new window cases. The IN_PERSON and HYBRID tests decoded the actual downloaded PDF before scanning, and the ONLINE download had no QR. Eight concurrent scans yielded one new attendance and seven repeats with the same ID and timestamp. The database retained the original organizer and timestamp. The suite exercised the real booking cancellation route, removal under the shared lock, and post-mutation rejection on both ticket endpoints. It also checked the millisecond before opening, exact opening, exact end, one millisecond after end and a valid repeat after end. The complete API e2e run passed 207 tests with one optional SMTP test skipped.

Acceptance through the real moderation endpoint is pending. Removal tests use a transaction against PostgreSQL with the documented event lock and test both HTTP ticket endpoints against the resulting state. CI and Said’s review remain pending.

## Draft PR description for Said

**S4-02 · Download student tickets and record organizer QR check-ins**

- Serve authenticated PDFs for eligible confirmed bookings. Only physical formats include an admission QR. Pango/Cairo renders mixed Arabic and French with bundled Noto fonts.
- Add an additive attendance/removal migration and register the ticket module. Lock the event before evaluating a scan, record at most one attendance per booking, and preserve the original record on eligible repeats.
- First check-ins open 60 minutes before the event and close at its end. Cancellation and moderation removal prevent further scans, including repeats.
- Verify the schema, PDF output and ticket flows against isolated PostgreSQL. Acceptance through Said’s S4-03 moderation endpoint, Said’s discovery filtering, Aadel’s student list API and the S4-05 frontend adapters remain pending. See this handoff for the writer contract and test evidence.
