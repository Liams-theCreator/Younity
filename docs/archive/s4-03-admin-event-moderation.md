> Historical sprint record. For current setup and usage, see the [documentation index](../README.md).

# S4-03 · Admin event moderation and organizer email

## Contract for the S4-05 frontend

The endpoints are protected by the existing `access_token` cookie and require
an active, verified administrator. They match the `EventModerationService`
view models in S4-05 PR #32.

### List

`GET /api/admin/events` returns an array sorted newest first:

```json
[
  {
    "id": "4483dcfc-7536-48f2-9c20-2ffc6198c0a8",
    "title": "Campus Meetup",
    "organizerName": "Campus Club",
    "startDate": "2027-02-01T12:00:00.000Z",
    "format": "IN_PERSON",
    "status": "PUBLISHED"
  }
]
```

Rows with `removedAt` set are presented with `status: "REMOVED"` regardless
of the retained event lifecycle status. This is a moderation view status, not a
new Prisma enum value.

### Detail

`GET /api/admin/events/:id` returns the summary fields plus:

```json
{
  "description": "A campus event",
  "location": "Main hall",
  "canRemove": true,
  "removalReason": null
}
```

`canRemove` is false after removal. Previously removed events remain readable
to admins, including their reason.

### Remove

`POST /api/admin/events/:id/removal` accepts a nonblank `reason` (trimmed,
maximum 1000 characters), and returns HTTP 200 with the updated detail plus
`emailDelivery: "SENT" | "FAILED"`:

```json
{
  "id": "4483dcfc-7536-48f2-9c20-2ffc6198c0a8",
  "title": "Campus Meetup",
  "organizerName": "Campus Club",
  "startDate": "2027-02-01T12:00:00.000Z",
  "format": "IN_PERSON",
  "status": "REMOVED",
  "description": "A campus event",
  "location": "Main hall",
  "canRemove": false,
  "removalReason": "This event violates Younity requirements.",
  "emailDelivery": "SENT"
}
```

The normal HTTP errors are retained: 400 for an invalid UUID or reason, 401
for a missing/invalid session, 403 for a non-admin, 404 for a missing event,
and 409 when another moderator already removed it. Email failure is not an HTTP
failure: `emailDelivery` is `FAILED`, while the persisted removal remains.

## Persistence and visibility

The S4-02 shared migration supplies `Event.removedAt`. This change adds nullable
`removalReason` and `removedById` metadata, with a foreign key to the admin user.
Removal locks the event row with `SELECT … FOR UPDATE`, re-reads state, and
writes the timestamp, actor, and reason together. It retains the event,
registrations, and attendance. The original event status stays intact; clients
derive the moderation status from `removedAt`.

Public event list/detail and student booking reads/actions exclude removed
events. Ticket and check-in eligibility already use the same `removedAt`
marker. Organizer draft writes and publishing also reject removed events. The
email is sent after the database transaction commits, so SMTP failure cannot
undo moderation.

## Integration state

The S4-02 migration from Aadel's PR #33 is now part of `main` and provides the
`removedAt` column and event-row lock contract. This branch builds on that
shared foundation and adds the moderation reason and actor metadata. S4-05 PR
#32 is also in `main`; this document records the wire contract for that
frontend integration.
