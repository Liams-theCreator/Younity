# Registration codes and SMTP setup

From the repository root, copy `.env.example` to `.env` for a fresh checkout and fill in the database and application settings in the [README](../README.md). For an existing checkout, add the email settings to your current `.env` and keep its database and JWT credentials.

## Gmail SMTP for localhost

Enable 2-Step Verification on the dedicated Younity Gmail account, then create a [Google App Password](https://support.google.com/accounts/answer/185833). Set these values in the ignored root `.env`.

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-dedicated-account@gmail.com
SMTP_PASSWORD=YOUR_GOOGLE_APP_PASSWORD
MAIL_FROM="Younity <your-dedicated-account@gmail.com>"
```

Use the full Gmail address for both `SMTP_USER` and the address in `MAIL_FROM`. Enter the App Password without the spaces shown by Google. The API requires STARTTLS on port 587. For host-side API development, set the same mail variables in the ignored `apps/api/.env`.

Keep credentials and `EMAIL_VERIFICATION_CODE_SECRET` in the ignored environment file with permissions `0600`. Keep the existing verification secret for an existing installation. For a fresh installation, let `./run.sh` generate it or use `openssl rand -hex 32`. Use the same secret across API replicas. Run `docker compose config --quiet` to validate Compose without printing resolved values.

### Resend and monitoring

For API delivery through Resend, set `SMTP_HOST=smtp.resend.com`, leave `SMTP_USER` empty to use `resend`, and set `SMTP_PASSWORD` to a Resend sending key and `MAIL_FROM` to an address on your verified domain. Resend's shared sender `onboarding@resend.dev` can only send test mail to the address associated with your Resend account. [Resend test sender limits](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

Alertmanager connects separately to Resend. For monitoring, set `ALERT_SMTP_PASSWORD` to a Resend sending key and configure `ALERT_EMAIL_FROM` and `ALERT_EMAIL_TO`. See the [monitoring guide](monitoring.md).

## Test in your inbox

If you ran the previous local email stack, run `./run.sh --down` once before starting the updated stack to remove its old containers.

1. Start Younity with `./run.sh` (or apply the new SMTP settings to a running stack with `docker compose up -d --build api`), open `https://localhost:8443`, and register as a student or organizer using an inbox you can check.
2. On **Enter verification code**, enter all six digits from the email, including any leading zeroes. Confirm that the original registration browser continues to student onboarding or the organizer's submitted application. Use separate inbox addresses to test both roles, or use separate disposable databases if you are testing with the shared sender.
3. To check resend, leave a registration pending for one minute, click **Resend code**, and confirm that the old code is rejected and the new code works. Each code expires after ten minutes and permits five incorrect attempts. Existing pending users can open `/verify-email` and request a code using their registered address.
4. For alerts, use `./run.sh --monitoring` and follow the [outage test](monitoring.md#outage-demo) to see both messages in `ALERT_EMAIL_TO`.
5. Stop the stack with `./run.sh --down`.

## API and automated checks

`POST /api/email-verification/verify-email` accepts `{"email":"student@example.com","code":"084217"}`. The code is a string. The API stores an HMAC bound to the pending account. Code issuance and verification use the same PostgreSQL user-row lock. The five-attempt limit and one-minute issuance cooldown persist in PostgreSQL. Verification, public resend, and scoped retry also use a per-process IP request limit of 30 per minute. For a multi-replica deployment, enforce an aggregate IP limit at the proxy.

The public resend endpoint returns the same message for eligible, unknown, verified, suspended, cooling-down and failed-delivery addresses. Before verification, the API only sends to the email stored on an eligible account. The migration leaves verified accounts usable and lets pending users replace their old links with a new code.

With the Compose database running, run `node tests/email-verification-db-check.mjs` from the root to migrate and test a disposable database. Run `npm --prefix apps/api test` and `npm --prefix apps/web test` for the API unit and frontend suites. Automated delivery tests use mocks and need no Resend credentials.
