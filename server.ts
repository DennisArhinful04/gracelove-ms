import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  generateIcsContent,
  DEFAULT_EVENT_TIMEZONE,
} from './src/lib/calendarUtils';
import {
  BREVO_ACCOUNT_ENDPOINT,
  BREVO_FREE_DAILY_LIMIT,
  BREVO_SENDERS_ENDPOINT,
  BREVO_SMTP_ENDPOINT,
  buildBrevoEmailPayload,
  getNextQuotaResetIso,
  getPriorityForCampaignType,
  getUtcDateKey,
  mapBrevoWebhookEvent,
  planQuotaDispatch,
} from './src/lib/emailQuotaQueue';
import { buildEventEmailHtml } from './src/lib/eventEmailTemplate';
import type {
  CampaignType,
  Church,
  ChurchEvent,
  EmailProviderStatus,
} from './src/types/chms';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load public Firebase project ID for JWT verification (no secrets or IAM required)
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    firebaseProjectId = parsed.projectId || '';
  }
} catch {
  firebaseProjectId = '';
}

// Signing key for RSVP & preference links (process.env preferred, ephemeral random fallback)
const TOKEN_SECRET =
  process.env.EVENT_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

interface AuthedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
}

// ------------------------------------------------------------------
// Brevo Free-Tier Configuration & Daily Quota Tracker (300/day max)
// ------------------------------------------------------------------

interface QuotaTrackerState {
  dateKey: string;
  sentCount: number;
  lastTestSentAt: string | null;
  senderVerified: boolean | null;
}

const quotaState: QuotaTrackerState = {
  dateKey: getUtcDateKey(),
  sentCount: 0,
  lastTestSentAt: null,
  senderVerified: null,
};

function syncQuotaDay(): void {
  const today = getUtcDateKey();
  if (quotaState.dateKey !== today) {
    quotaState.dateKey = today;
    quotaState.sentCount = 0;
  }
}

function getEffectiveSentToday(clientBaseline?: number): number {
  syncQuotaDay();
  const safeBaseline =
    typeof clientBaseline === 'number' && Number.isFinite(clientBaseline) && clientBaseline > 0
      ? Math.floor(clientBaseline)
      : 0;
  // Never allow client baseline to lower usage; only tighten upward to protect free quota
  return Math.max(quotaState.sentCount, safeBaseline);
}

function getBrevoConfig() {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.EMAIL_FROM_ADDRESS || '').trim();
  const senderName = (process.env.EMAIL_FROM_NAME || 'GraceLove Chapel').trim();
  const webhookSecret = (process.env.EMAIL_WEBHOOK_SECRET || '').trim();
  const cronSecret = (process.env.CRON_SECRET || '').trim();

  const configured = Boolean(apiKey && senderEmail);

  return {
    provider: apiKey ? ('brevo' as const) : null,
    apiKey,
    senderEmail,
    senderName,
    webhookSecret,
    cronSecret,
    configured,
    dailyLimit: BREVO_FREE_DAILY_LIMIT,
  };
}

function buildPublicProviderStatus(): EmailProviderStatus {
  syncQuotaDay();
  const cfg = getBrevoConfig();
  const sentToday = quotaState.sentCount;
  const remainingToday = Math.max(0, BREVO_FREE_DAILY_LIMIT - sentToday);
  const nextResetAt = getNextQuotaResetIso();

  if (!cfg.configured) {
    const missing: string[] = [];
    if (!cfg.apiKey) missing.push('BREVO_API_KEY');
    if (!cfg.senderEmail) missing.push('EMAIL_FROM_ADDRESS');
    return {
      configured: false,
      provider: cfg.provider,
      planLabel: 'Brevo Free Plan (300/day)',
      freePlanOnly: true,
      senderEmail: cfg.senderEmail || null,
      senderName: cfg.senderName || 'GraceLove Chapel',
      senderVerified: null,
      webhookConfigured: Boolean(cfg.webhookSecret),
      remindersConfigured: Boolean(cfg.cronSecret),
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
      sentToday,
      remainingToday,
      dateKey: quotaState.dateKey,
      nextResetAt,
      lastTestSentAt: quotaState.lastTestSentAt,
      message: `Email delivery is not yet operational (${missing.join(', ')} missing on the server). Campaigns are safely queued until Brevo is configured.`,
    };
  }

  return {
    configured: true,
    provider: 'brevo',
    planLabel: 'Brevo Free Plan (300/day)',
    freePlanOnly: true,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
    senderVerified: quotaState.senderVerified,
    webhookConfigured: Boolean(cfg.webhookSecret),
    remindersConfigured: Boolean(cfg.cronSecret),
    dailyLimit: BREVO_FREE_DAILY_LIMIT,
    sentToday,
    remainingToday,
    dateKey: quotaState.dateKey,
    nextResetAt,
    lastTestSentAt: quotaState.lastTestSentAt,
    message: quotaState.lastTestSentAt
      ? `Brevo configured as ${cfg.senderName} <${cfg.senderEmail}>. Free plan allowance: ${remainingToday} of ${BREVO_FREE_DAILY_LIMIT} remaining today.`
      : `Brevo credentials detected for ${cfg.senderName} <${cfg.senderEmail}>. Run a connection check and send a real test email before marking operational.`,
  };
}

// ------------------------------------------------------------------
// Firebase ID Token Cryptographic Verification (RS256 via Google JWKS)
// ------------------------------------------------------------------

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/.exec(cc);
  const ttlSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  certCache = { certs, expiresAt: now + ttlSec * 1000 };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function safeEquals(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!firebaseProjectId || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      email?: string;
      name?: string;
      email_verified?: boolean;
      exp?: number;
      iat?: number;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (!payload.iat || payload.iat > nowSec + 300) return null;
    if (payload.aud !== firebaseProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;

    const certs = await fetchGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const valid = verifier.verify(certPem, base64UrlDecode(parts[2]));
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email || '',
      name: payload.name || payload.email || 'Administrator',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const user = await verifyFirebaseIdToken(token);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Invalid or unverified authentication token.' });
    return;
  }
  req.authUser = user;
  next();
}

async function requireAuthOrCron(req: AuthedRequest, res: Response, next: NextFunction) {
  const cfg = getBrevoConfig();
  const cronHeader = String(req.headers['x-cron-secret'] || '').trim();
  if (cfg.cronSecret && cronHeader && safeEquals(cronHeader, cfg.cronSecret)) {
    next();
    return;
  }
  await requireFirebaseAuth(req, res, next);
}

// ------------------------------------------------------------------
// HMAC-SHA256 Signed RSVP & Preference Tokens
// ------------------------------------------------------------------

interface SignedTokenPayload {
  typ: 'rsvp' | 'prefs';
  eventId?: string;
  eventTitle?: string;
  eventDate?: string;
  eventStartTime?: string;
  eventEndTime?: string;
  eventVenue?: string;
  branchName?: string;
  memberId: string;
  memberName: string;
  branchId: string;
  emailMasked: string;
  exp: number;
}

function maskEmail(email: string): string {
  const trimmed = (email || '').trim();
  const [local, domain] = trimmed.split('@');
  if (!local || !domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function signLinkToken(payload: SignedTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyLinkToken(token: string): SignedTokenPayload | null {
  const parts = (token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  if (!safeEquals(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedTokenPayload;
    if (!parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    if (!parsed.memberId || !parsed.branchId) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// Brevo Official Transactional Email Sender (with Retry & Quota Guard)
// ------------------------------------------------------------------

interface SendSingleResult {
  accepted: boolean;
  quotaLimited?: boolean;
  providerMessageId?: string;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendSingleEmailViaBrevo(args: {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  icsContent?: string;
  icsFilename?: string;
  idempotencyKey: string;
  tags?: string[];
}): Promise<SendSingleResult> {
  const cfg = getBrevoConfig();
  if (!cfg.configured) {
    return { accepted: false, error: 'Brevo email provider is not configured.' };
  }

  const body = buildBrevoEmailPayload({
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
    toEmail: args.to,
    toName: args.toName,
    subject: args.subject,
    htmlContent: args.html,
    textContent: args.text,
    replyToEmail: args.replyTo && EMAIL_RE.test(args.replyTo) ? args.replyTo : undefined,
    icsContent: args.icsContent,
    icsFilename: args.icsFilename,
    idempotencyKey: args.idempotencyKey,
    tags: args.tags || ['gracelove-chapel'],
  });

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(BREVO_SMTP_ENDPOINT, {
        method: 'POST',
        headers: {
          'api-key': cfg.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (resp.ok || resp.status === 201 || resp.status === 202) {
        const data = (await resp.json().catch(() => ({}))) as { messageId?: string };
        return { accepted: true, providerMessageId: data.messageId || undefined };
      }

      const errText = await resp.text();
      const lowerErr = errText.toLowerCase();

      // Detect Brevo daily quota / credit exhaustion or rate limit so we queue instead of dropping
      if (
        resp.status === 429 ||
        lowerErr.includes('limit') ||
        lowerErr.includes('quota') ||
        lowerErr.includes('credit') ||
        lowerErr.includes('too many')
      ) {
        if (resp.status === 429 && attempt < 1 && !lowerErr.includes('quota') && !lowerErr.includes('credit')) {
          await sleep(600);
          continue;
        }
        return {
          accepted: false,
          quotaLimited: true,
          error: `Brevo daily quota or rate limit reached (HTTP ${resp.status}). Message kept in queue for next reset.`,
        };
      }

      if (resp.status >= 500 && attempt < 2) {
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }

      return {
        accepted: false,
        error: `Brevo HTTP ${resp.status}: ${errText.slice(0, 180)}`,
      };
    } catch (err) {
      if (attempt < 2) {
        await sleep(400 * Math.pow(2, attempt));
        continue;
      }
      return {
        accepted: false,
        error: err instanceof Error ? err.message : 'Network error reaching Brevo API.',
      };
    }
  }

  return { accepted: false, error: 'Retry limit reached.' };
}

// ------------------------------------------------------------------
// Express Application
// ------------------------------------------------------------------

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    express.json({
      limit: '2mb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  function resolveBaseUrl(req: Request): string {
    const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(envUrl)) return envUrl;
    const proto = req.protocol === 'https' ? 'https' : 'http';
    const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}`;
  }

  // 1. Public Brevo Provider & Free Quota Status (no secret leakage)
  app.get('/api/email/status', (_req, res) => {
    res.json(buildPublicProviderStatus());
  });

  // 2. Verify Live Brevo API Connection & Sender Authentication (Authenticated Admin only)
  app.post('/api/email/verify-connection', requireFirebaseAuth, async (_req: AuthedRequest, res) => {
    const cfg = getBrevoConfig();
    if (!cfg.configured) {
      res.status(503).json({
        connected: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Brevo is not configured yet. Add BREVO_API_KEY and EMAIL_FROM_ADDRESS in server secrets.',
      });
      return;
    }

    try {
      const [accountResp, sendersResp] = await Promise.all([
        fetch(BREVO_ACCOUNT_ENDPOINT, {
          headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
        }),
        fetch(BREVO_SENDERS_ENDPOINT, {
          headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
        }),
      ]);

      if (!accountResp.ok) {
        const errText = await accountResp.text();
        res.status(502).json({
          connected: false,
          error: `Brevo API rejected credentials (HTTP ${accountResp.status}): ${errText.slice(0, 160)}`,
        });
        return;
      }

      const account = (await accountResp.json()) as {
        email?: string;
        plan?: Array<{ type?: string; credits?: number; creditsType?: string }>;
      };

      let senderVerified = false;
      let matchedSenderActive = false;
      if (sendersResp.ok) {
        const sendersData = (await sendersResp.json()) as {
          senders?: Array<{ email?: string; active?: boolean }>;
        };
        const match = (sendersData.senders || []).find(
          (s) => (s.email || '').trim().toLowerCase() === cfg.senderEmail.toLowerCase()
        );
        if (match) {
          senderVerified = true;
          matchedSenderActive = Boolean(match.active);
        }
      }
      quotaState.senderVerified = senderVerified && matchedSenderActive;

      const freePlanInfo = (account.plan || []).find((p) => p.type === 'free') || account.plan?.[0];

      res.json({
        connected: true,
        provider: 'brevo',
        accountEmail: account.email || null,
        planType: freePlanInfo?.type || 'free',
        brevoReportedCredits: typeof freePlanInfo?.credits === 'number' ? freePlanInfo.credits : null,
        senderEmail: cfg.senderEmail,
        senderFound: senderVerified,
        senderActive: matchedSenderActive,
        dailyLimit: BREVO_FREE_DAILY_LIMIT,
        message: matchedSenderActive
          ? `Connected to Brevo. Sender ${cfg.senderEmail} is verified and active.`
          : `Connected to Brevo, but sender ${cfg.senderEmail} is not yet verified/active in your Brevo account.`,
      });
    } catch (err) {
      res.status(502).json({
        connected: false,
        error: err instanceof Error ? err.message : 'Unable to reach Brevo API.',
      });
    }
  });

  // 3. Public Downloadable RFC-5545 .ics Calendar Invitation
  app.get('/api/calendar/ics', (req, res) => {
    const title = String(req.query.title || 'GraceLove Chapel Event').slice(0, 140);
    const id = String(req.query.id || `evt-${Date.now()}`).slice(0, 120);
    const startDate = String(req.query.startDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      res.status(400).json({ error: 'Valid startDate (YYYY-MM-DD) is required.' });
      return;
    }
    const endDate = String(req.query.endDate || startDate).slice(0, 10);
    const startTime = req.query.startTime ? String(req.query.startTime).slice(0, 5) : undefined;
    const endTime = req.query.endTime ? String(req.query.endTime).slice(0, 5) : undefined;
    const venue = req.query.venue ? String(req.query.venue).slice(0, 200) : undefined;
    const branchName = req.query.branch ? String(req.query.branch).slice(0, 120) : undefined;
    const description = req.query.description ? String(req.query.description).slice(0, 1500) : undefined;
    const organizer = req.query.organizer ? String(req.query.organizer).slice(0, 120) : undefined;
    const timezone = String(req.query.tz || DEFAULT_EVENT_TIMEZONE).slice(0, 64);
    const cancelled = req.query.cancelled === 'true' || req.query.cancelled === '1';
    const sequence = Math.max(0, Number(req.query.seq || 0) || 0);

    const ics = generateIcsContent({
      id,
      title,
      description,
      startDate,
      endDate,
      startTime,
      endTime,
      venue,
      branchName,
      organizer,
      timezone,
      cancelled,
      sequence,
    });

    const filename =
      title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) ||
      'gracelove-event';

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.ics"`);
    res.send(ics);
  });

  // 4. Sign revocable RSVP / Email Preferences link tokens (Authenticated only)
  app.post('/api/tokens/sign', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const body = req.body as {
      typ?: 'rsvp' | 'prefs';
      eventId?: string;
      eventTitle?: string;
      eventDate?: string;
      eventStartTime?: string;
      eventEndTime?: string;
      eventVenue?: string;
      branchName?: string;
      memberId?: string;
      memberName?: string;
      branchId?: string;
      email?: string;
      ttlDays?: number;
    };

    if ((body.typ !== 'rsvp' && body.typ !== 'prefs') || !body.memberId || !body.branchId) {
      res.status(400).json({ error: 'Invalid token parameters.' });
      return;
    }

    const ttlDays = Math.min(90, Math.max(1, Number(body.ttlDays || 30)));
    const token = signLinkToken({
      typ: body.typ,
      eventId: body.eventId?.slice(0, 128),
      eventTitle: body.eventTitle?.slice(0, 140),
      eventDate: body.eventDate?.slice(0, 20),
      eventStartTime: body.eventStartTime?.slice(0, 10),
      eventEndTime: body.eventEndTime?.slice(0, 10),
      eventVenue: body.eventVenue?.slice(0, 200),
      branchName: body.branchName?.slice(0, 120),
      memberId: body.memberId.slice(0, 128),
      memberName: (body.memberName || 'Member').slice(0, 120),
      branchId: body.branchId.slice(0, 64),
      emailMasked: maskEmail(body.email || ''),
      exp: Math.floor(Date.now() / 1000) + ttlDays * 86400,
    });

    res.json({ token, expiresInDays: ttlDays });
  });

  // 5. Verify RSVP / Email Preferences token (Public endpoint — never exposes raw email)
  app.post('/api/tokens/verify', (req, res) => {
    const token = String((req.body as { token?: string })?.token || '');
    const payload = verifyLinkToken(token);
    if (!payload) {
      res.status(401).json({ valid: false, error: 'This link is invalid or has expired.' });
      return;
    }
    res.json({ valid: true, payload });
  });

  // 6. Send Single Test Preview Email via Brevo (Authenticated Admin only)
  app.post('/api/email/send-test', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const cfg = getBrevoConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Brevo email delivery is not yet operational. Add BREVO_API_KEY and EMAIL_FROM_ADDRESS in server secrets before sending test emails.',
      });
      return;
    }

    const body = req.body as {
      toEmail?: string;
      event?: ChurchEvent;
      church?: Church | null;
      branchName?: string;
      sentTodayBaseline?: number;
    };

    const effectiveSent = getEffectiveSentToday(body.sentTodayBaseline);
    if (effectiveSent >= BREVO_FREE_DAILY_LIMIT) {
      res.status(429).json({
        code: 'DAILY_QUOTA_EXCEEDED',
        error: `Brevo free daily limit (${BREVO_FREE_DAILY_LIMIT}/day) has been reached. Sending resumes at ${getNextQuotaResetIso()} (00:00 GMT).`,
      });
      return;
    }

    const recipientEmail = (body.toEmail || req.authUser?.email || '').trim();
    if (!EMAIL_RE.test(recipientEmail) || !body.event?.title || !body.event?.startDate) {
      res.status(400).json({ error: 'Valid recipient email and event details are required.' });
      return;
    }

    const baseUrl = resolveBaseUrl(req);
    const icsParams = new URLSearchParams({
      id: body.event.id,
      title: body.event.title,
      startDate: body.event.startDate,
      endDate: body.event.endDate || body.event.startDate,
      branch: body.branchName || 'GraceLove Chapel',
      tz: body.event.timezone || DEFAULT_EVENT_TIMEZONE,
    });
    if (body.event.startTime) icsParams.set('startTime', body.event.startTime);
    if (body.event.endTime) icsParams.set('endTime', body.event.endTime);
    if (body.event.venue) icsParams.set('venue', body.event.venue);

    const rendered = buildEventEmailHtml({
      event: body.event,
      church: body.church || null,
      branchName: body.branchName || 'GraceLove Chapel',
      recipientFirstName: req.authUser?.name?.split(' ')[0] || 'Administrator',
      variant: 'test',
      logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
      icsDownloadUrl: `${baseUrl}/api/calendar/ics?${icsParams.toString()}`,
    });

    const icsContent = generateIcsContent({
      id: body.event.id,
      title: body.event.title,
      description: body.event.description,
      startDate: body.event.startDate,
      endDate: body.event.endDate,
      startTime: body.event.startTime,
      endTime: body.event.endTime,
      venue: body.event.venue,
      branchName: body.branchName,
      organizer: body.event.organizer,
      timezone: body.event.timezone || DEFAULT_EVENT_TIMEZONE,
      cancelled: body.event.publicationStatus === 'cancelled',
      sequence: body.event.calendarSequence || 0,
    });

    const result = await sendSingleEmailViaBrevo({
      to: recipientEmail,
      toName: req.authUser?.name || undefined,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      replyTo: body.event.notificationSettings?.replyToEmail || body.event.contactEmail,
      icsContent,
      icsFilename: `${body.event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'event'}.ics`,
      idempotencyKey: `test:${body.event.id}:${req.authUser?.uid}:${Date.now()}`,
      tags: ['gracelove-chapel', 'test-email'],
    });

    if (!result.accepted) {
      res.status(result.quotaLimited ? 429 : 502).json({
        error: result.error || 'Brevo rejected the test message.',
      });
      return;
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSent) + 1;
    quotaState.lastTestSentAt = new Date().toISOString();

    res.json({
      accepted: true,
      provider: 'brevo',
      providerMessageId: result.providerMessageId,
      to: recipientEmail,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, BREVO_FREE_DAILY_LIMIT - quotaState.sentCount),
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
    });
  });

  // 7. Privacy-Preserving Brevo Campaign Dispatch with Free-Tier 300/day Quota & Queue Overflow
  app.post('/api/email/send-campaign', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const cfg = getBrevoConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Brevo email delivery is not yet operational. Configure BREVO_API_KEY and EMAIL_FROM_ADDRESS in server secrets to dispatch live emails.',
      });
      return;
    }

    const body = req.body as {
      campaignId?: string;
      campaignType?: CampaignType;
      event?: ChurchEvent;
      church?: Church | null;
      branchName?: string;
      changeSummary?: string[];
      sentTodayBaseline?: number;
      recipients?: Array<{
        memberId: string;
        firstName: string;
        memberName: string;
        email: string;
        branchId: string;
      }>;
    };

    if (!body.campaignId || !body.campaignType || !body.event || !Array.isArray(body.recipients)) {
      res.status(400).json({ error: 'Invalid campaign payload.' });
      return;
    }

    if (
      body.event.publicationStatus !== 'published' &&
      body.event.publicationStatus !== 'cancelled' &&
      body.campaignType !== 'test'
    ) {
      res.status(400).json({ error: 'Only published or cancelled events can send campaigns.' });
      return;
    }

    const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
    const remainingStart = Math.max(0, BREVO_FREE_DAILY_LIMIT - effectiveSentStart);
    const nextResetAt = getNextQuotaResetIso();
    const { priorityRank } = getPriorityForCampaignType(body.campaignType);

    const recipients = body.recipients
      .filter((r) => EMAIL_RE.test((r.email || '').trim()))
      .map((r, idx) => ({
        ...r,
        priorityRank,
        queuedAt: `${new Date().toISOString()}-${String(idx).padStart(5, '0')}`,
      }));

    const { toSendNow, toDefer } = planQuotaDispatch(recipients, remainingStart);

    const baseUrl = resolveBaseUrl(req);
    const icsContent = generateIcsContent({
      id: body.event.id,
      title: body.event.title,
      description: body.event.description,
      startDate: body.event.startDate,
      endDate: body.event.endDate,
      startTime: body.event.startTime,
      endTime: body.event.endTime,
      venue: body.event.venue,
      branchName: body.branchName,
      organizer: body.event.organizer,
      timezone: body.event.timezone || DEFAULT_EVENT_TIMEZONE,
      cancelled: body.campaignType === 'cancellation' || body.event.publicationStatus === 'cancelled',
      sequence: body.event.calendarSequence || (body.campaignType === 'cancellation' ? 1 : 0),
    });

    const icsParams = new URLSearchParams({
      id: body.event.id,
      title: body.event.title,
      startDate: body.event.startDate,
      endDate: body.event.endDate || body.event.startDate,
      branch: body.branchName || 'GraceLove Chapel',
      tz: body.event.timezone || DEFAULT_EVENT_TIMEZONE,
      seq: String(body.event.calendarSequence || 0),
      cancelled:
        body.campaignType === 'cancellation' || body.event.publicationStatus === 'cancelled'
          ? '1'
          : '0',
    });
    if (body.event.startTime) icsParams.set('startTime', body.event.startTime);
    if (body.event.endTime) icsParams.set('endTime', body.event.endTime);
    if (body.event.venue) icsParams.set('venue', body.event.venue);
    const icsDownloadUrl = `${baseUrl}/api/calendar/ics?${icsParams.toString()}`;

    const results: Array<{
      memberId: string;
      status: 'accepted' | 'failed' | 'deferred_quota';
      providerMessageId?: string;
      error?: string;
    }> = [];

    let quotaHitMidBatch = false;
    let newlySent = 0;

    // Send individually in bounded batches of 5 (no BCC/CC leaks, honors Brevo free limit strictly)
    const BATCH_SIZE = 5;
    for (let i = 0; i < toSendNow.length; i += BATCH_SIZE) {
      if (quotaHitMidBatch || effectiveSentStart + newlySent >= BREVO_FREE_DAILY_LIMIT) {
        const remainingSlice = toSendNow.slice(i);
        for (const deferred of remainingSlice) {
          results.push({
            memberId: deferred.memberId,
            status: 'deferred_quota',
            error: `Queued until ${nextResetAt} (Brevo 300/day free limit reached).`,
          });
        }
        break;
      }

      const slice = toSendNow.slice(i, i + BATCH_SIZE);
      const batchOutcomes = await Promise.all(
        slice.map(async (recipient) => {
          const rsvpToken = signLinkToken({
            typ: 'rsvp',
            eventId: body.event!.id,
            eventTitle: body.event!.title,
            eventDate: body.event!.startDate,
            eventStartTime: body.event!.startTime,
            eventEndTime: body.event!.endTime,
            eventVenue: body.event!.venue,
            branchName: body.branchName,
            memberId: recipient.memberId,
            memberName: recipient.memberName,
            branchId: recipient.branchId,
            emailMasked: maskEmail(recipient.email),
            exp: Math.floor(Date.now() / 1000) + 45 * 86400,
          });
          const prefsToken = signLinkToken({
            typ: 'prefs',
            memberId: recipient.memberId,
            memberName: recipient.memberName,
            branchId: recipient.branchId,
            emailMasked: maskEmail(recipient.email),
            exp: Math.floor(Date.now() / 1000) + 90 * 86400,
          });

          const rendered = buildEventEmailHtml({
            event: body.event!,
            church: body.church || null,
            branchName: body.branchName || 'GraceLove Chapel',
            recipientFirstName: recipient.firstName,
            variant: body.campaignType!,
            changeSummary: body.changeSummary,
            logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
            rsvpUrl: `${baseUrl}/?rsvp=${encodeURIComponent(rsvpToken)}&event=${encodeURIComponent(body.event!.id)}`,
            icsDownloadUrl,
            preferencesUrl: `${baseUrl}/?prefs=${encodeURIComponent(prefsToken)}`,
          });

          const outcome = await sendSingleEmailViaBrevo({
            to: recipient.email.trim(),
            toName: recipient.memberName,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            replyTo: body.event!.notificationSettings?.replyToEmail || body.event!.contactEmail,
            icsContent,
            icsFilename: `${body.event!.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'event'}.ics`,
            idempotencyKey: `${body.campaignId}:${recipient.memberId}`,
            tags: ['gracelove-chapel', body.campaignType!],
          });

          if (outcome.quotaLimited) {
            quotaHitMidBatch = true;
            return {
              memberId: recipient.memberId,
              status: 'deferred_quota' as const,
              error: outcome.error,
            };
          }

          return {
            memberId: recipient.memberId,
            status: outcome.accepted ? ('accepted' as const) : ('failed' as const),
            providerMessageId: outcome.providerMessageId,
            error: outcome.error,
          };
        })
      );

      for (const o of batchOutcomes) {
        if (o.status === 'accepted') newlySent += 1;
        results.push(o);
      }

      if (i + BATCH_SIZE < toSendNow.length) {
        await sleep(250);
      }
    }

    // Queue all overflow recipients safely — never silently discard
    for (const deferred of toDefer) {
      results.push({
        memberId: deferred.memberId,
        status: 'deferred_quota',
        error: `Queued until ${nextResetAt} (Brevo 300/day free limit reached).`,
      });
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + newlySent);

    const acceptedCount = results.filter((r) => r.status === 'accepted').length;
    const queuedCount = results.filter((r) => r.status === 'deferred_quota').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;

    res.json({
      provider: 'brevo',
      campaignId: body.campaignId,
      acceptedCount,
      queuedCount,
      failedCount,
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, BREVO_FREE_DAILY_LIMIT - quotaState.sentCount),
      nextResetAt,
      results,
    });
  });

  // 8. Drain Prioritized Deferred Queue (Authenticated Admin OR x-cron-secret)
  app.post('/api/email/process-queue', requireAuthOrCron, async (req: AuthedRequest, res) => {
    const cfg = getBrevoConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'Brevo is not configured yet. Queued messages remain preserved.',
      });
      return;
    }

    const body = req.body as {
      sentTodayBaseline?: number;
      items?: Array<{
        id: string;
        campaignId: string;
        campaignType: CampaignType;
        event: ChurchEvent;
        church?: Church | null;
        branchName: string;
        memberId: string;
        firstName: string;
        memberName: string;
        recipientEmail: string;
        branchId: string;
        priorityRank: number;
        queuedAt: string;
        changeSummary?: string[];
      }>;
    };

    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.json({
        provider: 'brevo',
        processedCount: 0,
        acceptedCount: 0,
        failedCount: 0,
        remainingQueuedCount: 0,
        sentToday: getEffectiveSentToday(body.sentTodayBaseline),
        remainingToday: Math.max(0, BREVO_FREE_DAILY_LIMIT - getEffectiveSentToday(body.sentTodayBaseline)),
        dailyLimit: BREVO_FREE_DAILY_LIMIT,
        nextResetAt: getNextQuotaResetIso(),
        results: [],
      });
      return;
    }

    const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
    const remainingStart = Math.max(0, BREVO_FREE_DAILY_LIMIT - effectiveSentStart);
    const nextResetAt = getNextQuotaResetIso();
    const { toSendNow, toDefer } = planQuotaDispatch(body.items, remainingStart);
    const baseUrl = resolveBaseUrl(req);

    const results: Array<{
      id: string;
      status: 'sent' | 'failed' | 'deferred_quota';
      providerMessageId?: string;
      error?: string;
    }> = [];

    let newlySent = 0;
    let quotaHit = false;

    for (let i = 0; i < toSendNow.length; i += 5) {
      if (quotaHit || effectiveSentStart + newlySent >= BREVO_FREE_DAILY_LIMIT) {
        for (const rest of toSendNow.slice(i)) {
          results.push({ id: rest.id, status: 'deferred_quota', error: `Deferred until ${nextResetAt}.` });
        }
        break;
      }

      const slice = toSendNow.slice(i, i + 5);
      const batch = await Promise.all(
        slice.map(async (item) => {
          if (!EMAIL_RE.test((item.recipientEmail || '').trim()) || !item.event?.title) {
            return { id: item.id, status: 'failed' as const, error: 'Invalid email or missing event details.' };
          }
          const icsContent = generateIcsContent({
            id: item.event.id,
            title: item.event.title,
            description: item.event.description,
            startDate: item.event.startDate,
            endDate: item.event.endDate,
            startTime: item.event.startTime,
            endTime: item.event.endTime,
            venue: item.event.venue,
            branchName: item.branchName,
            organizer: item.event.organizer,
            timezone: item.event.timezone || DEFAULT_EVENT_TIMEZONE,
            cancelled: item.campaignType === 'cancellation' || item.event.publicationStatus === 'cancelled',
            sequence: item.event.calendarSequence || 0,
          });
          const icsParams = new URLSearchParams({
            id: item.event.id,
            title: item.event.title,
            startDate: item.event.startDate,
            endDate: item.event.endDate || item.event.startDate,
            branch: item.branchName || 'GraceLove Chapel',
            tz: item.event.timezone || DEFAULT_EVENT_TIMEZONE,
          });
          if (item.event.startTime) icsParams.set('startTime', item.event.startTime);
          if (item.event.endTime) icsParams.set('endTime', item.event.endTime);
          if (item.event.venue) icsParams.set('venue', item.event.venue);

          const rsvpToken = signLinkToken({
            typ: 'rsvp',
            eventId: item.event.id,
            eventTitle: item.event.title,
            eventDate: item.event.startDate,
            eventStartTime: item.event.startTime,
            eventEndTime: item.event.endTime,
            eventVenue: item.event.venue,
            branchName: item.branchName,
            memberId: item.memberId,
            memberName: item.memberName,
            branchId: item.branchId,
            emailMasked: maskEmail(item.recipientEmail),
            exp: Math.floor(Date.now() / 1000) + 45 * 86400,
          });
          const prefsToken = signLinkToken({
            typ: 'prefs',
            memberId: item.memberId,
            memberName: item.memberName,
            branchId: item.branchId,
            emailMasked: maskEmail(item.recipientEmail),
            exp: Math.floor(Date.now() / 1000) + 90 * 86400,
          });

          const rendered = buildEventEmailHtml({
            event: item.event,
            church: item.church || null,
            branchName: item.branchName || 'GraceLove Chapel',
            recipientFirstName: item.firstName,
            variant: item.campaignType,
            changeSummary: item.changeSummary,
            logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
            rsvpUrl: `${baseUrl}/?rsvp=${encodeURIComponent(rsvpToken)}&event=${encodeURIComponent(item.event.id)}`,
            icsDownloadUrl: `${baseUrl}/api/calendar/ics?${icsParams.toString()}`,
            preferencesUrl: `${baseUrl}/?prefs=${encodeURIComponent(prefsToken)}`,
          });

          const outcome = await sendSingleEmailViaBrevo({
            to: item.recipientEmail.trim(),
            toName: item.memberName,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            replyTo: item.event.notificationSettings?.replyToEmail || item.event.contactEmail,
            icsContent,
            icsFilename: `${item.event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'event'}.ics`,
            idempotencyKey: `${item.campaignId}:${item.memberId}`,
            tags: ['gracelove-chapel', item.campaignType, 'queued-dispatch'],
          });

          if (outcome.quotaLimited) {
            quotaHit = true;
            return { id: item.id, status: 'deferred_quota' as const, error: outcome.error };
          }
          return {
            id: item.id,
            status: outcome.accepted ? ('sent' as const) : ('failed' as const),
            providerMessageId: outcome.providerMessageId,
            error: outcome.error,
          };
        })
      );

      for (const r of batch) {
        if (r.status === 'sent') newlySent += 1;
        results.push(r);
      }
      if (i + 5 < toSendNow.length) {
        await sleep(250);
      }
    }

    for (const deferred of toDefer) {
      results.push({ id: deferred.id, status: 'deferred_quota', error: `Deferred until ${nextResetAt}.` });
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + newlySent);

    res.json({
      provider: 'brevo',
      processedCount: toSendNow.length,
      acceptedCount: results.filter((r) => r.status === 'sent').length,
      failedCount: results.filter((r) => r.status === 'failed').length,
      remainingQueuedCount: results.filter((r) => r.status === 'deferred_quota').length,
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, BREVO_FREE_DAILY_LIMIT - quotaState.sentCount),
      nextResetAt,
      results,
    });
  });

  // 9. Verified Brevo Transactional Webhook (Bearer Token Auth via timingSafeEqual)
  app.post('/api/webhooks/email', (req, res) => {
    const cfg = getBrevoConfig();
    if (!cfg.webhookSecret) {
      res.status(503).json({
        error: 'Webhook bearer secret (EMAIL_WEBHOOK_SECRET) is not configured.',
      });
      return;
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const customSecretHeader = String(req.headers['x-webhook-secret'] || '').trim();
    const provided = bearerToken || customSecretHeader;

    if (!provided) {
      res.status(401).json({
        error: 'Missing webhook Authorization Bearer token.',
      });
      return;
    }

    if (!safeEquals(provided, cfg.webhookSecret)) {
      res.status(401).json({ error: 'Webhook authentication failed.' });
      return;
    }

    const body = req.body as {
      event?: string;
      'message-id'?: string;
      date?: string;
      ts_event?: number;
      reason?: string;
    };

    const eventName = String(body.event || 'unknown');
    const tsIso =
      typeof body.ts_event === 'number'
        ? new Date(body.ts_event * 1000).toISOString()
        : body.date || new Date().toISOString();
    const mappedUpdate = mapBrevoWebhookEvent(eventName, tsIso, body.reason);

    res.json({
      received: true,
      provider: 'brevo',
      event: eventName,
      messageId: body['message-id'] || null,
      mappedUpdate,
    });
  });

  // Mount Vite middlewares in development or static dist in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GraceLove Chapel server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
