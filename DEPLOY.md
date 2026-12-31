# GraceLove Chapel ChMS — Vercel + ImageKit + Brevo + Firebase Deployment Guide

This application is a **React 19 + Vite + Express** web application (not Next.js). It deploys to **Vercel** with:

- **Hosting**: Vercel (static `dist/` frontend + serverless Express API via `api/index.ts`)
- **Profile Image Hosting**: **ImageKit Free Plan** (`IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`) — Firebase Storage is completely removed for profile pictures (no Firebase Blaze plan needed for avatars)
- **Transactional Email**: **Brevo HTTPS API only** (`https://api.brevo.com/v3/smtp/email`) — Resend is completely removed
- **Authentication & Operational Database**: Existing Firebase project (`polynomial-bee-33zd3`, named Firestore DB `ai-studio-c239dcce-6869-4c74-aecf-fa9ddca23a5a`)
- **Relational Queue & Delivery Persistence**: PostgreSQL via Drizzle ORM (`DATABASE_URL`) — required for QR sessions, scheduled email queues, idempotent Brevo webhook events, delivery status logs, birthday/attendance automation tracking, and `imagekit_upload_logs`

---

## 1. Environment Variables (Vercel Project Settings)

Add these in **Vercel → Project → Settings → Environment Variables**. Leave optional variables unset if unused. Never commit real credentials to Git.

### Public Configuration

| Variable | Purpose | Where to Obtain / Generate | Environments |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Canonical public URL for QR codes, RSVP links, calendar invitations, and email CTAs | Your Vercel domain (e.g., `https://your-app.vercel.app`) | Production, Preview, Development |
| `VITE_FIREBASE_API_KEY` | Optional override for Firebase Web API key (otherwise read from `firebase-applet-config.json`) | Firebase Console → Project Settings → General → Your apps | Production, Preview, Development (optional) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Optional override for Firebase Auth domain | Firebase Console → Project Settings | Production, Preview, Development (optional) |
| `VITE_FIREBASE_PROJECT_ID` | Optional override for Firebase Project ID (`polynomial-bee-33zd3`) | Firebase Console → Project Settings | Production, Preview, Development (optional) |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Optional override for FCM sender ID | Firebase Console → Project Settings → Cloud Messaging | Production, Preview, Development (optional) |
| `VITE_FIREBASE_APP_ID` | Optional override for Firebase Web App ID | Firebase Console → Project Settings | Production, Preview, Development (optional) |
| `VITE_FIREBASE_DATABASE_ID` | Optional override for named Firestore database ID | Firebase Console → Firestore Database | Production, Preview, Development (optional) |
| `VITE_FIREBASE_VAPID_KEY` | Optional Web Push public key for browser birthday notifications | Firebase Console → Project Settings → Cloud Messaging → Web Push certificates | Production, Preview (optional) |

> Because this project uses **Vite**, browser-accessible Firebase overrides use the `VITE_` prefix. `NEXT_PUBLIC_APP_URL` is forwarded explicitly by `vite.config.ts`. Never prefix private secrets (including `IMAGEKIT_PRIVATE_KEY` or `BREVO_API_KEY`) with `VITE_` or `NEXT_PUBLIC_`.

### Private Server Secrets (Server-Side Only)

| Variable | Purpose | Where to Obtain / Generate | Environments |
| --- | --- | --- | --- |
| `IMAGEKIT_PUBLIC_KEY` | ImageKit public key used for server-signed client uploads (`POST /api/imagekit/auth`) | ImageKit Dashboard → Developer Options → API Keys | Production, Preview, Development |
| `IMAGEKIT_PRIVATE_KEY` | ImageKit private key for generating upload signatures, verifying uploads, deleting replaced photos, and reading Media API counts (server-side ONLY) | ImageKit Dashboard → Developer Options → API Keys | Production, Preview, Development |
| `IMAGEKIT_URL_ENDPOINT` | Your ImageKit CDN URL endpoint (e.g., `https://ik.imagekit.io/<your_id>`) | ImageKit Dashboard → URL-endpoints | Production, Preview, Development |
| `BREVO_API_KEY` | Brevo v3 API key used in the `api-key` HTTP header for `https://api.brevo.com/v3/smtp/email` | Brevo → SMTP & API → API Keys (v3 key) | Production, Preview, Development |
| `EMAIL_FROM` | Verified sender identity (e.g., bare email or `GraceLove Chapel <email>`) | Brevo → Senders, Domains & Dedicated IPs (must be verified/active) | Production, Preview, Development |
| `EMAIL_FROM_NAME` | Sender display name (`GraceLove Chapel`) | Set to `GraceLove Chapel` | Production, Preview, Development |
| `AUTH_SECRET` | Signs RSVP and email-preference links consistently across serverless invocations | Generate with `openssl rand -hex 32` | Production, Preview |
| `CRON_SECRET` | Protects Vercel Cron endpoints (`Authorization: Bearer <CRON_SECRET>`) | Generate with `openssl rand -hex 24` | Production |
| `EMAIL_WEBHOOK_SECRET` | Authenticates incoming Brevo transactional webhook calls (`Authorization: Bearer <EMAIL_WEBHOOK_SECRET>`) | Generate with `openssl rand -hex 24` | Production, Preview |
| `DATABASE_URL` | Pooled PostgreSQL connection string (`?sslmode=require`) for Drizzle tables (`qr_sessions`, email queues, webhook logs, automations, `imagekit_upload_logs`) | Neon or Supabase pooled connection string | Production, Preview, Development |
| `GEMINI_API_KEY` | Optional server-side AI key if AI endpoints are used | Google AI Studio | Optional |
| `SEEVCASH_API_KEY` / `SEEVCASH_SECRET_KEY` / `SEEVCASH_MERCHANT_ID` / `SEEVCASH_BASE_URL` | Optional payment gateway credentials | SeevCash dashboard | Optional |
| `FCM_SERVICE_ACCOUNT_JSON` | Optional single-line Firebase Admin service account JSON for server-side FCM HTTP v1 pushes | Firebase Console → Project Settings → Service Accounts | Optional (Production only) |

---

## 2. Database Schema Setup (PostgreSQL)

Push the existing Drizzle schema (including `imagekit_upload_logs`, email queues, and webhook tables) to your PostgreSQL database before first production traffic:

```bash
DATABASE_URL="<YOUR_POOLED_POSTGRES_URL>" npm run db:push
```

---

## 3. ImageKit Profile Image Hosting Setup (Free Plan)

1. Sign up for an **ImageKit Free** account at `https://imagekit.io` (do **not** enable paid auto-upgrades).
2. Open **Developer Options → API Keys** and copy `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, and `IMAGEKIT_URL_ENDPOINT`.
3. Add those three variables to Vercel (**server-side only** — never expose `IMAGEKIT_PRIVATE_KEY` in client bundles).
4. **Security & CDN Delivery Behavior**:
   - Only authenticated, approved GraceLove Chapel accounts with permission can obtain short-lived upload signatures (`POST /api/imagekit/auth`), verify uploads (`POST /api/imagekit/verify-upload`), or delete replaced assets (`POST /api/imagekit/delete`).
   - Uploaded photos are stored under `/gracelove-chapel/users` and `/gracelove-chapel/members` with unique timestamps.
   - Delivery URLs served from `ik.imagekit.io` are public CDN URLs for fast avatar rendering and responsive face-centered transforms (`?tr=w-...,h-...,c-at_max,fo-face,f-auto,q-85`).

---

## 4. Brevo Email & Webhook Setup

1. Verify your sender address or custom domain (recommended: **SPF**, **DKIM**, and **DMARC** DNS records) in **Brevo → Senders, Domains & Dedicated IPs**. Consumer freemail senders (like `@gmail.com`) may fail DMARC checks and land in spam.
2. Register the transactional webhook either automatically via **Events → Email Configuration → Register Brevo Webhook** (`POST /api/email/register-brevo-webhook` as HQ Admin) or manually in **Brevo → Transactional → Settings → Webhook → Add a new webhook**:
   - **URL**: `https://<your-vercel-domain>/api/webhooks/email`
   - **Authentication**: Bearer token matching `EMAIL_WEBHOOK_SECRET` (verified server-side using constant-time comparison).
   - **Events**: `request`, `sent`, `delivered`, `deferred`, `softBounce`, `hardBounce`, `invalid`, `blocked`, `spam`, `opened`, `uniqueOpened`, `first_opening`, `click`, `error` (and equivalent snake_case forms).
3. Emails accepted by Brevo are recorded as **`accepted`** (not `delivered`) until a real Brevo webhook confirms delivery. Network timeouts are marked **`uncertain_timeout`** and are **not** blindly retried.

---

## 5. Firebase Console Requirements (Manual Steps)

Vercel hosting does **not** automatically configure Firebase services:

1. **Authorized Auth Domains**: Firebase Console → Authentication → Settings → Authorized domains → add your Vercel production domain (and preview domain if testing sign-in on previews).
2. **Firestore Security Rules**: Keep `/firestore.rules` published to database `ai-studio-c239dcce-6869-4c74-aecf-fa9ddca23a5a`.
   - Firebase Storage is **not** required for profile images.

---

## 6. Vercel Deployment & Single-Scheduler Rule

1. Import your GitHub repository at `https://vercel.com/new`.
2. Framework Preset: **Vite** (configured automatically by `vercel.json` — `buildCommand: "npm run build"`, `outputDirectory: "dist"`, `/api/(.*)` rewritten to `/api/index`).
3. Configure all required environment variables from Section 1.
4. Deploy.
5. **Avoid competing schedulers**:
   - `vercel.json` already schedules two daily Vercel Cron jobs (Vercel automatically sends `Authorization: Bearer <CRON_SECRET>`):
     - `0 7 * * *` → `GET /api/cron/attendance-automations`
     - `0 8 * * *` → `GET /api/cron/send-department-emails`
   - Do **not** simultaneously deploy overlapping `onSchedule` Cloud Functions in `/functions/index.ts` unless you remove the corresponding Vercel cron entries. Choose **one** scheduler.

---

## 7. Post-Deployment Verification Checklist

1. Sign in via Google Auth on your Vercel domain and confirm Firestore loads cleanly.
2. Open **Settings → ImageKit Profile Image Hosting & Usage** (HQ Admin / Branch Pastor) to confirm ImageKit configuration status, active photo counts, and total image bytes.
3. Upload, crop, replace, and remove a profile photo on your profile and a member profile, confirming the avatar renders from `ik.imagekit.io` and replaced photos are cleaned up cleanly.
4. Open **Events → Email Configuration**:
   - Confirm provider shows **Brevo (Free Plan — 300/day)**.
   - Click **Test Brevo Connection** to verify API credentials, active sender status, and transactional webhook registration.
   - If the webhook is not registered yet, click **Register Brevo Webhook** (HQ Admin) to register `https://<your-domain>/api/webhooks/email`.
   - Send a real test email and confirm arrival with the calendar invite.
5. Confirm `/api/imagekit/auth`, `/api/imagekit/usage`, `/api/webhooks/email`, and `/api/cron/send-department-emails` reject unauthenticated requests with `401`.
