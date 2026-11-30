# S4-05 · Admin event moderation and student bookings

- **Admin** opens **Events** at `/admin/events`, reviews an event inline, and submits a reason after confirming removal.
- **Student** opens **My bookings** from the account menu at `/student/bookings`, downloads an eligible ticket in place, or opens an authorized online joining link.

Both routes use the existing session guard. The frontend services receive the protected request helper and an abort signal. The service interfaces describe the UI's needs and leave HTTP paths, payloads, and error mapping to adapters built against published backend contracts. When a service is unavailable, the page explains that state and makes no speculative API request.

## API handoffs

| Owner | What the frontend needs |
| --- | --- |
| Said · S4-03 | List moderated events with IDs, names, organizers, start dates, formats, and statuses. Read an event's details and removal eligibility. Accept a nonblank reason when removing the event and return the updated record. Share error examples for denied access, unavailable events, invalid reasons, and conflicting state. Removal persistence and organizer email stay on the server. |
| Aadel · S4-02 and student bookings list | Read the signed-in student's reservations with booking and event IDs, event title, organizer, start date, format, booking status, removal state, and ticket and joining eligibility. Include cancellation and removal information so the list can explain why actions are unavailable. Provide the download identifier, file response, media type, filename convention, and errors. The existing per-event booking read cannot supply the list. |
| Abdellah · S4-01 | Retrieve the joining URL on demand for the student's own eligible, confirmed online or hybrid booking. Share the identifier, URL shape, and errors for denied or expired access. Keep the link out of list and discovery responses. |

Once these contracts are published, add the real API adapters and supply them to `App`. Keep request and response parsing in the adapters. Keep mock data inside tests or an isolated local preview.

## Live acceptance

1. As an admin, open **Events** and expand a row. Validate a blank reason, cancel the confirmation, then retry a failed removal with the reason preserved. Confirm a successful removal updates the visible state, hides the public event, and preserves bookings. Verify organizer email with S4-03.
2. As a student, open **My bookings**. Download a confirmed ticket and check that the list stays open. Open the protected join link from an eligible online or hybrid row. Verify in-person, cancelled, removed, and denied cases.
3. Confirm admin and student routes respect existing session and onboarding rules. Check keyboard and mobile layouts and repeat-click protection. Record the real-service results in the PR before marking it ready for review.
