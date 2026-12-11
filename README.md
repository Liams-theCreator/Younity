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

The team used Trello backlog/sprint cards and GitHub issues for task ownership and acceptance criteria, feature branches and pull requests for integration, and Discord for coordination. API contracts and cross-role acceptance tests supported frontend/backend integration. Historical handoffs retain decisions and ownership. Meeting frequency requires team confirmation. [Historical records](docs/archive/README.md)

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

The Prisma schema and committed migrations define the database. IDs use UUIDs, dates use timestamps, lifecycle states use enums, and relations enforce ownership. Users own organizations and student profiles. Organizations have applications and events. Events link to categories and registrations. A registration joins a student and event and can have one attendance record. Notifications belong to users. Additional tables store avatars, friendships, proof documents, image metadata and API keys. [Schema](apps/api/prisma/schema.prisma) · [Database background](docs/database-foundation.md)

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
| Notifications | Persistent inbox, read/unseen state, lifecycle delivery and real-time refresh | Said |
| File management | Event covers and organizer proof upload, replacement and deletion | Oussama |
| Public API | Five organizer-draft operations with API keys, rate limits and Swagger | Abdellah |
| Monitoring | Metrics, dashboards, database monitoring and email alerts | Abdellah |

## Modules

The subject requires at least 14 points. Major modules are worth 2 and minor modules 1. The implemented candidate modules total 19 points, subject to complete demonstration and evaluator acceptance. The evaluation guide maps each requirement to code, owners, demonstrations and remaining evidence. Accessibility is tracked separately because its audit contains an unresolved conformance limitation. [Subject mapping](docs/evaluation.md) · [Subject v21.2](docs/resources/ft-transcendence-v21.2.pdf)

| Candidate module | Points | Contributors |
| --- | --- | --- |
| Frontend and backend frameworks | 2 | All |
| Real-time WebSocket features | 2 | Said |
| API-key protected public API | 2 | Abdellah |
| ORM | 1 | All backend contributors |
| Lifecycle notification system | 1 | Said, integration contributors |
| Reusable design system | 1 | Oussama, Smail, Said |
| Advanced search | 1 | Said, Smail |
| File upload and management | 1 | Oussama |
| Two additional browsers | 1 | Smail |
| Standard user management | 2 | Oussama, authentication contributors |
| Advanced permissions | 2 | Oussama, authorization contributors |
| User activity analytics | 1 | Oussama, Smail |
| Prometheus and Grafana monitoring | 2 | Abdellah |
| **Candidate total** | **19** | |

## Individual Contributions

- **Smail** connected student preferences and onboarding, integrated discovery and booking/admin interfaces, verified organizer metrics against live bookings, and audited accessibility and three-browser workflows. Integration tests addressed divergent API/UI contracts.
- **Abdellah** implemented registration/verification and event publishing, connected live bookings and moderation, added public draft API keys and monitoring, and migrated mail delivery to SMTP providers. Public API tests cover authorization, quota and publication races.
- **Aadel** implemented organizer submission and reservation persistence, cancellation, ticket generation and admission. Event row locks, unique attendance records and transaction tests address concurrent bookings and repeated scans.
- **Oussama** implemented registration, organizer and admin interfaces, student social features, file management and shared UI improvements. Validation, upload authorization, integration tests and responsive controls support those flows.
- **Said** established authentication and runtime foundations, organizer review decisions, discovery and moderation services, notifications and real-time delivery. Decision revision checks, ownership checks and per-user socket rooms protect concurrent and private operations.

These summaries follow merged pull-request authorship and handoff records. Each member should review their attribution before the defense. [Merged pull requests](https://github.com/Liams-theCreator/Younity/pulls?q=is%3Apr+is%3Amerged)

## Resources

- [React documentation](https://react.dev/learn), [NestJS documentation](https://docs.nestjs.com/), [Prisma documentation](https://www.prisma.io/docs) and [PostgreSQL documentation](https://www.postgresql.org/docs/17/) explain the application stack.
- [Docker Compose](https://docs.docker.com/compose/), [Caddy](https://caddyserver.com/docs/), [Socket.IO](https://socket.io/docs/v4/), [Prometheus](https://prometheus.io/docs/) and [Grafana](https://grafana.com/docs/) cover runtime, delivery and monitoring.
- [WCAG 2.1](https://www.w3.org/TR/WCAG21/) and the [subject](docs/resources/ft-transcendence-v21.2.pdf) define the accessibility and evaluation requirements.
- Codex assisted with environment setup, schema/migration translation, API/frontend integration, test debugging, accessibility/browser audits, UI refinement and documentation. Team members reviewed and manually tested generated changes and remain responsible for explaining the implementation.

The [evaluation guide](docs/evaluation.md) records remaining requirements, including real Terms/Privacy pages and remaining verification gaps.
