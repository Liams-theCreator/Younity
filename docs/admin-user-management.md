# Admin user management

Active, email-verified administrators can open **Admin → Users** and search by name or email. The results link to account details. Administrators can edit the first and last name. The page displays email, verification, role, and status for reference.

## Role transitions

| Transition | What changes |
| --- | --- |
| Student → Organizer, first application | The account becomes pending. Younity creates a pending organization record so the user can complete the existing organizer application. Approved organizer actions remain gated by the existing organization review. |
| Student → Organizer, one existing organization | The existing organization and review are reused. An approved organization restores active organizer access. Other reviews continue through their existing onboarding or status screen. |
| Organizer → Student | The account becomes an active student and gets a student profile if needed. Organizations, applications, events, bookings, and notifications are retained. Organizer actions are denied. |

Unverified or suspended accounts cannot change roles. Administrator role changes and deletion are unavailable in this workflow. Protected API requests read the stored role on every authenticated request. The browser updates its protected destination when it reloads the session, such as on a page reload or sign-in.

## Deactivation and deletion

Deactivation sets the account status to suspended and preserves linked records. Sign-in and existing sessions fail on their next authenticated request. Administrator accounts are protected from both actions. Reactivation restores student access or approved organizer access. Organizers awaiting approval return to pending. Email verification is still required for sign-in.

The confirmation describes permanent account removal. A successful request deletes the account, profile, student interests, organization follows, verification tokens, and any unsubmitted organizer draft and proof. An empty pending organization created for an organizer application can also be removed when it has no submitted application, proof, review, or linked history. Existing sessions for the deleted account fail on their next authenticated request.

If an organization, event, booking, attendance, notification, submitted application, or audit record still references the account, deletion returns HTTP 409. The database keeps the account and rolls back any setup-record cleanup in that request. Deletion does not transfer event ownership, cancel bookings, or send notifications.

## API

All routes require a verified, active administrator. Authenticated students and organizers receive HTTP 403.

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/users?q=&page=1` | Search accounts, 20 results per page |
| `GET /api/admin/users/:id` | Read account details |
| `PATCH /api/admin/users/:id` | Update `firstName` and `lastName` |
| `PATCH /api/admin/users/:id/role` | Set `role` to `STUDENT` or `ORGANIZER` |
| `PATCH /api/admin/users/:id/deactivation` | Suspend sign-in and protected access |
| `PATCH /api/admin/users/:id/reactivation` | Restore a suspended account’s access according to its role and approval |
| `DELETE /api/admin/users/:id` | Remove an eligible account and return HTTP 204 |
