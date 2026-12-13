# Using Younity

Follow the [root installation instructions](../README.md#instructions) first. The local entry point is https://localhost:8443/events. Keep the HTTPS hostname consistent so session cookies and camera permissions work. Configure [SMTP](email-verification-fix.md) before testing new registrations.

## Accounts

Visitors can browse without signing in. Students register through the student form, verify the emailed code and complete their discovery preferences. Organizers register their organization and proof, verify their email and follow their review status. Administrators approve applications; registration does not grant administrator access.

For a disposable local demo, the explicit demo seed creates active, verified accounts and an approved organizer. It is not the normal category seed and is disabled in production.

```bash
export DEMO_ACCOUNT_PASSWORD="$(openssl rand -hex 24)"
docker compose exec -T -e DEMO_ACCOUNT_PASSWORD api npm run db:demo-accounts
printf '%s\n' "$DEMO_ACCOUNT_PASSWORD"
```

Use admin@younity.test, organizer@younity.test or student@younity.test with that password. Keep it private. If any account already exists with different credentials or state, the command rolls back; reuse its original password or use a separate disposable database. It does not reset existing accounts. Unset DEMO_ACCOUNT_PASSWORD after recording it securely. Demo accounts bypass email verification, so use new registrations to test mail delivery.

## Visitor and student

1. Open Events, choose filters and search. Recommended puts upcoming events matching student interests first. Choose Soonest first or Latest first to sort upcoming events by date instead. Keyword searches can include ended events after active results. Open an event to inspect dates, location and availability.
2. Register as a student, enter the emailed verification code and finish preferences. Sign in again to verify the saved account.
3. Use the profile menu to edit account details and discovery preferences. Friends are available from the student area.
4. Reserve an eligible event through Younity. Capacity, deadline and account eligibility are enforced by the API. External registration follows the organizer's external link instead.
5. Open My bookings at /student/bookings. Download the ticket for a confirmed eligible booking, or use the online meeting action when available. Cancellation changes reservation status after reload.
6. Review the notification inbox and mark messages read. Real-time delivery requires an active authenticated connection; persistent notifications remain available after reconnecting.

## Organizer

1. Register with organization details and proof. After verification, follow the application status rather than creating a second application.
2. If changes are requested, use the correction action, update the information/proof and resubmit. An administrator must approve before publishing privileges are available.
3. Open /organizer/events/new. Enter event details, dates, categories, cover and registration settings. Save a draft, reopen it, then complete publication requirements and publish.
4. Verify the event in public discovery and My events. Use Bookings to inspect guests and saved attendance. Refresh after actions performed in another session.
5. For an eligible in-person event, open Scan tickets and allow camera access. Scan a student's ticket displayed on another device. The first successful scan records check-in; a repeated scan preserves the original timestamp and reports that the guest is already checked in. Early scanning is allowed; the event-end cutoff and ticket eligibility checks remain enforced.
6. Open the organizer dashboard to inspect confirmed bookings, capacity utilization and recent activity. [Metric definitions and reproducible demo](organizer-activity-analytics.md).

## Administrator

Open /admin/applications. Review submitted information and uploaded proof before approving, rejecting or requesting changes. Verify the organizer sees the decision using a separate browser session. Use /admin/events for moderation and a removal reason; verify removal in public discovery and affected booking history. User management is available at /admin/users. Role and ownership checks remain server-enforced.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Verification code does not arrive | SMTP settings, sender/provider restrictions and API logs; use the resend cooldown. Never share codes or mail credentials. |
| Demo seed rejects existing accounts | Existing credentials/state differ; the seed intentionally does not overwrite them. |
| Camera unavailable | Trusted HTTPS, browser permission, camera availability and OS permissions. |
| Session ends | Sign in again; the default session lifetime is 1800 seconds. |
| Events fail to load | API/database health and migrations; inspect docker compose logs api db before resetting data. |
| Changes are not visible | Refresh the relevant view and confirm the running branch and containers match. |

Use docker compose stop to stop without deleting data. Full cleanup is destructive; see the root README before using ./clean.
