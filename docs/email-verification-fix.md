# Registration codes and Resend

From the repository root, copy `.env.example` to `.env` for a fresh checkout and fill in the database and application settings in the [README](../README.md). For an existing checkout, add the email settings to your current `.env` and keep its database and JWT credentials.

| Variable | Local value |
| --- | --- |
| `SMTP_HOST` | `smtp.resend.com` |
| `SMTP_PORT` | `587` |
| `SMTP_PASSWORD` | A Resend API key with **Sending access**, scoped to your sending domain when available. The API uses SMTP username `resend` and requires STARTTLS. Compose also mounts this key for Alertmanager at `/run/secrets/alert_smtp_password`. |
| `MAIL_FROM` | A sender on your verified Resend domain, for example `"Younity <no-reply@your-domain.example>"`. |
| `EMAIL_VERIFICATION_CODE_SECRET` | A dedicated random backend secret. Generate it with `openssl rand -hex 32`, or let `./run.sh` generate it for a missing value or the template placeholder. Use the same value across API replicas. |
| `ALERT_EMAIL_FROM` | A plain sender address on your verified Resend domain, for example `monitoring@your-domain.example`. Required with monitoring. |
| `ALERT_EMAIL_TO` | The real inbox that should receive firing and resolved alerts. Required with monitoring. |

Keep the real key and code secret in the ignored root `.env` with file permissions `0600`. For host-side API development, set the API variables in the ignored `apps/api/.env`. Keep these values out of frontend variables and shared logs. Use `docker compose config --quiet` to validate Compose without printing resolved values.

For a test using Resend's shared sender `onboarding@resend.dev`, register with the email address associated with your Resend account and point `ALERT_EMAIL_TO` to that same inbox. Use your own verified domain to send to students, organizers, and alert recipients at other addresses. [Resend SMTP settings](https://resend.com/migrate/postmark#send-email-via-smtp) · [Resend test sender limits](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

## Test in your inbox

If you ran the previous local email stack, run `./run.sh --down` once before starting the updated stack to remove its old containers.

1. Start Younity with `./run.sh`, open `https://localhost:8443`, and register as a student or organizer using an inbox you can check.
2. On **Enter verification code**, enter all six digits from the email, including any leading zeroes. Confirm that the original registration browser continues to student onboarding or the organizer's submitted application. Use separate inbox addresses to test both roles, or use separate disposable databases if you are testing with the shared sender.
3. To check resend, leave a registration pending for one minute, click **Resend code**, and confirm that the old code is rejected and the new code works. Each code expires after ten minutes and permits five incorrect attempts. Existing pending users can open `/verify-email` and request a code using their registered address.
4. For alerts, use `./run.sh --monitoring` and follow the [outage test](monitoring.md#outage-demo) to see both messages in `ALERT_EMAIL_TO`.
5. Stop the stack with `./run.sh --down`.

## API and automated checks

`POST /api/email-verification/verify-email` accepts `{"email":"student@example.com","code":"084217"}`. The code is a string. The API stores an HMAC bound to the pending account. Code issuance and verification use the same PostgreSQL user-row lock. The five-attempt limit and one-minute issuance cooldown persist in PostgreSQL. Verification, public resend, and scoped retry also use a per-process IP request limit of 30 per minute. For a multi-replica deployment, enforce an aggregate IP limit at the proxy.

The public resend endpoint returns the same message for eligible, unknown, verified, suspended, cooling-down and failed-delivery addresses. Before verification, the API only sends to the email stored on an eligible account. The migration leaves verified accounts usable and lets pending users replace their old links with a new code.

With the Compose database running, run `node tests/email-verification-db-check.mjs` from the root to migrate and test a disposable database. Run `npm --prefix apps/api test` and `npm --prefix apps/web test` for the API unit and frontend suites. Automated delivery tests use mocks and need no Resend credentials.
