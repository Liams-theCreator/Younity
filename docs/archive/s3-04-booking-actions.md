> Historical sprint record. For current setup and usage, see the [documentation index](../README.md).

# S3-04 student booking actions

Owner **Aadel** · Reviewer **Smail** · Branch `feat/s3-04-booking-actions`

[Backlog card](https://trello.com/c/vWm7HzqJ) · [S3-03 booking API](s3-03-student-reservations.md) · [S3-07 discovery contract](s3-07-discovery-contract.md)

## Ownership and page integration

The S3-07 contract assigns discovery, detail layout and the existing booking display to Smail. It assigns reservation and cancellation integration to Aadel. Aadel and Smail confirmed the shared-file edit.

- Aadel owns `apps/web/src/events/StudentBooking.tsx` (booking status, actions and recovery), `studentBooking.service.ts` (mutation transport and response handling), `StudentBooking.test.tsx` (behavioral checks), and this note.
- `EventDetailPage.tsx` mounts the panel in Smail’s existing eligible-student section. A refresh updates the detail snapshot used by the page and panel without remounting the panel and losing its success feedback. The public layout, account guidance and external-registration link follow the existing flow.
- GitHub PR #28 explicitly leaves reserve/cancel to S3-04. The tracked S3-03 and S3-07 branch tips are already in the checkout's history. GitHub search returned no separate S3-04 branch or implementation PR.

## API and behavior

The panel reuses the discovery service for booking and public event reads. Booking reads and writes use `AuthProvider.requestProtected` with the session cookie. `GET /api/events/:eventId/my-booking` returns 200 with `{ booking: null }` or `{ booking: { id, status } }`. A bodyless POST must return 201 with a nonempty ID and `CONFIRMED`. A bodyless DELETE must return 200 with a nonempty ID and `CANCELLED`.

The panel waits for an authoritative booking read before enabling actions. It shows unknown status and safe retry on read failure. Eligible students can reserve an open automatic event with no booking, and can cancel a confirmed booking even when the event is full if registration is open. Cancelled bookings can be reserved again while registration is open and capacity is available. External registration has no booking actions. A request guard locks actions immediately. The panel discards in-flight results on an event or account change.

A validated write updates booking status and announces success before refreshing event availability. Refresh failure has its own feedback. Known 409 messages have specific guidance and trigger booking and event reads. The client distinguishes a missing booking from an unavailable event when the 404 carries the documented message. A 401 follows the existing session-expiry path, and 403 shows account or onboarding guidance. Network failures, 5xx responses and malformed successes trigger reconciliation without automatic replay or a success announcement. A retry reads the current server state.

## Availability decision for review

For an otherwise eligible, publicly visible `AUTOMATIC` event with `startDate <= now < registrationDeadline`, discovery returns `CLOSED` because the event has started. The booking endpoint can still accept a write because it checks the non-null deadline and the action-specific booking and capacity rules. Normal organizer publication rejects a deadline after the start, so the mismatch concerns persisted data that bypassed that validation, such as direct imports or fixtures.

The smallest consistent fix, pending team approval, is to select `startDate` in the booking transaction and reject both mutations with the existing `409 Registration is closed` when `startDate <= now`. Add a database regression for an already-started event with a future deadline. The frontend continues to honor public `CLOSED`. This integration makes no backend policy change.

## Verification and handoff

- Node 22.23.2 in `apps/web`. The focused booking and discovery suites passed all 54 tests, including a route-level test for the detail mount and availability refresh with mocked HTTP. Lint and the production build passed. The full suite passed 484 tests and skipped nine existing opt-in admin live tests.
- Live HTTPS on `https://localhost:9443` in the separate `younity-s304-verification` Compose project. It used the repository's Caddy, Mailpit and API startup, an isolated PostgreSQL database and the current web source. All nine migrations were current. The normal local stack and its database were untouched.
- A new student verified through isolated Mailpit and signed in through headless Brave over HTTPS. The browser received the Secure, HttpOnly session cookie. Caddy’s certificate chain was independently validated using the exported local CA.
- Reserving the one-place automatic event showed success and changed the detail availability to Full. Reload restored Confirmed. Cancelling while Full showed success and reopened availability. A second reload restored Cancelled. The current booking flow offers rebooking when registration is open and a place is available. A direct database read confirmed the `CANCELLED` row. A closed event offered no reservation, and a duplicate API reservation returned `409 Booking already exists`.

Smail’s PR review and the backend policy decision remain pending. The 70/30 allocation is a discussion target. The original planning estimate was **1–2 engineer-days** for wiring, verification and review follow-up.

## Draft PR

**Title** — S3-04 student reservation and cancellation

**Reviewer** — Smail

Adds a student booking panel and a service that sends bodyless reservation and cancellation requests through the existing authenticated session. The panel validates the response, shows confirmation and current status, refreshes availability and reconciles uncertain outcomes through reads. Coverage includes conflicts, duplicate clicks, stale responses, access restrictions and safe retries.

Review the page mount, availability refresh and cancellation on a full event. Automated checks and the isolated HTTPS/PostgreSQL journey passed. Please confirm how the API should handle an already-started event with a future deadline.
