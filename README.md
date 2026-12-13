*This project has been created as part of the 42 curriculum by imellali, asyani, aaferyad, oait-h-m and sboukiou.*

# Younity

## Description

Younity connects Moroccan university students with campus events. Visitors discover events, students reserve places and download tickets, organizers publish events and check in guests, and administrators review organizations and moderate events.

## Instructions

Install Git, Docker Engine, Docker Compose 2.32 or newer, and OpenSSL. Docker must be running. The local stack uses ports 8443, 8080 and 5432. Host-side development uses Node 22.23.2 from .nvmrc.

    git clone https://github.com/Liams-theCreator/Younity.git
    cd Younity
    ./run.sh

The first run creates a private .env with generated database, JWT, verification-code and monitoring secrets. The API applies migrations and seeds categories. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and MAIL_FROM in .env to receive registration codes. Set CORS_ORIGINS=https://localhost:8443,http://localhost:5173 and retain FRONTEND_ORIGIN=https://localhost:8443. Restart with ./run.sh after editing configuration. The SMTP guide explains Gmail App Passwords and Resend setup. [Email configuration](docs/email-verification-fix.md)

Open https://localhost:8443/events. Trust the exported local certificate before testing sessions, uploads and camera access. On Ubuntu/Debian:

    sudo install -m 0644 .local/certs/root.crt /usr/local/share/ca-certificates/younity-caddy.crt
    sudo update-ca-certificates

Restart the browser and import the certificate into its certificate store if required. Use HTTPS for browser and external API requests. Caddy forwards traffic to the internal services.

| Command | Purpose |
| --- | --- |
| ./run.sh | Build and start in the background |
| ./run.sh --watch | Start with source watching |
| docker compose logs -f | Follow service logs |
| docker compose stop | Stop services and retain data |
| ./run.sh --down | Stop and remove containers, retaining volumes |
| ./run.sh --monitoring | Start the application and monitoring stack |
| ./clean --keep-data | Clean generated local artifacts while preserving persistent data |
| ./clean | Reset local data, certificates, containers and generated artifacts |

A full cleanup deletes the local database and certificates. Review ./clean --help before running it. Existing database volumes require their original credentials.

See the [usage guide](docs/usage.md) for demo accounts and complete workflows, the [development guide](docs/development.md) for tests, and the [monitoring guide](docs/monitoring.md) for dashboards and alerts.

## Team Information

All five members contributed development work. The table records responsibilities supported by merged pull requests. Smail confirmed the team roles: Abdellah is Project Manager, Smail is Product Owner, and Said is Technical Lead.

| Member | Role and responsibilities |
| --- | --- |
| Ismail Mellali (imellali, GitHub Liams-theCreator) | Product Owner and developer. Onboarding and discovery integration, student bookings/admin moderation UI, analytics verification, accessibility and browser audits, registration polish |
| Abdellah (asyani, GitHub Abdellahsyani) | Project Manager and developer. Registration and verification APIs, SMTP, event publishing, public API keys, monitoring and live integration |
| Aadel Aferyad (aaferyad, GitHub AadelAferyad) | Developer. Organizer drafts/submission, reservations and cancellation, ticket PDFs and check-in |
| Oussama Ait H'mad (oait-h-m) | Developer. Registration UI, organizer workspace, admin review and user management, uploads, student profiles/friends and UI refinement |
| Said Boukioud (sboukiou) | Technical Lead and developer. Authentication foundation, application decisions, discovery, event moderation, lifecycle notifications and WebSocket delivery |

## Project Management

We split the backlog into sprint cards in Trello. Each card identified an owner, dependencies and acceptance checks. The Product Owner set priorities, the Project Manager coordinated handoffs, and the Technical Lead guided API decisions. The team used Discord to discuss blockers and agree on shared behavior before changing the frontend and API.

Feature branches and pull requests kept changes reviewable. GitHub issues tracked final checks across roles, including booking a seat as a student and validating the ticket as an organizer. See the [handoff records](docs/archive/README.md) and [release checklist](https://github.com/Liams-theCreator/Younity/issues/94).

## Technical Stack

| Layer | Choice and purpose |
| --- | --- |
| Frontend | React 19, TypeScript, React Router and Vite for typed components and routed role-based screens |
| Styling | Tailwind CSS 4, CSS modules and shared components for responsive UI |
| API | NestJS with validation DTOs, role guards and Swagger for structured services and documented endpoints |
| Database | PostgreSQL 17 for relational integrity, transactions and concurrent booking locks |
| ORM | Prisma 7 for typed queries and versioned migrations |
| Authentication | Argon2id passwords and JWT sessions in Secure, HttpOnly cookies |
| Real time | Socket.IO user rooms and notification refresh/reconnect handling |
| Tickets | Pango/Cairo PDF rendering and QR decoding in the organizer camera flow |
| Runtime | Docker Compose and Caddy HTTPS |
| Operations | Prometheus, Grafana and Alertmanager |
| Tests | Vitest, Testing Library, PostgreSQL integration tests and browser automation |

### API error responses

Malformed JSON uses the standard bad-request fields `statusCode` (400), `error` (`Bad Request`), and `message` (`Malformed JSON`). DTO validation uses the same fields with a `message` array so forms can map validation messages to fields. Business errors retain their endpoint-specific payloads, including `code` where defined. Authentication and authorization clients should use the HTTP status and any business code returned by the endpoint.

## Database Schema

The Prisma schema and committed migrations define the database. IDs use UUIDs, dates use timestamps, lifecycle states use enums, and relations enforce ownership. Users own organizations and student profiles. Organizations have applications and events. Events link to categories and registrations. A registration joins a student and event and can have one attendance record. Notifications belong to users. The [Prisma schema](apps/api/prisma/schema.prisma) defines the fields and constraints. For example, `Event.startDate` is a timestamp and `capacity` is a nullable integer. A friendship stays pending until `acceptedAt` receives a timestamp. Each attendance record stores `checkedInAt` with a time zone. Organizer API keys are identified by a unique 64-character hash. [Database background](docs/database-foundation.md)

| Relation | Cardinality and purpose |
| --- | --- |
| User → StudentProfile | One optional profile per user |
| User → Organization → Event | Organizer ownership and event publication |
| Organization → OrganizationApplication | Submission and review history |
| User + Event → EventRegistration | Student reservation and status |
| EventRegistration → Attendance | At most one check-in per booking |
| Event + Category → EventCategory | Many-to-many event classification |
| User → Notification | Recipient-owned persistent inbox |
| User + User → StudentFriendship | Unique student pair, requester and acceptance timestamp |

## Features List

| Feature | Implemented behavior | Contributors |
| --- | --- | --- |
| Accounts and onboarding | Registration, emailed verification codes, sign-in, role-based routing, preferences and organizer review | All five members |
| Discovery | Public event list/details, filters, ordering and pagination | Said, Smail |
| Organizer workspace | Drafts, publishing, event controls, guest list and activity metrics | Abdellah, Oussama, Smail |
| Reservations and admission | Capacity/deadline checks, cancellation, PDF tickets, online joining, QR check-in and saved attendance | Aadel, Abdellah, Oussama, Smail |
| Administration | Organization decisions, proof review, event removal and user/role management | Said, Oussama, Smail, Abdellah |
| Student social features | Profiles, avatars, friend requests, acceptance and presence | Oussama |
| Notifications | Persistent inbox, unread counts, event updates, friend requests and acceptance alerts | Said, Smail |
| File management | Event covers and organizer proof upload, replacement and deletion | Oussama |
| Public API | Five organizer-draft operations with API keys, rate limits and Swagger | Abdellah |
| Monitoring | Metrics, dashboards, database monitoring and email alerts | Abdellah |

## Modules

The [subject](docs/resources/ft-transcendence-v21.2.pdf) requires 14 validated points. The listed modules account for 19 candidate points. We propose continuous integration as a custom major under §IV.10, bringing the total to **21 candidate points** (7 majors × 2 + 7 minors × 1). Evaluators decide whether the custom module qualifies. The bonus remains capped at five points and requires full mandatory compliance. Accessibility is tracked separately and excluded from this total. See the [demonstration guide](docs/evaluation.md).

| Candidate module | Points | Contributors | Purpose and implementation |
| --- | ---: | --- | --- |
| Frontend and backend frameworks | 2 | All | React handles role-specific screens while NestJS guards and validates shared API operations. |
| Real-time WebSocket features | 2 | Said | Socket.IO delivers inbox changes to the intended user without a page refresh. |
| API-key protected public API | 2 | Abdellah | Organizers can automate draft management through five rate-limited endpoints without granting publishing access. |
| ORM | 1 | All backend contributors | Prisma migrations keep PostgreSQL constraints and typed application queries in sync. |
| Lifecycle notification system | 1 | Said, Smail | The inbox preserves booking, event and friendship updates for users who were offline. |
| Reusable design system | 1 | Oussama, Smail, Said | Shared form controls, icons, color tokens and CSS modules keep registration and dashboards consistent. |
| Advanced search | 1 | Said, Smail | Students can combine filters, sort upcoming events and page through results without losing their search. |
| File upload and management | 1 | Oussama | Organizers can preview and replace files while access checks protect private application proofs. |
| Two additional browsers | 1 | Smail | Chrome, Firefox and Edge journeys check that browser differences do not interrupt registration, booking or ticket downloads. |
| Standard user management | 2 | Oussama, authentication contributors | Profiles, avatars, friendships and presence help students recognize and connect with classmates. |
| Advanced permissions | 2 | Oussama, authorization contributors | Role guards and ownership checks separate student bookings, organizer tools and administrative review. |
| User activity analytics | 1 | Oussama, Smail | Booking totals, utilization and recent activity help organizers track demand and cancellations. |
| Prometheus and Grafana monitoring | 2 | Abdellah | Prometheus scrapes API and database metrics. Grafana displays them and Alertmanager reports outages and recovery. |
| [Continuous integration](#continuous-integration) | 2 proposed | Said, Oussama, Smail, Abdellah, Aadel | Verify migrations, cross-service behavior and HTTPS startup on each push and pull request. |
| **Candidate total** | **21** | | |

### Continuous integration

**Custom major proposal · §IV.10 · 2 points**

**Why we chose it.** Five developers changed the web client, API, database and startup scripts in parallel. A change to organizer approval can look correct on screen while leaving the organizer unable to publish. We wanted reviewers to see whether the same revision works across those boundaries before merging.

**Technical challenges and implementation.** The [GitHub Actions workflow](.github/workflows/ci.yml) runs three jobs on pushes and pull requests.

| Job | What it verifies |
| --- | --- |
| API | Apply migrations to an isolated PostgreSQL database, seed it and compare the resulting schema with Prisma. A difference fails the job. Run API tests and build the server. For a separate compatibility check, [prepare a pinned review backend](apps/api/scripts/prepare-admin-backend.mjs) and [exercise the admin screens](apps/api/scripts/admin-integration.mjs) against it. The job collects the integration log and persistence results in the `admin-review-acceptance` artifact. |
| Web | Install locked dependencies, lint, run component tests and build the production client to catch interface and packaging regressions. |
| Startup | Launch the application with [isolated Compose settings](tests/compose.startup.yml), discover the assigned HTTPS port and trust the generated Caddy certificate. Check the UI, API health and OpenAPI document, then run [registration and session checks](tests/auth-journeys.mjs) and verify database migrations. |

**Value to Younity.** The team can distinguish a missing migration from a broken UI or a startup failure. For example, the HTTPS checks verify that a pending organizer cannot access approved-organizer endpoints and that logout clears the session cookie. Reviewers can trace a failure to a specific commit and job.

**Why we propose a major.** The technical work combines database reconstruction and drift detection, testing against a second backend revision, and orchestration of a running HTTPS stack with isolated mail delivery and failure diagnostics. The claim covers the integration tooling itself. Browser compatibility and production monitoring have separate demonstrations.

**How to demonstrate it.** Open [CI runs](https://github.com/Liams-theCreator/Younity/actions/workflows/ci.yml) for the submitted commit. Show the schema comparison, the admin integration results and the HTTPS startup log. Explain how a schema change without a migration would fail the comparison. [Example passing run](https://github.com/Liams-theCreator/Younity/actions/runs/49154016558) for commit `81cc6e2` includes all three jobs.

## Individual Contributions

- **Smail** connected student preferences and onboarding, integrated discovery and booking/admin interfaces, verified organizer metrics against live bookings, and audited accessibility and three-browser workflows. Integration tests addressed divergent API/UI contracts.
- **Abdellah** implemented registration/verification and event publishing, connected live bookings and moderation, added public draft API keys and monitoring, and migrated mail delivery to SMTP providers. Public API tests cover authorization, quota and publication races.
- **Aadel** implemented organizer submission and reservation persistence, cancellation, ticket generation and admission. Event row locks, unique attendance records and transaction tests address concurrent bookings and repeated scans.
- **Oussama** implemented registration, organizer and admin interfaces, student social features, file management and shared UI improvements. Validation, upload authorization, integration tests and responsive controls support those flows.
- **Said** established authentication and runtime foundations, organizer review decisions, discovery and moderation services, notifications and real-time delivery. Decision revision checks, ownership checks and per-user socket rooms protect concurrent and private operations.

These summaries follow merged pull-request authorship and handoff records. [Merged pull requests](https://github.com/Liams-theCreator/Younity/pulls?q=is%3Apr+is%3Amerged)

## Resources

- [React documentation](https://react.dev/learn), [NestJS documentation](https://docs.nestjs.com/), [Prisma documentation](https://www.prisma.io/docs) and [PostgreSQL documentation](https://www.postgresql.org/docs/17/) explain the application stack.
- [Docker Compose](https://docs.docker.com/compose/), [Caddy](https://caddyserver.com/docs/), [Socket.IO](https://socket.io/docs/v4/), [Prometheus](https://prometheus.io/docs/) and [Grafana](https://grafana.com/docs/) cover runtime, delivery and monitoring.
- [WCAG 2.1](https://www.w3.org/TR/WCAG21/) and the [subject](docs/resources/ft-transcendence-v21.2.pdf) define the accessibility and evaluation requirements.
- Codex assisted with environment setup, schema/migration translation, API/frontend integration, test debugging, accessibility/browser audits, UI refinement and documentation. Team members reviewed and manually tested generated changes and remain responsible for explaining the implementation.

The [evaluation guide](docs/evaluation.md) records remaining requirements, including remaining accessibility and verification gaps.
