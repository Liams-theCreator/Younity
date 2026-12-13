# Subject mapping and evaluation readiness

Reference: [ft_transcendence v21.2](resources/ft-transcendence-v21.2.pdf), chapters II, III, IV and VI. This guide describes the documentation audit against main at 257a712. It is an evidence map, not an award of points or a claim that every requirement has been retested at that revision.

## Mandatory requirements before module points

| Requirement | Project evidence / remaining action |
| --- | --- |
| Team roles and individual contributions | Root README records all five developers: Smail is Product Owner, Abdellah is Project Manager and Said is Technical Lead. See Project Management for sprint planning, coordination channels and handoffs. |
| Frontend, backend and database | apps/web, apps/api and PostgreSQL with committed Prisma migrations. |
| Container startup in one command | ./run.sh; verify on a fresh machine with configured SMTP and trusted local HTTPS. |
| Secure authentication and validation | API guards, DTO validation, password hashing, secure session cookies and client validation. Demonstrate negative cases. |
| Multi-user behavior and persistence | Booking concurrency, authorization and database integration suites. Demonstrate distinct role sessions. |
| Responsive, accessible, working browser UI | Browser and accessibility reports record scope and limitations. Repeat critical workflows on the final release. |
| Meaningful accessible Terms and Privacy pages | Public /terms and /privacy pages describe the current service; registration and shared footer links open these pages. Review content alongside deployment-specific practices before release. |
| Required English README | Sections now cover setup, roles, management, stack, schema, features, modules, contributions, resources and AI usage. Team confirmation remains necessary. |
| Secret handling and HTTPS | .env template, ignored local secrets and Caddy HTTPS. Verify deployment configuration separately. |

## Candidate modules

Do not count a module solely because a library is installed. Demonstrate every criterion in the subject, including failure handling and access restrictions.

| Subject module | Points | Evidence and demonstration |
| --- | --- | --- |
| Frontend and backend frameworks (§IV.1) | 2 | React and NestJS; explain component/service structure. Do not also count their individual minor alternatives. |
| Real-time features (§IV.1) | 2 | Socket.IO delivery, authenticated user rooms and reconnect handling. Demonstrate updates in separate sessions and recovery after disconnect. |
| Public API (§IV.1) | 2 | API-key protected draft CRUD operations, documented endpoints and rate limits; see API README and public API review. |
| ORM (§IV.1) | 1 | Prisma schema, relational queries and committed migrations. |
| Notification system (§IV.1) | 1 | Persistent lifecycle notifications, inbox and delivery. Demonstrate the required create/update/delete event coverage; an open PR is not release evidence. |
| Design system (§IV.1) | 1 | Shared frontend components and styles; identify at least ten reusable components and show consistent use. |
| Advanced search (§IV.1) | 1 | Discovery filtering, sorting and pagination against the real API. |
| File upload and management (§IV.1) | 1 | Covers and proof documents; demonstrate allowed types, size validation, authorization, preview and management behavior. [Guide](file-management.md). |
| Additional browsers (§IV.2) | 1 | Actual Chrome, Firefox and Edge evidence, not three Chromium aliases. [Matrix](browser-compatibility.md). |
| Standard user management (§IV.3) | 2 | Registration/login, profile edits, avatar/default avatar, friends and presence. [Social guide](student-social.md). |
| Advanced permissions (§IV.3) | 2 | Administrative user operations, roles, restricted views and server authorization. [Guide](admin-user-management.md). |
| Activity analytics (§IV.3) | 1 | Organizer metrics driven by real booking activity, cancellation and organization isolation. [Demo](organizer-activity-analytics.md). |
| Monitoring (§IV.7) | 2 | Prometheus, exporters, Grafana, alerts and persistent monitoring storage. [Guide](monitoring.md). |
| Continuous integration (§IV.10, proposed major) | 2 | Show schema drift detection, isolated admin integration and trusted HTTPS startup for the submitted revision. [Rationale and demo](../README.md#continuous-integration). |
| **Candidate total** | **21** | 19 from listed modules plus 2 proposed. The minimum is 14 validated points and the bonus is capped at 5. |

Accessibility is not included in this total: the [audit](accessibility-audit.md) records a conformance limitation. Do not claim complete WCAG 2.1 AA until unresolved criteria have been addressed and retested. Basic accessibility remains mandatory regardless of module credit. Organization registration alone does not earn the full organization-system module, and friends/presence alone do not earn the chat/user-interaction module.

## Final demonstration

1. Record the release SHA and pass CI on that exact revision. Use equivalent fresh fixtures across browsers.
2. Start from documented prerequisites, verify SMTP and complete a new student and organizer registration.
3. Demonstrate review decisions and proof access, publication, discovery, reservation, ticket download, camera check-in and persisted attendance.
4. Demonstrate cancellation, rejected unauthorized actions, duplicate scanning, capacity/deadline behavior and notification delivery.
5. Show profiles/friends, API-key operations, analytics changes and monitoring alerts.
6. Verify legal pages, keyboard/mobile usability and each claimed module's remaining criteria against the PDF.

Keep passwords, tokens and private documents out of screenshots and submitted evidence. Each team member must be able to explain their contributions and the overall project.
