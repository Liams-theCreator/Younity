# Younity frontend

React, TypeScript and Vite application. Use the [root setup guide](../../README.md#instructions) for the integrated HTTPS stack and [usage guide](../../docs/usage.md) for role workflows.

## Development

```bash
npm ci --prefix apps/web
npm --prefix apps/web run dev
npm --prefix apps/web run lint
npm --prefix apps/web test
npm --prefix apps/web run build
```

Run from the repository root. Direct Vite development still needs the API and correct proxy/session configuration; ./run.sh --watch is the supported integrated path. The production build includes TypeScript checking.

## Navigation

| Area | Routes |
| --- | --- |
| Public | /events, event details, /login |
| Registration | /register/student, /register/organizer, /verify-email |
| Student | /student/preferences, /student/profile, /student/friends, /student/bookings |
| Organizer | /organizer/, /organizer/events, /organizer/events/new, /organizer/bookings, application and status routes |
| Admin | /admin/applications, /admin/events, /admin/users |

The root route opens event discovery. Route guards select permitted destinations, while the API remains responsible for authorization. Registration and subsequent profile editing are distinct flows.

Pages live in src/pages; shared UI and forms live in src/components. Reuse the existing styles, inputs and API contracts before introducing alternatives. Preserve keyboard access, field associations, responsive layouts and error/loading states. Notifications use the existing authenticated real-time connection and persistent inbox.

See [development checks](../../docs/development.md), [browser evidence](../../docs/browser-compatibility.md) and [accessibility audit](../../docs/accessibility-audit.md). The old cumulative AUTH/sprint README is retained as a [historical record](../../docs/archive/frontend-handoffs.md), not current implementation guidance.
