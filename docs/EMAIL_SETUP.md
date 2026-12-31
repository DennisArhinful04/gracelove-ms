# GraceLove Chapel — Brevo Free Transactional Email Setup

This application uses **Brevo's FREE transactional email plan** (maximum **300 emails/day**, resetting daily at `00:00 UTC` / `Africa/Accra` GMT). SendGrid, Resend, paid upgrades, and pay-as-you-go billing are **not** used.

No emails are simulated. If `BREVO_API_KEY` or `EMAIL_FROM_ADDRESS` is missing, the dashboard clearly indicates **Email delivery is not yet operational**, and recipients are preserved safely in the prioritized Firestore `emailQueue`.

## 1. Create a Free Brevo Account & Authenticate Your Sender

1. Sign up for the **Free Plan** at [https://www.brevo.com](https://www.brevo.com). Do **not** enable paid plans or pay-as-you-go credits.
2. Go to **Senders, Domains & Dedicated IPs**:
   - Add and verify your sender email address (e.g., `events@gracelovechapel.org`), **or** authenticate your church domain with the supplied **SPF**, **DKIM**, and **DMARC** DNS records.
3. Go to **SMTP & API → API Keys → Generate a new API key** (v3 key starting with `xkeysib-...`).

## 2. Configure Backend Environment Variables

Add these secrets strictly in your server hosting environment (**AI Studio Secrets** or server `.env` — **never** prefix with `VITE_`):

```env
BREVO_API_KEY=xkeysib-xxxxxxxxxxxxx
EMAIL_FROM=events@gracelovechapel.org
EMAIL_FROM_NAME="GraceLove Chapel"
EMAIL_WEBHOOK_SECRET=<strong-random-bearer-token>
CRON_SECRET=<strong-random-cron-secret>
NEXT_PUBLIC_APP_URL=https://your-production-domain.org
```

## 3. Configure Brevo Transactional Webhook

You can register the transactional webhook automatically from **Events → Email Configuration → Register Brevo Webhook** (HQ Admin, calling `POST /api/email/register-brevo-webhook`) or manually in Brevo → **Transactional → Settings → Webhook → Add a new webhook**:

- **URL**: `https://<your-domain>/api/webhooks/email` (Express backend) or your deployed Cloud Function `emailDeliveryWebhook` URL.
- **Authentication**: Choose **Bearer token** and paste the exact value of `EMAIL_WEBHOOK_SECRET`. (The backend verifies `Authorization: Bearer <EMAIL_WEBHOOK_SECRET>` using constant-time comparison.)
- **Events**: Select `request`, `sent`, `delivered`, `deferred`, `softBounce` / `soft_bounce`, `hardBounce` / `hard_bounce`, `invalid` / `invalid_email`, `blocked`, `spam`, `opened`, `uniqueOpened` / `unique_opened`, `first_opening`, `click`, `error`.

## 4. Free-Plan Quota & Priority Queue Behavior

- Daily sending allowance is strictly capped at **300 emails/day** (UTC / `Africa/Accra` GMT).
- When a campaign exceeds remaining daily allowance, urgent items send first and overflow recipients are automatically saved to `emailQueue` (never discarded):
  1. **Critical** — Event cancellations & urgent updates
  2. **High** — Event invitations & admin test emails
  3. **Normal** — 24-hour reminders
  4. **Low** — 48-hour reminders & non-urgent notices
- Once the quota resets at `00:00 GMT`, queued emails resume automatically via Vercel Cron / `processEmailQueue` or the admin **Process Queue Now** button (also callable via `POST /api/email/process-queue` with header `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`).

## 5. Production Firebase Cloud Functions (Blaze Plan)

Deployable Cloud Functions v2 are included under `/functions/`:

- `onEventPublishedOrCancelled`: Sends invitations or cancellations via Brevo (`POST https://api.brevo.com/v3/smtp/email`) with 300/day quota enforcement and queue overflow.
- `processScheduledEventReminders`: Runs hourly in `Africa/Accra` (GMT) for 48h and 24h reminders with transactional idempotency locks.
- `processEmailQueue`: Runs daily at `00:05 GMT` to resume deferred queued messages in priority order.
- `emailDeliveryWebhook`: Authenticates Brevo Bearer webhooks and updates `eventInvitations` and `emailUsageDaily`.

Deploy commands:

```bash
cd functions
npm install
firebase functions:secrets:set BREVO_API_KEY
firebase functions:secrets:set EMAIL_WEBHOOK_SECRET
firebase functions:secrets:set EVENT_TOKEN_SECRET
firebase deploy --only functions
```

## 6. Verification Checklist (Admin Dashboard → Events → Email Configuration)

1. Confirm **Provider** reads `Brevo (Free Plan — 300/day)`.
2. Click **Test Brevo Connection** to verify API credentials and active sender authentication against Brevo `/v3/account` and `/v3/senders`.
3. Click **Send Test Email** to confirm a real email arrives with the GraceLove Chapel template, Google Calendar link, and `.ics` attachment.
4. Trigger a test delivery webhook to confirm delivery status moves from `accepted` → `delivered`.
