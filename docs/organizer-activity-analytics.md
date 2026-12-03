# Organizer activity analytics

The dashboard at `/organizer/` (also reachable from `/organizer/dashboard`) reads `GET /api/organizer/dashboard`. Use **Refresh dashboard** in **Recent booking activity** to read a fresh snapshot. This is the demo for issue #49 and the ft_transcendence §IV.3 minor module for user activity analytics and insights.

## Reproduce with PostgreSQL

From the repository root, use Docker and the Node version in `.nvmrc`. Install the API dependencies once, then run the demo as often as needed.

```sh
npm ci --prefix apps/api
bash tests/organizer-analytics-demo.sh
```

The script starts PostgreSQL 17 on a private loopback port, generates temporary credentials, applies the project migrations and seed, and runs three tests against the Nest HTTP API. It removes the database container on exit. Fixtures use unique accounts and separate signed session cookies. No existing login, installation of the web app, or running Compose stack is required.

### Booking journey

The first organizer owns one upcoming published event with automatic registration, capacity 10 and an open deadline. A verified, active student has two distinct interests. A second approved organizer owns a separate organization with no events.

| Action | Confirmed bookings | Capacity utilization | Recent booking activity |
| --- | ---: | ---: | --- |
| Read the first organizer’s dashboard | 0 | 0% | Empty |
| As the student, `POST /api/events/:id/my-booking`, then refresh as the owner | 1 | 10% | Confirmed |
| As the student, `DELETE /api/events/:id/my-booking`, then refresh as the owner | 0 | 0% | Cancelled, on the same booking |
| Read the second organizer’s dashboard after each change | 0 | — | Empty, with no upcoming events |

Two further cases exercise the boundaries. One confirmed booking each on an unlimited event, an ended event and a removed event gives **3 confirmed** and **—** utilization. With a 90-seat external event and one confirmed booking on a separate 10-seat Younity event, utilization is **10%**. The external event alone gives **—**.

## Reading the metrics

- **Active events** counts published or full events that have yet to end, including ongoing, externally registered and unlimited events. Removed events are excluded.
- **Confirmed bookings** counts currently confirmed registrations on all the organizer’s events, including ended, removed and unlimited events. Cancellation immediately drops the registration from this count.
- **Capacity utilization** divides confirmed bookings on active, capped, automatically registered events by the combined seat limit of those same events. The API rounds to one decimal place. A measurable set of seats with no bookings gives `0` and a visible 0% meter. An empty denominator gives `null` and the dashboard explains why. Younity cannot measure registrations taken off-platform.
- **Recent booking activity** shows the five most recently updated confirmed or cancelled registrations in this organization, including past and removed events. Each booking appears once with its current status. Ties sort by booking ID descending.

All reads require the signed-in organizer to be both the event creator and the owner of the approved organization. The API reads all cards in a single repeatable-read transaction.
