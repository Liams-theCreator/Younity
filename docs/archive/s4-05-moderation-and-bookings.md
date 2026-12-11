> Historical sprint record. For current setup and usage, see the [documentation index](../README.md).

# S4-05 · Admin event moderation and student bookings

The admin moderation handoff described below is complete. The production adapter reads `GET /api/admin/events` and `GET /api/admin/events/:id` through the protected session. After confirmation, it posts the trimmed reason to `/api/admin/events/:id/removal`. The page shows the returned removal and organizer email outcome. A conflict or uncertain write triggers a fresh detail read before another submission.

- **Admin** opens **Events** at `/admin/events`, reviews an event inline, and submits a reason after confirming removal.
- **Student** opens **My bookings** from the account menu at `/student/bookings`, downloads an eligible ticket in place, or opens an authorized online joining link.

Both routes use the existing session guard. The frontend services receive the protected request helper and an abort signal. The service interfaces describe the UI's needs and leave HTTP paths, payloads, and error mapping to adapters built against published backend contracts. When a service is unavailable, the page explains that state and makes no speculative API request.

## S3-04 integration

[PR #31](https://github.com/Liams-theCreator/Younity/pull/31) supplies reserve, cancel, and current booking actions on the event detail page through `/api/events/:eventId/my-booking`. The S4-05 branch includes those changes. Opening **My bookings** afterward reads the latest reservations through its own service. The production adapter reads `GET /api/student/bookings`, which returns `{ items: [...] }` ordered by registration time, newest first. Each row includes the booking status, event details, removal state and current action eligibility. The ticket button downloads a PDF from `GET /api/student/bookings/:bookingId/ticket`. Joining fetches `{ onlineUrl }` on demand from `GET /api/events/:eventId/my-booking/join`. Both actions recheck eligibility on the server.

## API handoffs

| Owner | What the frontend needs |
| --- | --- |
| Said · S4-03 | List moderated events with IDs, names, organizers, start dates, formats, and statuses. Read an event's details and removal eligibility. Accept a nonblank reason when removing the event and return the updated record. Share error examples for denied access, unavailable events, invalid reasons, and conflicting state. Removal persistence and organizer email stay on the server. |

## Live acceptance

1. As an admin, open **Events** and expand a row. Validate a blank reason, cancel the confirmation, then retry a failed removal with the reason preserved. Confirm a successful removal updates the visible state, hides the public event, and preserves bookings. Verify organizer email with S4-03.
2. As a student, reserve a place on an event detail page and open **My bookings** from the account menu. Confirm the new reservation appears. Download its ticket and check that the list stays open. Open the protected join link from an eligible online or hybrid row. Verify in-person, cancelled, removed, and denied cases.
3. Confirm admin and student routes respect existing session and onboarding rules. Check keyboard and mobile layouts and repeat-click protection. Record the real-service results in the PR before marking it ready for review.
