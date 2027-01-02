import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  generateIcsContent,
  DEFAULT_EVENT_TIMEZONE,
} from './src/lib/calendarUtils';
import type ImageKit from '@imagekit/nodejs';
import {
  buildImageKitSignedAuthPayload,
  getOrCreateImageKitClient,
  parseImageKitConfig,
} from './src/lib/imagekitServerAuth.ts';
import {
  ALLOWED_AVATAR_MIME_TYPES,
  IMAGEKIT_FOLDER_PREFIX,
  MAX_AVATAR_FILE_BYTES,
  buildImageKitUploadTarget,
  extractImageKitFileId,
  formatImageKitFileIdentifier,
} from './src/lib/avatarUtils';
import {
  parseVapidConfig,
  sendWebPushNotification,
} from './src/lib/webPushServer.ts';
import {
  buildBirthdayAlertContent,
  getPublicOneSignalConfig,
  isCategoryAllowedForRole,
  parseOneSignalConfig,
  sendOneSignalNotification,
  type NotificationCategory,
} from './src/lib/onesignalServer.ts';
import {
  BREVO_ACCOUNT_ENDPOINT,
  BREVO_FREE_DAILY_LIMIT,
  BREVO_SENDERS_ENDPOINT,
  BREVO_SMTP_ENDPOINT,
  BREVO_WEBHOOKS_ENDPOINT,
  buildBrevoEmailPayload,
  buildEmailIdempotencyKey,
  canSafelyRetryStatus,
  deduplicateRecipients,
  getNextQuotaResetIso,
  getPriorityForCampaignType,
  getUtcDateKey,
  isConsumerFreemailDomain,
  planQuotaDispatch,
  type EmailSubmissionOutcome,
} from './src/lib/emailQuotaQueue';
import {
  getImageKitUsageSummarySql,
  markImageKitDeletedSql,
  recordImageKitEventSql,
} from './src/db/imagekitAssets.ts';
import {
  findDeliveryRecordById,
  findDeliveryRecordByKey,
  listDeliveryRecords,
  listWebhookEvents,
  processBrevoWebhookEventSql,
  upsertDeliveryRecord,
} from './src/db/emailDelivery.ts';
import { buildEventEmailHtml } from './src/lib/eventEmailTemplate';
import {
  DEFAULT_DEPARTMENT_INTERESTS,
  buildDepartmentMeetingEmailHtml,
  computeNextScheduledRunIso,
} from './src/lib/memberRegistration';
import {
  buildBirthdayIdempotencyKey,
  buildBirthdayNotificationDocId,
  computeBirthdayTiming,
  formatBirthdayNotificationContent,
  getAccraDateParts,
  notificationTypeForDaysBefore,
  resolveBirthdayRecipients,
} from './src/lib/birthdayUtils';
import {
  buildBirthdayEmailContent,
  getPublicBrevoStatus,
  isValidEmailAddress,
  parseBrevoConfig,
  sendBrevoEmail,
} from './src/lib/brevoServer';
import {
  deactivateDeviceTokenSql,
  findBirthdayLogByKeySql,
  getAllDisabledBirthdayRecipientUidsSql,
  getBirthdaySettingsSql,
  getUserNotificationPreferencesSql,
  listBirthdayLogsSql,
  listUserDeviceTokensSql,
  upsertBirthdayLogSql,
  deactivateDeviceTokensByIdsSql,
  getSqlBirthdaySnapshot,
  insertPushNotificationLogSql,
  listPushNotificationLogsSql,
  upsertBirthdaySettingsSql,
  upsertUserDeviceTokenSql,
  upsertUserNotificationPreferencesSql,
} from './src/db/birthdayNotifications.ts';
import {
  buildCommunicationEmailHtml,
  FOLLOWUP_TEMPLATE_VARIABLES,
  normalizeUserRole,
} from './src/lib/attendanceAutomations';
import {
  closeRegistrationBatchSql,
  createPublicQrSubmissionSql,
  createRegistrationBatchSql,
  ensureSqlUser,
  getActiveBranchByCodeSql,
  getBatchByTokenSql,
  getQrSubmissionByIdSql,
  insertActivityLogSql,
  listAllScheduledEmailsSql,
  listDueScheduledEmailsSql,
  listQrSubmissionsSql,
  recordAttendanceBatchSql,
  resolveScheduledEmailRecipientsSql,
  syncDepartmentMembershipSql,
  updateQrSubmissionStatusSql,
  updateScheduledEmailResultSql,
  upsertBranchDirectorySql,
  upsertScheduledEmailSql,
} from './src/db/qrAndEmails.ts';
import {
  ALL_ACTIVE_ROLES,
  authorizeCommunicationDispatch,
  authorizeDepartmentAccess,
  authorizeProfilePhotoMutation,
  authorizeRoleAndBranch,
  isBypassAdminAccessRole,
  isCallerApprovedStatus as isCallerApproved,
  STAFF_COMM_ROLES,
  STAFF_LEADERSHIP_ROLES,
  type CallerContext,
} from './src/lib/serverRbac.ts';
import {
  isSupabaseServerConfigured,
  resolveSupabaseCallerRole,
  verifySupabaseAccessToken,
} from './src/lib/supabaseServer.ts';
import {
  getOrSeedFollowUpTemplateSql,
  markMembersPresentSql,
  resetFollowUpTemplateSql,
  runAttendanceAutomationsSql,
  upsertFollowUpTemplateSql,
  upsertMemberSql,
  type MemberSqlSyncInput,
} from './src/db/membersAndAutomations.ts';
import {
  cascadeDeleteBranchSql,
  cascadeDeleteDepartmentSql,
  getBranchRecordsSummarySql,
} from './src/db/cascadeBranchDelete.ts';
import {
  createFollowUpLogSql,
  getMemberBranchInSql,
  listDepartmentReportsFilteredSql,
  listFollowUpLogsFilteredSql,
  listMembersGrowthSql,
  upsertDepartmentReportSql,
  upsertMemberGrowthSql,
} from './src/db/growthAndRetention.ts';
import {
  canEditMemberGrowthAccess,
  canViewMemberFinancialCommitment,
  validateDepartmentReportInput,
} from './src/lib/growthPipelineUtils.ts';
import {
  checkAdminAccessRateLimit,
  clearAdminAccessFailure,
  countActiveAdminSessionsSql,
  createAdminSessionSql,
  getAdminAccessConfigSql,
  getAdminAccessPanelDataSql,
  getValidAdminSessionSql,
  listAdminAccessAuditLogsSql,
  logAdminAccessAuditSql,
  recordAdminAccessFailure,
  revokeAdminSessionByTokenSql,
  revokeAllAdminSessionsSql,
  updateAdminAccessSettingsSql,
  verifyAdminAccessPassword,
} from './src/db/adminAccess.ts';
import {
  clampSessionDurationMinutes,
  isRoleBypassingAdminAccess,
  isRoleEligibleForAdminAccess,
  normalizeEmailAddress,
  sanitizeEligibleRoles,
  sanitizeEnabledSections,
  validateNewAdminPassword,
} from './src/lib/adminAccessUtils.ts';
import { isDefaultBranch } from './src/lib/branchUtils.ts';
import {
  createOrImportRegistrationsSql,
  deleteEventRegistrationSql,
  getEventRegistrationByIdSql,
  listEventRegistrationSummariesSql,
  listEventRegistrationsSql,
  updateEventRegistrationSql,
  upsertGoogleFormResponsesSql,
} from './src/db/eventRegistrations.ts';
import {
  inferPaymentStatusFromText,
  isValidGoogleFormId,
} from './src/lib/googleFormsUtils.ts';
import type {
  CampaignType,
  Church,
  ChurchEvent,
  EmailProviderStatus,
  EmailRecurrence,
  EventPaymentStatus,
  EventRegistrationAnswer,
  EventVerificationStatus,
} from './src/types/chms';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load public Firebase config IDs for JWT + Firestore role verification (zero IAM required)
let firebaseProjectId =
  (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
let firebaseDatabaseId =
  (
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID ||
    process.env.FIREBASE_DATABASE_ID ||
    '(default)'
  ).trim();
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (!firebaseProjectId && parsed.projectId) firebaseProjectId = parsed.projectId;
    if (parsed.firestoreDatabaseId) firebaseDatabaseId = parsed.firestoreDatabaseId;
  }
} catch {
  // Ignore missing optional local JSON when env vars provide Firebase project ID
}

// Signing key for auth/RSVP/preference links (AUTH_SECRET preferred, ephemeral random fallback)
const TOKEN_SECRET =
  process.env.AUTH_SECRET?.trim() ||
  process.env.EVENT_TOKEN_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  idToken?: string;
  authProvider?: 'firebase' | 'supabase';
}

interface AuthedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
}

// ------------------------------------------------------------------
// Transactional Email Provider Configuration (Brevo HTTPS API Only -> Console Queue Fallback)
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

function parseFromHeader(rawFrom: string, fallbackName: string, fallbackEmail: string) {
  const trimmed = rawFrom.trim();
  const bracketMatch = /^([^<>]+)<([^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)>$/.exec(trimmed);
  if (bracketMatch) {
    const name = bracketMatch[1].trim().replace(/^"|"$/g, '') || fallbackName;
    const email = bracketMatch[2].trim();
    return {
      senderName: name,
      senderEmail: email,
      fromHeader: `${name} <${email}>`,
    };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return {
      senderName: fallbackName,
      senderEmail: trimmed,
      fromHeader: `${fallbackName} <${trimmed}>`,
    };
  }
  const email = fallbackEmail.trim();
  return {
    senderName: fallbackName,
    senderEmail: email,
    fromHeader: email ? `${fallbackName} <${email}>` : '',
  };
}

function getEmailProviderConfig() {
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  const rawEmailFrom = (process.env.EMAIL_FROM || '').trim();
  const envSenderEmail = (process.env.EMAIL_FROM_ADDRESS || '').trim();
  const envSenderName = (process.env.EMAIL_FROM_NAME || 'GraceLove Chapel').trim();
  const webhookSecret = (process.env.EMAIL_WEBHOOK_SECRET || '').trim();
  const cronSecret = (process.env.CRON_SECRET || '').trim();

  // Brevo is the sole transactional email provider (300/day free plan)
  if (brevoKey) {
    const parsed = parseFromHeader(
      rawEmailFrom,
      envSenderName,
      envSenderEmail || 'gracelovechapelghana@gmail.com'
    );
    const senderEmail = parsed.senderEmail || envSenderEmail || 'gracelovechapelghana@gmail.com';
    return {
      provider: 'brevo' as const,
      apiKey: brevoKey,
      senderEmail,
      senderName: parsed.senderName || envSenderName,
      fromHeader: parsed.fromHeader || `${envSenderName} <${senderEmail}>`,
      webhookSecret,
      cronSecret,
      configured: Boolean(brevoKey && senderEmail),
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
      planLabel: 'Brevo Free Plan (300/day)',
    };
  }

  return {
    provider: 'console' as const,
    apiKey: '',
    senderEmail: envSenderEmail || null,
    senderName: envSenderName,
    fromHeader: '',
    webhookSecret,
    cronSecret,
    configured: false,
    dailyLimit: BREVO_FREE_DAILY_LIMIT,
    planLabel: 'Console Fallback (Queue Mode)',
  };
}

function buildPublicProviderStatus(): EmailProviderStatus {
  syncQuotaDay();
  const cfg = getEmailProviderConfig();
  const sentToday = quotaState.sentCount;
  const remainingToday = Math.max(0, cfg.dailyLimit - sentToday);
  const nextResetAt = getNextQuotaResetIso();

  if (!cfg.configured) {
    return {
      configured: false,
      provider: 'console',
      planLabel: cfg.planLabel,
      freePlanOnly: true,
      senderEmail: cfg.senderEmail,
      senderName: cfg.senderName || 'GraceLove Chapel',
      senderVerified: null,
      webhookConfigured: Boolean(cfg.webhookSecret),
      remindersConfigured: Boolean(cfg.cronSecret),
      dailyLimit: cfg.dailyLimit,
      sentToday,
      remainingToday,
      dateKey: quotaState.dateKey,
      nextResetAt,
      lastTestSentAt: quotaState.lastTestSentAt,
      message:
        'Console fallback mode is active (set BREVO_API_KEY and EMAIL_FROM in environment variables for live delivery). Scheduled emails and follow-ups queue cleanly.',
    };
  }

  return {
    configured: true,
    provider: 'brevo',
    planLabel: cfg.planLabel,
    freePlanOnly: true,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
    senderVerified: quotaState.senderVerified,
    webhookConfigured: Boolean(cfg.webhookSecret),
    remindersConfigured: Boolean(cfg.cronSecret),
    dailyLimit: cfg.dailyLimit,
    sentToday,
    remainingToday,
    dateKey: quotaState.dateKey,
    nextResetAt,
    lastTestSentAt: quotaState.lastTestSentAt,
    message: quotaState.lastTestSentAt
      ? `Brevo configured as ${cfg.fromHeader}. Free plan allowance: ${remainingToday} of ${cfg.dailyLimit} remaining today.`
      : `Brevo credentials detected for ${cfg.fromHeader}. Send a test email or trigger scheduled communications cleanly.`,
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
      idToken: token,
    };
  } catch {
    return null;
  }
}

async function resolveCallerRole(user: VerifiedFirebaseUser): Promise<CallerContext> {
  if (user.authProvider === 'supabase') {
    return resolveSupabaseCallerRole({
      uid: user.uid,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      accessToken: user.idToken || '',
    });
  }
  if (firebaseProjectId && user.idToken) {
    try {
      const dbSegment = encodeURIComponent(firebaseDatabaseId || '(default)');
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${dbSegment}/documents/users/${encodeURIComponent(user.uid)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${user.idToken}` },
      });
      if (resp.ok) {
        const docData = (await resp.json()) as {
          fields?: {
            role?: { stringValue?: string };
            accountStatus?: { stringValue?: string };
            branchIds?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
            departmentIds?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
          };
        };
        const rawRole = docData.fields?.role?.stringValue;
        const accountStatus = docData.fields?.accountStatus?.stringValue || 'pending';
        const branchIds = (docData.fields?.branchIds?.arrayValue?.values || [])
          .map((v) => v.stringValue || '')
          .filter(Boolean);
        const departmentIds = (docData.fields?.departmentIds?.arrayValue?.values || [])
          .map((v) => v.stringValue || '')
          .filter(Boolean);
        if (rawRole) {
          return {
            role: normalizeUserRole(rawRole),
            accountStatus,
            branchIds,
            departmentIds,
          };
        }
      }
    } catch {
      // Fallback below
    }
  }
  if (user.email.toLowerCase() === 'dennisarhinful04@gmail.com') {
    return { role: 'super_admin', accountStatus: 'active', branchIds: [], departmentIds: [] };
  }
  return { role: 'general_member', accountStatus: 'pending', branchIds: [], departmentIds: [] };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const firebaseUser = await verifyFirebaseIdToken(token);
  if (firebaseUser) {
    if (!firebaseUser.emailVerified) {
      res.status(401).json({ error: 'Invalid or unverified authentication token.' });
      return;
    }
    req.authUser = { ...firebaseUser, authProvider: 'firebase' };
    next();
    return;
  }
  if (isSupabaseServerConfigured()) {
    const supabaseUser = await verifySupabaseAccessToken(token);
    if (supabaseUser) {
      if (!supabaseUser.emailVerified) {
        res.status(401).json({ error: 'Invalid or unverified authentication token.' });
        return;
      }
      req.authUser = {
        uid: supabaseUser.uid,
        email: supabaseUser.email,
        name: supabaseUser.name,
        emailVerified: supabaseUser.emailVerified,
        idToken: supabaseUser.accessToken,
        authProvider: 'supabase',
      };
      next();
      return;
    }
  }
  res.status(401).json({ error: 'Invalid or unverified authentication token.' });
}

function extractCronCredential(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerSecret = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';
  const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
  const querySecret = typeof req.query.secret === 'string' ? req.query.secret.trim() : '';
  return headerSecret || querySecret || bearerSecret;
}

function isCronSecretValid(req: Request): boolean {
  const cfg = getEmailProviderConfig();
  if (!cfg.cronSecret) return false;
  const candidate = extractCronCredential(req);
  return Boolean(candidate && safeEquals(candidate, cfg.cronSecret));
}

async function requireAuthOrCron(req: AuthedRequest, res: Response, next: NextFunction) {
  if (isCronSecretValid(req)) {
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
  submissionOutcome: EmailSubmissionOutcome;
  httpStatus?: number;
  quotaLimited?: boolean;
  providerMessageId?: string;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendSingleEmail(args: {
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
  const cfg = getEmailProviderConfig();

  if (!cfg.configured) {
    console.log(
      `[Email Console Fallback] To: ${args.toName ? `${args.toName} <${args.to}>` : args.to} | Subject: ${args.subject}`
    );
    return {
      accepted: false,
      submissionOutcome: 'definite_rejection',
      error: 'Console fallback active (configure BREVO_API_KEY and EMAIL_FROM for live delivery).',
    };
  }

  // Sole Provider: Brevo Transactional HTTPS API (https://api.brevo.com/v3/smtp/email)
  const body = buildBrevoEmailPayload({
    senderEmail: cfg.senderEmail || '',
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

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(BREVO_SMTP_ENDPOINT, {
        method: 'POST',
        headers: {
          'api-key': cfg.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      });

      if (resp.ok || resp.status === 201 || resp.status === 202) {
        const data = (await resp.json().catch(() => ({}))) as { messageId?: string };
        return {
          accepted: true,
          submissionOutcome: 'accepted',
          httpStatus: resp.status,
          providerMessageId: data.messageId || undefined,
        };
      }

      const errText = await resp.text();
      const lowerErr = errText.toLowerCase();

      if (
        resp.status === 429 ||
        lowerErr.includes('limit') ||
        lowerErr.includes('quota') ||
        lowerErr.includes('credit') ||
        lowerErr.includes('too many')
      ) {
        return {
          accepted: false,
          submissionOutcome: 'quota_limited',
          httpStatus: resp.status,
          quotaLimited: true,
          error: `Brevo daily quota or rate limit reached (HTTP ${resp.status}). Message kept in queue for next reset.`,
        };
      }

      if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < 1) {
        await sleep(500);
        continue;
      }

      return {
        accepted: false,
        submissionOutcome: resp.status >= 500 ? 'temporary_error' : 'definite_rejection',
        httpStatus: resp.status,
        error: `Brevo HTTP ${resp.status}: ${errText.slice(0, 180)}`,
      };
    } catch (err) {
      // Do NOT blindly retry after a network timeout because Brevo may have already accepted the email and deducted a credit
      return {
        accepted: false,
        submissionOutcome: 'uncertain_timeout',
        error: `Uncertain delivery (network timeout reaching Brevo): ${err instanceof Error ? err.message : 'connection error'}. Check Brevo logs before retrying.`,
      };
    }
  }

  return {
    accepted: false,
    submissionOutcome: 'temporary_error',
    error: 'Brevo temporary server error. Safe to retry later.',
  };
}

// ------------------------------------------------------------------
// Express Application Factory (Shared by Local Server & Vercel Serverless)
// ------------------------------------------------------------------

function getImageKitConfig() {
  return parseImageKitConfig(process.env);
}

function getImageKitClient(): ImageKit | null {
  return getOrCreateImageKitClient(getImageKitConfig());
}

function extractImageKitServerError(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const obj = err as {
      message?: unknown;
      help?: unknown;
      error?: { message?: unknown; help?: unknown };
    };
    const innerMsg = typeof obj.error?.message === 'string' ? obj.error.message.trim() : '';
    const innerHelp = typeof obj.error?.help === 'string' ? obj.error.help.trim() : '';
    const topMsg = typeof obj.message === 'string' ? obj.message.trim() : '';
    const topHelp = typeof obj.help === 'string' ? obj.help.trim() : '';
    const base = innerMsg || topMsg || fallback;
    const help = innerHelp || topHelp;
    return help && !base.includes(help) ? `${base} (${help})` : base;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

// Profile photo authorization helper imported from ./src/lib/serverRbac.ts

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  // Safe CORS for Vercel / configured app origins
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const configuredAppUrl = (
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.VITE_PUBLIC_APP_URL ||
        process.env.APP_URL ||
        ''
      )
        .trim()
        .replace(/\/+$/, '');
      const allowedVercel = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin);
      const allowedLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
      if ((configuredAppUrl && origin === configuredAppUrl) || allowedVercel || allowedLocal) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,x-cron-secret,x-webhook-secret');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(
    express.json({
      limit: '2mb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  function resolveBaseUrl(req: Request): string {
    const publicEnvUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.VITE_PUBLIC_APP_URL ||
      process.env.APP_URL ||
      ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (/^https?:\/\//i.test(publicEnvUrl)) return publicEnvUrl;
    const proto =
      req.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
      (req.protocol === 'https' ? 'https' : 'http');
    const host =
      req.get('x-forwarded-host') ||
      req.get('host') ||
      (process.env.VERCEL_URL ? process.env.VERCEL_URL : `localhost:${PORT}`);
    return `${proto}://${host}`;
  }

  // 1. Public Email Provider & Free Quota Status (no secret leakage)
  app.get('/api/email/status', (_req, res) => {
    res.json(buildPublicProviderStatus());
  });

  // 2. Verify Live Email Provider Connection, Sender Auth & Brevo Webhook Registration
  app.post('/api/email/verify-connection', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !(STAFF_COMM_ROLES as readonly string[]).includes(caller.role)
    ) {
      res.status(403).json({
        connected: false,
        error: 'Only approved church leadership or staff can verify transactional email connections.',
      });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({
        connected: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Console fallback mode is active. Set BREVO_API_KEY and EMAIL_FROM in environment variables for live delivery.',
      });
      return;
    }

    try {
      const [accountResp, sendersResp, webhooksResp] = await Promise.all([
        fetch(BREVO_ACCOUNT_ENDPOINT, {
          headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(BREVO_SENDERS_ENDPOINT, {
          headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(`${BREVO_WEBHOOKS_ENDPOINT}?type=transactional`, {
          headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null),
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
          (s) => (s.email || '').trim().toLowerCase() === (cfg.senderEmail || '').toLowerCase()
        );
        if (match) {
          senderVerified = true;
          matchedSenderActive = Boolean(match.active);
        }
      }
      quotaState.senderVerified = senderVerified && matchedSenderActive;

      const expectedWebhookUrl = `${resolveBaseUrl(req)}/api/webhooks/email`;
      let registeredWebhooksCount = 0;
      let webhookRegisteredOnBrevo = false;
      let webhookMatchingUrl: string | null = null;
      if (webhooksResp && webhooksResp.ok) {
        const whData = (await webhooksResp.json().catch(() => ({}))) as {
          webhooks?: Array<{ url?: string; events?: string[] }>;
        };
        const list = Array.isArray(whData.webhooks) ? whData.webhooks : [];
        registeredWebhooksCount = list.length;
        const matchedWh = list.find((w) => {
          const u = (w.url || '').trim();
          return u === expectedWebhookUrl || u.endsWith('/api/webhooks/email');
        });
        if (matchedWh?.url) {
          webhookRegisteredOnBrevo = true;
          webhookMatchingUrl = matchedWh.url;
        }
      }

      const freePlanInfo = (account.plan || []).find((p) => p.type === 'free') || account.plan?.[0];
      const freemailWarning = isConsumerFreemailDomain(cfg.senderEmail);

      res.json({
        connected: true,
        provider: 'brevo',
        accountEmail: account.email || null,
        planType: freePlanInfo?.type || 'free',
        brevoReportedCredits: typeof freePlanInfo?.credits === 'number' ? freePlanInfo.credits : null,
        senderEmail: cfg.senderEmail,
        senderFound: senderVerified,
        senderActive: matchedSenderActive,
        isConsumerFreemailSender: freemailWarning,
        webhookSecretConfigured: Boolean(cfg.webhookSecret),
        webhookRegisteredOnBrevo,
        registeredWebhooksCount,
        webhookMatchingUrl,
        expectedWebhookUrl,
        dailyLimit: cfg.dailyLimit,
        message: matchedSenderActive
          ? freemailWarning
            ? `Connected to Brevo. Sender ${cfg.senderEmail} is active, but consumer email domains (like @gmail.com) may fail DMARC checks or land in spam. Consider verifying a custom domain for reliable inbox delivery.`
            : `Connected to Brevo. Sender ${cfg.senderEmail} is verified and active.`
          : `Connected to Brevo, but sender ${cfg.senderEmail} is not yet verified/active in your Brevo account.`,
      });
    } catch (err) {
      res.status(502).json({
        connected: false,
        error: err instanceof Error ? err.message : 'Unable to reach Brevo API.',
      });
    }
  });

  // 2b. Register or Sync Brevo Transactional Webhook with Bearer Auth (Super Admin only)
  app.post('/api/email/register-brevo-webhook', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (!isCallerApproved(caller.accountStatus) || caller.role !== 'super_admin') {
      res.status(403).json({ error: 'Only an approved Super Administrator can register Brevo webhooks.' });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({ error: 'Configure BREVO_API_KEY and EMAIL_FROM first.' });
      return;
    }
    if (!cfg.webhookSecret) {
      res.status(400).json({ error: 'Configure EMAIL_WEBHOOK_SECRET before registering the Brevo webhook.' });
      return;
    }

    const webhookUrl = `${resolveBaseUrl(req)}/api/webhooks/email`;
    const events = [
      'sent',
      'delivered',
      'hardBounce',
      'softBounce',
      'invalid',
      'blocked',
      'spam',
      'deferred',
      'error',
      'opened',
      'uniqueOpened',
      'click',
    ];

    try {
      const listResp = await fetch(`${BREVO_WEBHOOKS_ENDPOINT}?type=transactional`, {
        headers: { 'api-key': cfg.apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      const existingData = listResp.ok
        ? ((await listResp.json().catch(() => ({}))) as {
            webhooks?: Array<{ id?: number; url?: string }>;
          })
        : {};
      const existing = (existingData.webhooks || []).find((w) => (w.url || '').trim() === webhookUrl);

      const endpoint = existing?.id ? `${BREVO_WEBHOOKS_ENDPOINT}/${existing.id}` : BREVO_WEBHOOKS_ENDPOINT;
      const method = existing?.id ? 'PUT' : 'POST';

      const saveResp = await fetch(endpoint, {
        method,
        headers: {
          'api-key': cfg.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          url: webhookUrl,
          description: 'GraceLove Chapel ChMS Transactional Delivery Webhook',
          events,
          type: 'transactional',
          auth: {
            type: 'bearer',
            token: cfg.webhookSecret,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!saveResp.ok) {
        const errText = await saveResp.text();
        res.status(502).json({
          ok: false,
          error: `Brevo rejected webhook registration (HTTP ${saveResp.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }

      const saved = (await saveResp.json().catch(() => ({}))) as { id?: number };
      res.json({
        ok: true,
        updated: Boolean(existing?.id),
        webhookId: saved.id || existing?.id || null,
        url: webhookUrl,
        events,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to register Brevo webhook.',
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

  // 4. Sign revocable RSVP / Email Preferences link tokens (Approved Staff only)
  app.post('/api/tokens/sign', requireFirebaseAuth, async (req: AuthedRequest, res) => {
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

    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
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

  // 6. Send Single Test Preview Email (Authenticated Approved Admin only)
  app.post('/api/email/send-test', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (!isCallerApproved(caller.accountStatus) || !['super_admin', 'branch_pastor', 'general_secretary', 'department_head'].includes(caller.role)) {
      res.status(403).json({ error: 'Only approved church staff can send test emails.' });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Email delivery is in console fallback mode. Configure BREVO_API_KEY and EMAIL_FROM in environment secrets to send live test emails.',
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

    if (caller.role !== 'super_admin' && body.event?.branchId) {
      const branchPerm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.event.branchId);
      if (!branchPerm.allowed) {
        res.status(403).json({ error: branchPerm.reason || 'Branch permission denied.' });
        return;
      }
    }

    const effectiveSent = getEffectiveSentToday(body.sentTodayBaseline);
    if (effectiveSent >= cfg.dailyLimit) {
      res.status(429).json({
        code: 'DAILY_QUOTA_EXCEEDED',
        error: `Free daily limit (${cfg.dailyLimit}/day) has been reached. Sending resumes at ${getNextQuotaResetIso()} (00:00 GMT).`,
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

    const result = await sendSingleEmail({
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
        error: result.error || 'Email provider rejected the test message.',
      });
      return;
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSent) + 1;
    quotaState.lastTestSentAt = new Date().toISOString();

    res.json({
      accepted: true,
      provider: cfg.provider,
      providerMessageId: result.providerMessageId,
      to: recipientEmail,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      dailyLimit: cfg.dailyLimit,
    });
  });

  // 7. Privacy-Preserving Campaign Dispatch with Free-Tier Quota & Queue Overflow
  app.post('/api/email/send-campaign', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !['super_admin', 'branch_pastor', 'general_secretary', 'department_head'].includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church staff can dispatch event email campaigns.' });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error:
          'Email delivery is in console fallback mode. Configure BREVO_API_KEY and EMAIL_FROM to dispatch live event campaigns.',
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
      versionTag?: string | number;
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

    if (caller.role !== 'super_admin') {
      const eventPerm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.event.branchId);
      if (!eventPerm.allowed) {
        res.status(403).json({ error: eventPerm.reason || 'You cannot dispatch campaigns outside your assigned branch.' });
        return;
      }
      const unauthorizedRecipient = body.recipients.find(
        (r) => !r.branchId || !caller.branchIds.includes(r.branchId)
      );
      if (unauthorizedRecipient) {
        res.status(403).json({ error: 'Campaign recipients include members outside your assigned branch.' });
        return;
      }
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
    const remainingStart = Math.max(0, cfg.dailyLimit - effectiveSentStart);
    const nextResetAt = getNextQuotaResetIso();
    const { priorityRank } = getPriorityForCampaignType(body.campaignType);

    // Server-side validation + case-insensitive deduplication before calling Brevo
    const { unique: uniqueRecipients, skippedInvalid, skippedDuplicate } = deduplicateRecipients(
      body.recipients
    );

    const recipients = uniqueRecipients.map((r, idx) => ({
      ...r,
      email: r.email.trim().toLowerCase(),
      priorityRank,
      queuedAt: `${new Date().toISOString()}-${String(idx).padStart(5, '0')}`,
      idempotencyKey: buildEmailIdempotencyKey(
        body.event!.id,
        r.memberId || r.email.trim().toLowerCase(),
        body.campaignType!,
        body.versionTag ?? (body.event!.calendarSequence || 0)
      ),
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
      status: 'accepted' | 'failed' | 'deferred_quota' | 'skipped';
      providerMessageId?: string;
      submissionOutcome?: EmailSubmissionOutcome;
      idempotencyKey?: string;
      error?: string;
    }> = [];

    let quotaHitMidBatch = false;
    let newlySent = 0;
    let skippedAlreadyProcessed = 0;

    // Send individually in bounded batches of 5 (no BCC/CC leaks, honors free daily cap strictly)
    const BATCH_SIZE = 5;
    for (let i = 0; i < toSendNow.length; i += BATCH_SIZE) {
      if (quotaHitMidBatch || effectiveSentStart + newlySent >= cfg.dailyLimit) {
        const remainingSlice = toSendNow.slice(i);
        for (const deferred of remainingSlice) {
          await upsertDeliveryRecord({
            idempotencyKey: deferred.idempotencyKey,
            campaignId: body.campaignId,
            eventId: body.event!.id,
            branchId: deferred.branchId,
            memberId: deferred.memberId,
            memberName: deferred.memberName,
            recipientEmail: deferred.email,
            notificationType: body.campaignType,
            provider: cfg.provider,
            status: 'deferred',
            submissionOutcome: 'quota_limited',
            failureReason: `Queued until ${nextResetAt} (free daily limit reached).`,
          }).catch(() => undefined);
          results.push({
            memberId: deferred.memberId,
            status: 'deferred_quota',
            idempotencyKey: deferred.idempotencyKey,
            error: `Queued until ${nextResetAt} (free daily limit reached).`,
          });
        }
        break;
      }

      const slice = toSendNow.slice(i, i + BATCH_SIZE);
      const batchOutcomes = await Promise.all(
        slice.map(async (recipient) => {
          // Check persistent idempotency ledger before consuming a Brevo credit
          const existingRec = await findDeliveryRecordByKey(recipient.idempotencyKey).catch(() => null);
          if (
            existingRec &&
            (existingRec.status === 'accepted' ||
              existingRec.status === 'sent' ||
              existingRec.status === 'delivered' ||
              existingRec.status === 'processing' ||
              existingRec.submissionOutcome === 'uncertain_timeout')
          ) {
            skippedAlreadyProcessed += 1;
            return {
              memberId: recipient.memberId,
              status: 'skipped' as const,
              providerMessageId: existingRec.providerMessageId || undefined,
              idempotencyKey: recipient.idempotencyKey,
              error: `Skipped duplicate send (already ${existingRec.status}).`,
            };
          }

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

          await upsertDeliveryRecord({
            idempotencyKey: recipient.idempotencyKey,
            campaignId: body.campaignId,
            eventId: body.event!.id,
            branchId: recipient.branchId,
            memberId: recipient.memberId,
            memberName: recipient.memberName,
            recipientEmail: recipient.email,
            notificationType: body.campaignType,
            provider: cfg.provider,
            status: 'processing',
          }).catch(() => undefined);

          const outcome = await sendSingleEmail({
            to: recipient.email,
            toName: recipient.memberName,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            replyTo: body.event!.notificationSettings?.replyToEmail || body.event!.contactEmail,
            icsContent,
            icsFilename: `${body.event!.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'event'}.ics`,
            idempotencyKey: recipient.idempotencyKey,
            tags: ['gracelove-chapel', body.campaignType!],
          });

          if (outcome.quotaLimited) {
            quotaHitMidBatch = true;
            await upsertDeliveryRecord({
              idempotencyKey: recipient.idempotencyKey,
              campaignId: body.campaignId,
              eventId: body.event!.id,
              branchId: recipient.branchId,
              memberId: recipient.memberId,
              memberName: recipient.memberName,
              recipientEmail: recipient.email,
              notificationType: body.campaignType,
              provider: cfg.provider,
              status: 'deferred',
              submissionOutcome: 'quota_limited',
              failureReason: outcome.error || '',
            }).catch(() => undefined);
            return {
              memberId: recipient.memberId,
              status: 'deferred_quota' as const,
              submissionOutcome: outcome.submissionOutcome,
              idempotencyKey: recipient.idempotencyKey,
              error: outcome.error,
            };
          }

          const nowIso = new Date().toISOString();
          // API acceptance is strictly recorded as 'accepted' — NEVER 'delivered' (requires webhook confirmation)
          await upsertDeliveryRecord({
            idempotencyKey: recipient.idempotencyKey,
            providerMessageId: outcome.providerMessageId,
            campaignId: body.campaignId,
            eventId: body.event!.id,
            branchId: recipient.branchId,
            memberId: recipient.memberId,
            memberName: recipient.memberName,
            recipientEmail: recipient.email,
            notificationType: body.campaignType,
            provider: cfg.provider,
            status: outcome.accepted ? 'accepted' : 'failed',
            submissionOutcome: outcome.submissionOutcome,
            failureReason: outcome.error || '',
            sentAt: outcome.accepted ? nowIso : '',
          }).catch(() => undefined);

          return {
            memberId: recipient.memberId,
            status: outcome.accepted ? ('accepted' as const) : ('failed' as const),
            providerMessageId: outcome.providerMessageId,
            submissionOutcome: outcome.submissionOutcome,
            idempotencyKey: recipient.idempotencyKey,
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
      await upsertDeliveryRecord({
        idempotencyKey: deferred.idempotencyKey,
        campaignId: body.campaignId,
        eventId: body.event!.id,
        branchId: deferred.branchId,
        memberId: deferred.memberId,
        memberName: deferred.memberName,
        recipientEmail: deferred.email,
        notificationType: body.campaignType,
        provider: cfg.provider,
        status: 'deferred',
        submissionOutcome: 'quota_limited',
        failureReason: `Queued until ${nextResetAt} (free daily limit reached).`,
      }).catch(() => undefined);
      results.push({
        memberId: deferred.memberId,
        status: 'deferred_quota',
        idempotencyKey: deferred.idempotencyKey,
        error: `Queued until ${nextResetAt} (free daily limit reached).`,
      });
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + newlySent);

    const acceptedCount = results.filter((r) => r.status === 'accepted').length;
    const queuedCount = results.filter((r) => r.status === 'deferred_quota').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;
    const skippedCount = skippedInvalid + skippedDuplicate + skippedAlreadyProcessed;

    res.json({
      provider: cfg.provider,
      campaignId: body.campaignId,
      acceptedCount,
      queuedCount,
      failedCount,
      skippedCount,
      skippedInvalid,
      skippedDuplicate: skippedDuplicate + skippedAlreadyProcessed,
      dailyLimit: cfg.dailyLimit,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      nextResetAt,
      results,
    });
  });

  // 8. Drain Prioritized Deferred Queue (Authenticated Admin OR x-cron-secret)
  app.post('/api/email/process-queue', requireAuthOrCron, async (req: AuthedRequest, res) => {
    let caller: CallerContext | null = null;
    if (req.authUser) {
      caller = await resolveCallerRole(req.authUser);
      if (
        !isCallerApproved(caller.accountStatus) ||
        !(STAFF_LEADERSHIP_ROLES as readonly string[]).includes(caller.role)
      ) {
        res.status(403).json({ error: 'Only approved church leadership can process deferred email queues.' });
        return;
      }
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'Email provider is not configured yet. Queued messages remain preserved.',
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

    if (caller && caller.role !== 'super_admin') {
      const unauthorizedItem = body.items.find(
        (item) => !item.branchId || !caller!.branchIds.includes(item.branchId)
      );
      if (unauthorizedItem) {
        res.status(403).json({ error: 'Queue items include branches outside your assigned scope.' });
        return;
      }
    }

    const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
    const remainingStart = Math.max(0, cfg.dailyLimit - effectiveSentStart);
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
      if (quotaHit || effectiveSentStart + newlySent >= cfg.dailyLimit) {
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

          const outcome = await sendSingleEmail({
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
      provider: cfg.provider,
      processedCount: toSendNow.length,
      acceptedCount: results.filter((r) => r.status === 'sent').length,
      failedCount: results.filter((r) => r.status === 'failed').length,
      remainingQueuedCount: results.filter((r) => r.status === 'deferred_quota').length,
      dailyLimit: cfg.dailyLimit,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      nextResetAt,
      results,
    });
  });

  // 9. Verified Email Provider Transactional Webhook (Persists to Cloud SQL idempotently)
  app.post('/api/webhooks/email', async (req, res) => {
    const cfg = getEmailProviderConfig();
    if (!cfg.webhookSecret) {
      res.status(503).json({
        error: 'Webhook secret (EMAIL_WEBHOOK_SECRET) is not configured.',
      });
      return;
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const customSecretHeader = String(req.headers['x-webhook-secret'] || '').trim();
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const provided = bearerToken || customSecretHeader || queryToken;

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

    const rawEvents = Array.isArray(req.body) ? req.body : [req.body];
    if (rawEvents.length === 0 || rawEvents.length > 100) {
      res.status(400).json({ error: 'Invalid webhook event payload.' });
      return;
    }

    try {
      const processed = [];
      for (const raw of rawEvents) {
        if (!raw || typeof raw !== 'object') continue;
        const body = raw as Record<string, unknown>;
        const eventName = String(body.event || 'unknown').slice(0, 64);
        const tsIso =
          typeof body.ts_event === 'number'
            ? new Date(body.ts_event * 1000).toISOString()
            : typeof body.date === 'string' && body.date
            ? body.date
            : new Date().toISOString();
        const messageId =
          typeof body['message-id'] === 'string'
            ? body['message-id']
            : typeof body.messageId === 'string'
            ? body.messageId
            : '';
        const email = typeof body.email === 'string' ? body.email : '';
        const reason = typeof body.reason === 'string' ? body.reason : '';

        const outcome = await processBrevoWebhookEventSql({
          provider: cfg.provider,
          eventName,
          messageId,
          email,
          timestampIso: tsIso,
          reason,
          payload: body,
        });
        processed.push(outcome);
      }

      res.json({
        received: true,
        provider: cfg.provider,
        processedCount: processed.length,
        duplicatesSkipped: processed.filter((p) => p.duplicate).length,
        matchedCount: processed.filter((p) => p.matched).length,
        events: processed.map((p) => ({
          event: p.eventName,
          duplicate: p.duplicate,
          matched: p.matched,
          mappedUpdate: p.mappedUpdate,
        })),
      });
    } catch (err) {
      console.error('Failed to persist email webhook event:', err);
      res.status(500).json({ error: 'Failed to store webhook event.' });
    }
  });

  // 9a-ik. ImageKit Profile Photograph Signed Auth, Verification, Deletion & Usage
  const handleImageKitAuth = async (req: AuthedRequest, res: Response) => {
    const ik = getImageKitClient();
    const ikCfg = getImageKitConfig();
    if (!ik || !ikCfg.configured) {
      res.status(503).json({
        code: 'IMAGEKIT_NOT_CONFIGURED',
        missingVars: ikCfg.missingVars,
        invalidVars: ikCfg.invalidVars,
        error:
          'ImageKit profile image hosting is not configured on the server. Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY, and IMAGEKIT_URL_ENDPOINT.',
      });
      return;
    }

    const source =
      req.method === 'GET'
        ? (req.query as Record<string, unknown>)
        : ((req.body || {}) as Record<string, unknown>);

    const rawOwnerType = source.ownerType !== undefined ? String(source.ownerType).trim() : '';
    const ownerType =
      rawOwnerType === 'member'
        ? 'member'
        : rawOwnerType === 'user' || (req.method === 'GET' && !rawOwnerType)
          ? 'user'
          : '';
    const ownerId =
      String(source.ownerId || (req.method === 'GET' && ownerType === 'user' ? req.authUser!.uid : '')).trim();
    const branchId = String(source.branchId || '').trim();
    const rawMime = String(source.mimeType || (req.method === 'GET' ? 'image/webp' : '')).trim().toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const rawFileSize = source.fileSize;
    const hasExplicitFileSize = rawFileSize !== undefined && rawFileSize !== null && String(rawFileSize).trim() !== '';
    const fileSize = hasExplicitFileSize ? Number(rawFileSize) : 0;

    if (!ownerType || !ownerId) {
      res.status(400).json({ error: 'ownerType and ownerId are required.' });
      return;
    }

    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeProfilePhotoMutation(caller, req.authUser!.uid, {
      ownerType,
      ownerId,
      branchId,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    if (!(ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(mimeType)) {
      res.status(400).json({ error: 'Only JPG, JPEG, PNG, and WebP profile images are allowed.' });
      return;
    }

    if (req.method !== 'GET' || hasExplicitFileSize) {
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_AVATAR_FILE_BYTES) {
        res.status(413).json({ error: 'Profile image must be greater than 0 bytes and at most 5 MB.' });
        return;
      }
    }

    try {
      const extParam = typeof source.extension === 'string' ? source.extension : undefined;
      const target = buildImageKitUploadTarget(
        ownerType,
        ownerId,
        Date.now(),
        extParam || (mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp')
      );
      const authPayload = buildImageKitSignedAuthPayload({
        client: ik,
        config: ikCfg,
        target,
        ownerType,
      });

      res.json(authPayload);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not prepare ImageKit upload signature.',
      });
    }
  };

  app.post('/api/imagekit/auth', requireFirebaseAuth, handleImageKitAuth);
  app.get('/api/imagekit/auth', requireFirebaseAuth, handleImageKitAuth);
  app.post('/api/imagekit-auth', requireFirebaseAuth, handleImageKitAuth);
  app.get('/api/imagekit-auth', requireFirebaseAuth, handleImageKitAuth);

  app.post('/api/imagekit/verify-upload', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const ik = getImageKitClient();
    const ikCfg = getImageKitConfig();
    if (!ik || !ikCfg.configured) {
      res.status(503).json({
        code: 'IMAGEKIT_NOT_CONFIGURED',
        missingVars: ikCfg.missingVars,
        invalidVars: ikCfg.invalidVars,
        error: 'ImageKit is not configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as {
      fileId?: string;
      ownerType?: 'user' | 'member';
      ownerId?: string;
      branchId?: string;
      mimeType?: string;
    };

    const fileId = String(body.fileId || '').trim();
    const ownerType = body.ownerType === 'member' ? 'member' : body.ownerType === 'user' ? 'user' : '';
    const ownerId = String(body.ownerId || '').trim();
    const branchId = String(body.branchId || '').trim();

    if (!fileId || !/^[a-zA-Z0-9_-]{6,120}$/.test(fileId) || !ownerType || !ownerId) {
      res.status(400).json({ error: 'Valid fileId, ownerType, and ownerId are required.' });
      return;
    }

    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeProfilePhotoMutation(caller, req.authUser!.uid, {
      ownerType,
      ownerId,
      branchId,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    try {
      const details = await ik.files.get(fileId);
      const filePath = String(details.filePath || '');
      const url = String(details.url || '');
      const sizeBytes = Number(details.size || 0);

      if (!filePath.startsWith(`${IMAGEKIT_FOLDER_PREFIX}/`)) {
        res.status(403).json({ error: 'Uploaded file path is outside the GraceLove Chapel media folder.' });
        return;
      }
      if (!/^https:\/\/.+/i.test(url)) {
        res.status(502).json({ error: 'ImageKit returned an invalid delivery URL.' });
        return;
      }
      if (sizeBytes <= 0 || sizeBytes > MAX_AVATAR_FILE_BYTES) {
        await ik.files.delete(fileId).catch(() => undefined);
        res.status(413).json({ error: 'Uploaded image exceeds the 5 MB maximum file size.' });
        return;
      }

      const photoStoragePath = formatImageKitFileIdentifier(details.fileId || fileId);
      await recordImageKitEventSql({
        fileId: details.fileId || fileId,
        ownerType,
        ownerId,
        branchId: branchId || 'headquarters',
        fileName: String(details.name || ''),
        mimeType: body.mimeType || 'image/webp',
        sizeBytes,
        url,
        status: 'uploaded',
        uploadedByUid: req.authUser!.uid,
      });

      res.json({
        verified: true,
        fileId: details.fileId || fileId,
        photoURL: url,
        photoStoragePath,
        sizeBytes,
        filePath,
      });
    } catch (err) {
      const detail = extractImageKitServerError(err, 'Could not verify uploaded file with ImageKit.');
      await recordImageKitEventSql({
        fileId,
        ownerType,
        ownerId,
        branchId: branchId || 'headquarters',
        status: 'failed',
        errorMessage: detail,
        uploadedByUid: req.authUser!.uid,
      });
      res.status(502).json({
        error: detail,
      });
    }
  });

  app.post('/api/imagekit/record-failure', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    const body = (req.body || {}) as {
      ownerType?: 'user' | 'member';
      ownerId?: string;
      branchId?: string;
      fileName?: string;
      mimeType?: string;
      sizeBytes?: number;
      errorMessage?: string;
    };
    const ownerType = body.ownerType === 'member' ? 'member' : 'user';
    const ownerId = String(body.ownerId || req.authUser!.uid).trim();
    const branchId = String(body.branchId || '').trim();
    const perm = authorizeProfilePhotoMutation(caller, req.authUser!.uid, {
      ownerType,
      ownerId,
      branchId,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }
    await recordImageKitEventSql({
      ownerType,
      ownerId,
      branchId: branchId || 'headquarters',
      fileName: String(body.fileName || ''),
      mimeType: String(body.mimeType || ''),
      sizeBytes: Number(body.sizeBytes || 0),
      status: 'failed',
      errorMessage: String(body.errorMessage || 'Upload failed'),
      uploadedByUid: req.authUser!.uid,
    });
    res.json({ ok: true });
  });

  app.post('/api/imagekit/delete', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      fileIdOrPath?: string;
      ownerType?: 'user' | 'member';
      ownerId?: string;
      branchId?: string;
    };

    const fileId = extractImageKitFileId(body.fileIdOrPath);
    if (!fileId) {
      res.json({ ok: true, deleted: false, reason: 'No ImageKit file identifier present.' });
      return;
    }

    const ownerType = body.ownerType === 'member' ? 'member' : body.ownerType === 'user' ? 'user' : '';
    const ownerId = String(body.ownerId || '').trim();
    const branchId = String(body.branchId || '').trim();

    if (!ownerType || !ownerId) {
      res.status(400).json({ error: 'ownerType and ownerId are required.' });
      return;
    }

    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeProfilePhotoMutation(caller, req.authUser!.uid, {
      ownerType,
      ownerId,
      branchId,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    const ik = getImageKitClient();
    if (!ik) {
      res.status(503).json({ code: 'IMAGEKIT_NOT_CONFIGURED', error: 'ImageKit is not configured.' });
      return;
    }

    try {
      const details = await ik.files.get(fileId);
      const filePath = String(details.filePath || '');
      if (!filePath.startsWith(`${IMAGEKIT_FOLDER_PREFIX}/`)) {
        res.status(403).json({ error: 'Refused to delete a file outside the GraceLove Chapel folder.' });
        return;
      }
      await ik.files.delete(fileId);
      await markImageKitDeletedSql(fileId);
      res.json({ ok: true, deleted: true, fileId });
    } catch (err) {
      const detail = extractImageKitServerError(err, 'Could not delete ImageKit file.');
      const msg = detail.toLowerCase();
      if (msg.includes('does not exist') || msg.includes('not found') || msg.includes('404')) {
        await markImageKitDeletedSql(fileId);
        res.json({ ok: true, deleted: false, alreadyMissing: true, fileId });
        return;
      }
      res.status(502).json({
        error: detail,
      });
    }
  });

  app.get('/api/imagekit/usage', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !['super_admin', 'branch_pastor'].includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church administrators can view ImageKit usage metrics.' });
      return;
    }

    const ikCfg = getImageKitConfig();
    const ik = getImageKitClient();
    const sqlSummary = await getImageKitUsageSummarySql();

    let activeFilesCount = 0;
    let totalSizeBytes = 0;
    let userPhotoCount = 0;
    let memberPhotoCount = 0;
    let apiReachable = false;
    let apiError: string | null = null;

    if (ik && ikCfg.configured) {
      try {
        const listed = await ik.assets.list({
          type: 'file',
          path: IMAGEKIT_FOLDER_PREFIX,
          limit: 1000,
        });
        const files = Array.isArray(listed) ? listed : [];
        apiReachable = true;
        activeFilesCount = files.length;
        for (const f of files) {
          const item = f as { size?: number; filePath?: string };
          totalSizeBytes += Number(item.size || 0);
          const fp = String(item.filePath || '');
          if (fp.includes('/users/')) userPhotoCount += 1;
          else if (fp.includes('/members/')) memberPhotoCount += 1;
        }
      } catch (err) {
        apiError = extractImageKitServerError(err, 'Could not query ImageKit Media Library.');
      }
    }

    res.json({
      ok: true,
      configured: ikCfg.configured,
      apiReachable,
      apiError,
      planLabel: 'ImageKit Free Plan (No automatic paid upgrades)',
      urlEndpoint: ikCfg.urlEndpoint || null,
      folderPrefix: IMAGEKIT_FOLDER_PREFIX,
      activeFilesCount,
      totalSizeBytes,
      userPhotoCount,
      memberPhotoCount,
      sqlSummary,
      privacyNote:
        'ImageKit Free CDN delivery URLs are publicly readable to anyone holding the exact URL. All upload authorizations, replacements, deletions, and member/user records remain strictly authenticated and role-restricted.',
    });
  });

  // 9b. Delivery Records & Webhook Event History (Approved Staff only)
  app.get('/api/email/delivery-records', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !['super_admin', 'branch_pastor', 'general_secretary', 'department_head'].includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church staff can view email delivery logs.' });
      return;
    }

    const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : undefined;
    const campaignId = typeof req.query.campaignId === 'string' ? req.query.campaignId.trim() : undefined;
    const limitParam = Number(req.query.limit || 250);

    try {
      const [records, webhookEvents] = await Promise.all([
        listDeliveryRecords({ eventId, campaignId, limit: limitParam }),
        listWebhookEvents(60),
      ]);
      const filteredRecords =
        caller.role === 'super_admin'
          ? records
          : records.filter((r) => r.branchId === 'all' || caller.branchIds.includes(r.branchId));

      res.json({
        ok: true,
        records: filteredRecords,
        webhookEvents: caller.role === 'super_admin' ? webhookEvents : [],
      });
    } catch (err) {
      console.error('Failed to query email delivery records:', err);
      res.status(500).json({ error: 'Failed to load email delivery records.' });
    }
  });

  // 9c. Safe Retry for Eligible Failed / Deferred Email Records (Never blindly retries accepted/uncertain)
  app.post('/api/email/retry-failed', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !['super_admin', 'branch_pastor', 'general_secretary'].includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church leadership can retry failed emails.' });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'Configure BREVO_API_KEY and EMAIL_FROM before retrying emails.',
      });
      return;
    }

    const body = req.body as {
      recordId?: number;
      idempotencyKey?: string;
      event?: ChurchEvent;
      church?: Church | null;
      branchName?: string;
      sentTodayBaseline?: number;
    };

    const record = body.recordId
      ? await findDeliveryRecordById(Number(body.recordId)).catch(() => null)
      : body.idempotencyKey
      ? await findDeliveryRecordByKey(String(body.idempotencyKey)).catch(() => null)
      : null;

    if (!record) {
      res.status(404).json({ error: 'Delivery record not found.' });
      return;
    }

    if (
      caller.role !== 'super_admin' &&
      record.branchId !== 'all' &&
      !caller.branchIds.includes(record.branchId)
    ) {
      res.status(403).json({ error: 'You cannot retry emails outside your assigned branch.' });
      return;
    }

    if (!canSafelyRetryStatus(record.status as Parameters<typeof canSafelyRetryStatus>[0], record.submissionOutcome)) {
      res.status(409).json({
        error: `Cannot safely retry record in status "${record.status}"${
          record.submissionOutcome === 'uncertain_timeout'
            ? ' (uncertain network timeout — verify in Brevo logs first to avoid duplicate sends).'
            : '.'
        }`,
      });
      return;
    }

    const effectiveSent = getEffectiveSentToday(body.sentTodayBaseline);
    if (effectiveSent >= cfg.dailyLimit) {
      res.status(429).json({
        code: 'DAILY_QUOTA_EXCEEDED',
        error: `Daily free limit (${cfg.dailyLimit}/day) reached. Try again after 00:00 GMT.`,
      });
      return;
    }

    if (!body.event?.title || !body.event?.startDate) {
      res.status(400).json({ error: 'Event details are required to render the retry email.' });
      return;
    }

    const baseUrl = resolveBaseUrl(req);
    const rendered = buildEventEmailHtml({
      event: body.event,
      church: body.church || null,
      branchName: body.branchName || 'GraceLove Chapel',
      recipientFirstName: (record.memberName || 'Member').split(' ')[0] || 'Member',
      variant: (record.notificationType as CampaignType) || 'invitation',
      logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
    });

    const outcome = await sendSingleEmail({
      to: record.recipientEmail,
      toName: record.memberName || undefined,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      replyTo: body.event.notificationSettings?.replyToEmail || body.event.contactEmail,
      idempotencyKey: `${record.idempotencyKey}:retry${record.attemptCount + 1}`,
      tags: ['gracelove-chapel', 'safe-retry'],
    });

    const nowIso = new Date().toISOString();
    const updated = await upsertDeliveryRecord({
      idempotencyKey: record.idempotencyKey,
      providerMessageId: outcome.providerMessageId || record.providerMessageId,
      recipientEmail: record.recipientEmail,
      provider: cfg.provider,
      status: outcome.accepted ? 'accepted' : outcome.quotaLimited ? 'deferred' : 'failed',
      submissionOutcome: outcome.submissionOutcome,
      failureReason: outcome.error || '',
      attemptCount: record.attemptCount + 1,
      sentAt: outcome.accepted ? nowIso : record.sentAt,
    });

    if (outcome.accepted) {
      quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSent) + 1;
    }

    res.json({
      ok: outcome.accepted,
      record: updated,
      error: outcome.error || null,
    });
  });

  // 9d. Best-Effort Account Approval / Rejection / Suspension / Role Change Email
  app.post('/api/email/notify-account-status', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (!isCallerApproved(caller.accountStatus) || !['super_admin', 'branch_pastor'].includes(caller.role)) {
      res.status(403).json({ error: 'Only approved Head Pastors or Branch Pastors can send account status notifications.' });
      return;
    }

    const cfg = getEmailProviderConfig();
    if (!cfg.configured) {
      res.json({ sent: false, reason: 'Email provider not configured; access change still succeeded.' });
      return;
    }

    const body = req.body as {
      toEmail?: string;
      displayName?: string;
      status?: string;
      roleLabel?: string;
      branchNames?: string[];
      reason?: string;
    };

    const toEmail = (body.toEmail || '').trim().toLowerCase();
    if (!EMAIL_RE.test(toEmail)) {
      res.json({ sent: false, reason: 'No valid recipient email provided.' });
      return;
    }

    const name = (body.displayName || 'Team Member').slice(0, 120);
    const status = String(body.status || 'updated').toLowerCase();
    const roleLabel = String(body.roleLabel || 'Member').slice(0, 80);
    const branchList = Array.isArray(body.branchNames) && body.branchNames.length > 0
      ? body.branchNames.slice(0, 10).join(', ')
      : 'Headquarters / Assigned Scope';
    const note = body.reason ? String(body.reason).trim().slice(0, 260) : '';
    const appUrl = resolveBaseUrl(req);

    const escapeHtmlText = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const safeName = escapeHtmlText(name);
    const safeRole = escapeHtmlText(roleLabel);
    const safeBranches = escapeHtmlText(branchList);
    const safeNote = escapeHtmlText(note);
    const safeAppUrl = escapeHtmlText(appUrl);

    let subject = 'GraceLove Chapel — Account Access Update';
    let heading = 'Account Access Updated';
    let messageHtml = `Your account access on the GraceLove Chapel Management System has been updated to ${safeRole}.`;
    let messageText = `Your account access on the GraceLove Chapel Management System has been updated to ${roleLabel}.`;

    if (status === 'approved' || status === 'active') {
      subject = 'Welcome to GraceLove Chapel — Your Account Is Approved';
      heading = 'Your Account Has Been Approved';
      messageHtml = `Your GraceLove Chapel Management System account has been approved. You have been assigned the role of <strong>${safeRole}</strong> (${safeBranches}). You can now sign in and access your authorized modules.`;
      messageText = `Your GraceLove Chapel Management System account has been approved. Role: ${roleLabel} (${branchList}). You can now sign in and access your authorized modules.`;
    } else if (status === 'rejected') {
      subject = 'GraceLove Chapel — Account Access Request Update';
      heading = 'Account Request Not Approved';
      messageHtml = `Thank you for registering with the GraceLove Chapel Management System. At this time, your access request has not been approved.${safeNote ? `<br/><br/><strong>Reason:</strong> ${safeNote}` : ''}`;
      messageText = `Thank you for registering with the GraceLove Chapel Management System. At this time, your access request has not been approved.${note ? ` Reason: ${note}` : ''}`;
    } else if (status === 'suspended') {
      subject = 'GraceLove Chapel — Account Access Suspended';
      heading = 'Account Access Suspended';
      messageHtml = `Your access to the GraceLove Chapel Management System has been suspended.${safeNote ? `<br/><br/><strong>Reason:</strong> ${safeNote}` : ''} Please contact your Branch Pastor or church headquarters if you have questions.`;
      messageText = `Your access to the GraceLove Chapel Management System has been suspended.${note ? ` Reason: ${note}` : ''} Please contact your Branch Pastor or church headquarters if you have questions.`;
    }

    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #E2E8E2;border-radius:12px;overflow:hidden;background:#FFFFFF;">
        <div style="background:#06602B;padding:24px 28px;border-bottom:4px solid #FEBF29;">
          <h1 style="margin:0;color:#FFFFFF;font-size:20px;">GraceLove Chapel</h1>
          <p style="margin:4px 0 0;color:#FEBF29;font-size:12px;">Reaping Souls for Christ</p>
        </div>
        <div style="padding:28px;color:#172B18;line-height:1.6;font-size:14px;">
          <h2 style="margin:0 0 12px;font-size:18px;color:#06602B;">${escapeHtmlText(heading)}</h2>
          <p style="margin:0 0 12px;">Hello ${safeName},</p>
          <p style="margin:0 0 20px;">${messageHtml}</p>
          ${status === 'approved' || status === 'active'
            ? `<a href="${safeAppUrl}" style="display:inline-block;background:#06602B;color:#FFFFFF;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:8px;">Open GraceLove Chapel Portal</a>`
            : ''}
        </div>
        <div style="padding:16px 28px;background:#F5F7F5;border-top:1px solid #E2E8E2;font-size:11px;color:#64748B;">
          GraceLove Chapel Management System · Automated Access Notification
        </div>
      </div>
    `;
    const text = `GraceLove Chapel — ${heading}\n\nHello ${name},\n\n${messageText}\n\nPortal: ${appUrl}`;

    const result = await sendSingleEmail({
      to: toEmail,
      toName: name,
      subject,
      html,
      text,
      idempotencyKey: `acct-status:${toEmail}:${status}:${Date.now()}`,
      tags: ['gracelove-chapel', 'account-status'],
    });

    res.json({
      sent: result.accepted,
      providerMessageId: result.providerMessageId || null,
      reason: result.error || null,
    });
  });

  // 10. Automated Department Meeting Email Dispatcher (Brevo / Console Queue)
  app.post('/api/emails/send-department', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const cfg = getEmailProviderConfig();

    const body = req.body as {
      scheduleId?: string;
      branchId?: string;
      branchName?: string;
      departmentId?: string;
      departmentName?: string;
      subject?: string;
      message?: string;
      meetingDate?: string;
      meetingTime?: string;
      venue?: string;
      sentTodayBaseline?: number;
      recipients?: Array<{ name: string; email: string }>;
    };

    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }
    const deptPerm = authorizeDepartmentAccess(caller, body.departmentId);
    if (!deptPerm.allowed) {
      res.status(403).json({ error: deptPerm.reason || 'Department permission denied.' });
      return;
    }

    if (
      !body.departmentName ||
      !body.subject ||
      !body.message ||
      !body.meetingDate ||
      !Array.isArray(body.recipients)
    ) {
      res.status(400).json({ error: 'Department, subject, message, meetingDate, and recipients are required.' });
      return;
    }

    const validRecipients = body.recipients.filter((r) => EMAIL_RE.test((r.email || '').trim()));
    if (validRecipients.length === 0) {
      res.json({
        provider: cfg.provider,
        sentCount: 0,
        failedCount: 0,
        queuedCount: 0,
        message: 'No active department members or leaders with valid email addresses were found.',
      });
      return;
    }

    if (!cfg.configured) {
      for (const r of validRecipients) {
        console.log(
          `[Department Email Console Fallback] To: ${r.name} <${r.email}> | Subject: ${body.subject}`
        );
      }
      res.json({
        provider: 'console',
        sentCount: 0,
        failedCount: 0,
        queuedCount: validRecipients.length,
        dailyLimit: cfg.dailyLimit,
        sentToday: quotaState.sentCount,
        remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
        nextResetAt: getNextQuotaResetIso(),
        message:
          'Console fallback active (set BREVO_API_KEY and EMAIL_FROM for live delivery). Reminder queued safely.',
      });
      return;
    }

    const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
    const remainingStart = Math.max(0, cfg.dailyLimit - effectiveSentStart);
    const sendable = validRecipients.slice(0, remainingStart);
    const deferredCount = Math.max(0, validRecipients.length - sendable.length);
    const baseUrl = resolveBaseUrl(req);

    let sentCount = 0;
    let failedCount = 0;
    let quotaHit = false;

    for (let i = 0; i < sendable.length; i += 5) {
      if (quotaHit || effectiveSentStart + sentCount >= cfg.dailyLimit) {
        break;
      }
      const slice = sendable.slice(i, i + 5);
      const outcomes = await Promise.all(
        slice.map(async (recipient, idx) => {
          const rendered = buildDepartmentMeetingEmailHtml({
            departmentName: body.departmentName!.slice(0, 120),
            branchName: (body.branchName || 'GraceLove Chapel').slice(0, 120),
            subject: body.subject!.slice(0, 140),
            message: body.message!.slice(0, 2000),
            meetingDate: body.meetingDate!.slice(0, 20),
            meetingTime: (body.meetingTime || 'TBA').slice(0, 20),
            venue: body.venue ? body.venue.slice(0, 160) : undefined,
            recipientName: recipient.name || 'Member',
            logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
          });
          return sendSingleEmail({
            to: recipient.email.trim(),
            toName: recipient.name || undefined,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            idempotencyKey: `dept:${body.scheduleId || 'adhoc'}:${Date.now()}:${i + idx}`,
            tags: ['gracelove-chapel', 'department-reminder'],
          });
        })
      );

      for (const o of outcomes) {
        if (o.accepted) sentCount += 1;
        else if (o.quotaLimited) quotaHit = true;
        else failedCount += 1;
      }
      if (i + 5 < sendable.length) {
        await sleep(250);
      }
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + sentCount);
    const totalDeferred = Math.max(deferredCount, validRecipients.length - sentCount - failedCount);

    res.json({
      provider: cfg.provider,
      sentCount,
      failedCount,
      queuedCount: totalDeferred,
      dailyLimit: cfg.dailyLimit,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      nextResetAt: getNextQuotaResetIso(),
    });
  });

  // ------------------------------------------------------------------
  // Public QR Self-Registration Endpoints (100% Unauthenticated — NEVER 401)
  // ------------------------------------------------------------------

  function isSqlBatchOpen(status: string, expiresAt: string | null): boolean {
    const normalized = (status || '').toUpperCase();
    if (normalized !== 'OPEN' && normalized !== 'ACTIVE') return false;
    if (expiresAt) {
      const expMs = Date.parse(expiresAt);
      if (!Number.isNaN(expMs) && expMs <= Date.now()) return false;
    }
    return true;
  }

  // Public Batch QR lookup: returns 404 (not found), 410 (closed/expired), or 200
  app.get('/api/public/register/batch/:token', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!token || !/^[a-zA-Z0-9_-]{3,128}$/.test(token)) {
      res.status(404).json({
        ok: false,
        code: 'BATCH_NOT_FOUND',
        error: 'This QR registration link is invalid or unavailable.',
      });
      return;
    }

    try {
      const batch = await getBatchByTokenSql(token);
      if (!batch) {
        res.status(404).json({
          ok: false,
          code: 'BATCH_NOT_FOUND',
          error: 'This QR registration session was not found.',
        });
        return;
      }

      if (batch.branchStatus !== 'active') {
        res.status(410).json({
          ok: false,
          code: 'BRANCH_INACTIVE',
          error: 'Registration for this branch is currently closed.',
        });
        return;
      }

      if (!isSqlBatchOpen(batch.status, batch.expiresAt)) {
        res.status(410).json({
          ok: false,
          code: 'BATCH_CLOSED',
          error: 'This QR registration session has closed or expired.',
        });
        return;
      }

      res.json({
        ok: true,
        mode: 'batch',
        token: batch.token,
        title: batch.title,
        branchId: batch.branchId,
        branchCode: batch.branchCode,
        branchName: batch.branchName,
        expiresAt: batch.expiresAt,
        departmentNames:
          batch.departmentNames.length > 0
            ? batch.departmentNames
            : [...DEFAULT_DEPARTMENT_INTERESTS],
      });
    } catch {
      res.status(503).json({
        ok: false,
        code: 'REGISTRY_UNAVAILABLE',
        error: 'Registration service is temporarily unavailable. Please try again shortly.',
      });
    }
  });

  // Public Batch QR submit: returns 404/410 on invalid/closed token, 400 on invalid input, 200/201 on save
  app.post('/api/public/register/batch/:token', async (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!token || !/^[a-zA-Z0-9_-]{3,128}$/.test(token)) {
      res.status(404).json({
        ok: false,
        code: 'BATCH_NOT_FOUND',
        error: 'This QR registration link is invalid.',
      });
      return;
    }

    const body = (req.body || {}) as {
      fullName?: string;
      phone?: string;
      email?: string;
      gender?: string;
      departmentOfInterest?: string;
    };

    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const genderRaw = String(body.gender || 'unspecified').toLowerCase();
    const gender = genderRaw === 'male' || genderRaw === 'female' ? genderRaw : 'unspecified';
    const departmentOfInterest = String(body.departmentOfInterest || '').trim().slice(0, 100);

    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Please enter your full name.' });
      return;
    }
    if (phone.replace(/\D+/g, '').length < 6) {
      res.status(400).json({ ok: false, error: 'Please enter a valid phone number.' });
      return;
    }
    if (email && !EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address or leave it blank.' });
      return;
    }

    try {
      const batch = await getBatchByTokenSql(token);
      if (!batch) {
        res.status(404).json({
          ok: false,
          code: 'BATCH_NOT_FOUND',
          error: 'This QR registration session was not found.',
        });
        return;
      }
      if (batch.branchStatus !== 'active' || !isSqlBatchOpen(batch.status, batch.expiresAt)) {
        res.status(410).json({
          ok: false,
          code: 'BATCH_CLOSED',
          error: 'This QR registration session has closed or expired.',
        });
        return;
      }

      const saved = await createPublicQrSubmissionSql({
        source: 'BATCH_QR',
        branchId: batch.branchId,
        branchCode: batch.branchCode,
        batchToken: batch.token,
        fullName,
        phone,
        email,
        gender,
        departmentOfInterest,
      });

      res.status(saved.duplicate ? 200 : 201).json({
        ok: true,
        id: saved.submissionId,
        referenceCode: saved.referenceCode,
        branchName: batch.branchName,
        batchTitle: batch.title,
        duplicate: saved.duplicate,
        duplicateReason: saved.duplicateReason || null,
        submittedAtIso: saved.submittedAtIso,
      });
    } catch {
      res.status(503).json({
        ok: false,
        code: 'SUBMISSION_FAILED',
        error: 'Unable to save registration right now. Please try again.',
      });
    }
  });

  // Public Single Branch QR lookup: returns 404 if invalid/inactive, 200 otherwise
  app.get('/api/public/register/single', async (req, res) => {
    const branchCode = String(req.query.branch || '').trim().toUpperCase();
    if (!branchCode || !/^[A-Z0-9-]{2,32}$/.test(branchCode)) {
      res.status(404).json({
        ok: false,
        code: 'BRANCH_NOT_FOUND',
        error: 'This branch QR code is invalid or unavailable.',
      });
      return;
    }

    try {
      const branch = await getActiveBranchByCodeSql(branchCode);
      if (!branch) {
        res.status(404).json({
          ok: false,
          code: 'BRANCH_NOT_FOUND',
          error: 'This branch QR code is not active or does not exist.',
        });
        return;
      }

      res.json({
        ok: true,
        mode: 'single',
        branchId: branch.branchId,
        branchCode: branch.branchCode,
        branchName: branch.branchName,
        departmentNames:
          branch.departmentNames.length > 0
            ? branch.departmentNames
            : [...DEFAULT_DEPARTMENT_INTERESTS],
      });
    } catch {
      res.status(503).json({
        ok: false,
        code: 'REGISTRY_UNAVAILABLE',
        error: 'Registration service is temporarily unavailable. Please try again shortly.',
      });
    }
  });

  // Public Single Branch QR submit: returns 404 on invalid branch, 400 on bad input, 200/201 on save
  app.post('/api/public/register/single', async (req, res) => {
    const body = (req.body || {}) as {
      branchCode?: string;
      fullName?: string;
      phone?: string;
      email?: string;
      gender?: string;
      departmentOfInterest?: string;
    };

    const branchCode = String(body.branchCode || '').trim().toUpperCase();
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const genderRaw = String(body.gender || 'unspecified').toLowerCase();
    const gender = genderRaw === 'male' || genderRaw === 'female' ? genderRaw : 'unspecified';
    const departmentOfInterest = String(body.departmentOfInterest || '').trim().slice(0, 100);

    if (!branchCode || !/^[A-Z0-9-]{2,32}$/.test(branchCode)) {
      res.status(404).json({
        ok: false,
        code: 'BRANCH_NOT_FOUND',
        error: 'This branch QR code is invalid or unavailable.',
      });
      return;
    }
    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Please enter your full name.' });
      return;
    }
    if (phone.replace(/\D+/g, '').length < 6) {
      res.status(400).json({ ok: false, error: 'Please enter a valid phone number.' });
      return;
    }
    if (email && !EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address or leave it blank.' });
      return;
    }

    try {
      const branch = await getActiveBranchByCodeSql(branchCode);
      if (!branch) {
        res.status(404).json({
          ok: false,
          code: 'BRANCH_NOT_FOUND',
          error: 'This branch QR code is not active or does not exist.',
        });
        return;
      }

      const saved = await createPublicQrSubmissionSql({
        source: 'SINGLE_QR',
        branchId: branch.branchId,
        branchCode: branch.branchCode,
        fullName,
        phone,
        email,
        gender,
        departmentOfInterest,
      });

      res.status(saved.duplicate ? 200 : 201).json({
        ok: true,
        id: saved.submissionId,
        referenceCode: saved.referenceCode,
        branchName: branch.branchName,
        duplicate: saved.duplicate,
        duplicateReason: saved.duplicateReason || null,
        submittedAtIso: saved.submittedAtIso,
      });
    } catch {
      res.status(503).json({
        ok: false,
        code: 'SUBMISSION_FAILED',
        error: 'Unable to save registration right now. Please try again.',
      });
    }
  });

  // ------------------------------------------------------------------
  // Protected Admin Cloud SQL Mirror Routes (Leadership Auth Required)
  // ------------------------------------------------------------------

  app.post('/api/admin/qr/sync-branch', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      branchId?: string;
      name?: string;
      code?: string;
      status?: string;
      departmentNames?: string[];
    };
    if (!body.branchId || !body.name || !body.code) {
      res.status(400).json({ error: 'branchId, name, and code are required.' });
      return;
    }
    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, body.branchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }
    try {
      const row = await upsertBranchDirectorySql({
        branchId: body.branchId,
        name: body.name,
        code: body.code,
        status: body.status || 'active',
        departmentNames: Array.isArray(body.departmentNames) ? body.departmentNames : [],
      });
      res.json({ ok: true, branch: row });
    } catch {
      res.status(500).json({ error: 'Failed to sync branch directory.' });
    }
  });

  // Protected Cascade Deletion & Records Summary for Custom Branches (Head Pastor Only)
  app.get('/api/branches/:id/records-summary', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (caller.role !== 'super_admin') {
      res.status(403).json({ error: 'Only the Head Pastor can view branch deletion summaries.' });
      return;
    }
    const targetBranchId = (req.params.id || '').trim();
    if (!targetBranchId) {
      res.status(400).json({ error: 'Branch ID is required.' });
      return;
    }
    try {
      const summary = await getBranchRecordsSummarySql(targetBranchId);
      if (!summary) {
        res.json({
          branchId: targetBranchId,
          name: targetBranchId,
          code: '',
          isDefault: isDefaultBranch({ branchId: targetBranchId }),
          status: 'active',
          notInSql: true,
          counts: {
            members: 0,
            departments: 0,
            attendanceRecords: 0,
            financialRecords: 0,
            followUpLogs: 0,
            departmentReports: 0,
            paymentTransactions: 0,
            scheduledEmails: 0,
            registrationBatches: 0,
            qrSubmissions: 0,
            departmentMemberships: 0,
            totalRecords: 0,
          },
        });
        return;
      }
      res.json(summary);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to retrieve branch record summary.',
      });
    }
  });

  app.delete('/api/branches/:id', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    if (caller.role !== 'super_admin') {
      res.status(403).json({ error: 'Only the Head Pastor can delete branches.' });
      return;
    }
    const targetBranchId = (req.params.id || '').trim();
    if (!targetBranchId) {
      res.status(400).json({ error: 'Branch ID is required.' });
      return;
    }
    // Always protect default branches (KNUST and Duase) even if missing from SQL
    if (isDefaultBranch({ branchId: targetBranchId })) {
      res.status(403).json({ error: 'Default branches (KNUST and Duase) cannot be deleted.' });
      return;
    }
    try {
      const summary = await getBranchRecordsSummarySql(targetBranchId);
      if (!summary) {
        res.json({
          success: true,
          branchId: targetBranchId,
          name: targetBranchId,
          notInSql: true,
          deletedCounts: {
            members: 0,
            departments: 0,
            attendanceRecords: 0,
            financialRecords: 0,
            followUpLogs: 0,
            departmentReports: 0,
            paymentTransactions: 0,
            scheduledEmails: 0,
            registrationBatches: 0,
            qrSubmissions: 0,
            departmentMemberships: 0,
            activityLogs: 0,
            totalDeleted: 0,
          },
        });
        return;
      }
      if (summary.isDefault) {
        res.status(403).json({ error: 'Default branches (KNUST and Duase) cannot be deleted.' });
        return;
      }
      const result = await cascadeDeleteBranchSql(targetBranchId, {
        uid: req.authUser?.uid,
        email: req.authUser?.email,
        name: req.authUser?.name,
      });
      res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to delete branch.';
      const status = msg.includes('Default branches') ? 403 : 500;
      res.status(status).json({ error: msg });
    }
  });

  // Cascade Deletion for Departments (Head Pastor, Branch Pastor, or General Secretary in authorized branch)
  app.delete('/api/departments/:id', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const caller = await resolveCallerRole(req.authUser!);
    const allowedRoles = ['super_admin', 'branch_pastor', 'general_secretary'];
    if (!isCallerApproved(caller.accountStatus) || !allowedRoles.includes(caller.role)) {
      res.status(403).json({ error: 'You do not have permission to delete departments.' });
      return;
    }
    const departmentId = (req.params.id || '').trim();
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
    if (!departmentId) {
      res.status(400).json({ error: 'Department ID is required.' });
      return;
    }
    if (caller.role !== 'super_admin') {
      if (!branchId || !caller.branchIds.includes(branchId)) {
        res.status(403).json({ error: 'You may only delete departments within your assigned branch.' });
        return;
      }
    }
    try {
      const result = await cascadeDeleteDepartmentSql(departmentId, branchId || undefined);
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete department.',
      });
    }
  });

  app.post('/api/admin/qr/batches', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      token?: string;
      branchId?: string;
      branchName?: string;
      branchCode?: string;
      title?: string;
      expiresAt?: string | null;
    };
    if (!body.token || !body.branchId || !body.branchName || !body.branchCode || !body.title) {
      res.status(400).json({ error: 'token, branchId, branchName, branchCode, and title are required.' });
      return;
    }
    const caller = await resolveCallerRole(req.authUser!);
    const perm = authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, body.branchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }
    try {
      const row = await createRegistrationBatchSql({
        token: body.token,
        branchId: body.branchId,
        branchName: body.branchName,
        branchCode: body.branchCode,
        title: body.title,
        expiresAt: body.expiresAt || null,
        createdByUid: req.authUser?.uid,
        createdByEmail: req.authUser?.email,
        createdByName: req.authUser?.name,
      });
      res.status(201).json({ ok: true, batch: row });
    } catch {
      res.status(500).json({ error: 'Failed to sync registration batch.' });
    }
  });

  app.patch('/api/admin/qr/batches/:token/close', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const token = String(req.params.token || '').trim();
    if (!token) {
      res.status(400).json({ error: 'Batch token is required.' });
      return;
    }
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !(STAFF_LEADERSHIP_ROLES as readonly string[]).includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church leadership can close QR registration batches.' });
      return;
    }
    try {
      if (caller.role !== 'super_admin') {
        const existing = await getBatchByTokenSql(token);
        if (existing && !caller.branchIds.includes(existing.branchId)) {
          res.status(403).json({ error: 'You cannot close QR batches outside your assigned branch.' });
          return;
        }
      }
      const row = await closeRegistrationBatchSql(token);
      res.json({ ok: true, batch: row });
    } catch {
      res.status(500).json({ error: 'Failed to close registration batch.' });
    }
  });

  app.get('/api/admin/qr/submissions', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const batchToken = req.query.batchToken ? String(req.query.batchToken).trim() : undefined;
    const branchId = req.query.branchId ? String(req.query.branchId).trim() : undefined;
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !(STAFF_LEADERSHIP_ROLES as readonly string[]).includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church leadership can view QR registration submissions.' });
      return;
    }
    if (caller.role !== 'super_admin') {
      if (branchId && branchId !== 'all' && !caller.branchIds.includes(branchId)) {
        res.status(403).json({ error: 'You cannot view QR submissions outside your assigned branch.' });
        return;
      }
      if (caller.branchIds.length === 0) {
        res.json({ ok: true, submissions: [] });
        return;
      }
    }
    try {
      const submissions = await listQrSubmissionsSql({
        batchToken,
        branchId: branchId && branchId !== 'all' ? branchId : undefined,
      });
      const scoped =
        caller.role === 'super_admin'
          ? submissions
          : submissions.filter((s) => caller.branchIds.includes(s.branchId));
      res.json({ ok: true, submissions: scoped });
    } catch {
      res.status(500).json({ error: 'Failed to load QR submissions.' });
    }
  });

  app.post(
    '/api/admin/qr/submissions/:submissionId/status',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const submissionId = String(req.params.submissionId || '').trim();
      const body = (req.body || {}) as {
        status?: 'pending' | 'imported' | 'duplicate_flagged' | 'dismissed';
        importedMemberId?: string;
      };
      if (
        !submissionId ||
        !body.status ||
        !['pending', 'imported', 'duplicate_flagged', 'dismissed'].includes(body.status)
      ) {
        res.status(400).json({ error: 'Valid submissionId and status are required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      if (
        !isCallerApproved(caller.accountStatus) ||
        !(STAFF_LEADERSHIP_ROLES as readonly string[]).includes(caller.role)
      ) {
        res.status(403).json({ error: 'Only approved church leadership can update QR submission statuses.' });
        return;
      }
      try {
        if (caller.role !== 'super_admin') {
          const existing = await getQrSubmissionByIdSql(submissionId);
          if (!existing) {
            res.status(404).json({ error: 'QR submission not found.' });
            return;
          }
          if (!caller.branchIds.includes(existing.branchId)) {
            res.status(403).json({ error: 'You cannot update QR submissions outside your assigned branch.' });
            return;
          }
        }
        const updated = await updateQrSubmissionStatusSql({
          submissionId,
          status: body.status,
          importedMemberId: body.importedMemberId,
        });
        res.json({ ok: true, submission: updated });
      } catch {
        res.status(500).json({ error: 'Failed to update QR submission status.' });
      }
    }
  );

  app.post(
    '/api/admin/departments/sync-membership',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const body = (req.body || {}) as {
        membershipId?: string;
        branchId?: string;
        branchName?: string;
        branchCode?: string;
        departmentId?: string;
        departmentName?: string;
        memberId?: string;
        memberName?: string;
        memberEmail?: string;
        roleLabel?: string;
      };
      if (
        !body.membershipId ||
        !body.branchId ||
        !body.departmentId ||
        !body.departmentName ||
        !body.memberId ||
        !body.memberName
      ) {
        res.status(400).json({ error: 'Missing required membership fields.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
      if (!perm.allowed) {
        res.status(403).json({ error: perm.reason || 'Permission denied.' });
        return;
      }
      const deptPerm = authorizeDepartmentAccess(caller, body.departmentId);
      if (!deptPerm.allowed) {
        res.status(403).json({ error: deptPerm.reason || 'Department permission denied.' });
        return;
      }
      try {
        const row = await syncDepartmentMembershipSql({
          membershipId: body.membershipId,
          branchId: body.branchId,
          branchName: body.branchName,
          branchCode: body.branchCode,
          departmentId: body.departmentId,
          departmentName: body.departmentName,
          memberId: body.memberId,
          memberName: body.memberName,
          memberEmail: body.memberEmail,
          roleLabel: body.roleLabel,
        });
        res.json({ ok: true, membership: row });
      } catch {
        res.status(500).json({ error: 'Failed to sync department membership.' });
      }
    }
  );

  app.post(
    '/api/admin/departments/attendance-records',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const body = (req.body || {}) as {
        branchId?: string;
        branchName?: string;
        branchCode?: string;
        departmentId?: string;
        departmentName?: string;
        sessionDate?: string;
        serviceTitle?: string;
        entries?: Array<{
          memberId: string;
          memberName: string;
          status: 'present' | 'absent' | 'excused';
        }>;
      };
      if (
        !body.branchId ||
        !body.departmentId ||
        !body.departmentName ||
        !body.sessionDate ||
        !Array.isArray(body.entries)
      ) {
        res.status(400).json({ error: 'Missing required attendance roll call fields.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
      if (!perm.allowed) {
        res.status(403).json({ error: perm.reason || 'Permission denied.' });
        return;
      }
      const deptPerm = authorizeDepartmentAccess(caller, body.departmentId);
      if (!deptPerm.allowed) {
        res.status(403).json({ error: deptPerm.reason || 'Department permission denied.' });
        return;
      }
      try {
        const saved = await recordAttendanceBatchSql({
          branchId: body.branchId,
          branchName: body.branchName,
          branchCode: body.branchCode,
          departmentId: body.departmentId,
          departmentName: body.departmentName,
          sessionDate: body.sessionDate,
          serviceTitle: body.serviceTitle || 'Department Meeting',
          recordedByUid: req.authUser?.uid,
          recordedByEmail: req.authUser?.email,
          recordedByName: req.authUser?.name,
          entries: body.entries.filter(
            (e) =>
              e.memberId &&
              e.memberName &&
              ['present', 'absent', 'excused'].includes(e.status)
          ),
        });
        res.json({ ok: true, ...saved });
      } catch {
        res.status(500).json({ error: 'Failed to record attendance batch.' });
      }
    }
  );

  app.post(
    '/api/admin/members/sync',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const body = (req.body || {}) as Partial<MemberSqlSyncInput>;
      if (!body.id || !body.memberCode || !body.branchId || !body.firstName || !body.lastName) {
        res.status(400).json({ error: 'id, memberCode, branchId, firstName, and lastName are required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      const perm = authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, body.branchId);
      if (!perm.allowed) {
        res.status(403).json({ error: perm.reason || 'Permission denied.' });
        return;
      }
      try {
        const row = await upsertMemberSql({
          id: body.id,
          memberCode: body.memberCode,
          branchId: body.branchId,
          branchName: body.branchName,
          branchCode: body.branchCode,
          firstName: body.firstName,
          lastName: body.lastName,
          gender: body.gender,
          phone: body.phone,
          email: body.email,
          registrationSource: body.registrationSource,
          departmentOfInterest: body.departmentOfInterest,
          status: body.status,
          joinDate: body.joinDate,
          lastAttendedAt: body.lastAttendedAt,
          oneMonthFollowupSentAt: body.oneMonthFollowupSentAt,
          createdByUid: req.authUser?.uid,
          createdByEmail: req.authUser?.email,
          createdByName: req.authUser?.name,
        });
        res.json({ ok: true, member: row });
      } catch {
        res.status(500).json({ error: 'Failed to sync member record.' });
      }
    }
  );

  app.post(
    '/api/admin/members/mark-present',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const body = (req.body || {}) as {
        branchId?: string;
        branchName?: string;
        branchCode?: string;
        departmentId?: string;
        departmentName?: string;
        sessionDate?: string;
        serviceTitle?: string;
        entries?: Array<{ memberId: string; memberName: string; status: 'present' | 'absent' | 'excused' }>;
      };
      if (!body.branchId || !Array.isArray(body.entries) || body.entries.length === 0) {
        res.status(400).json({ error: 'branchId and entries are required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
      if (!perm.allowed) {
        res.status(403).json({ error: perm.reason || 'Permission denied.' });
        return;
      }
      if (body.departmentId) {
        const deptPerm = authorizeDepartmentAccess(caller, body.departmentId);
        if (!deptPerm.allowed) {
          res.status(403).json({ error: deptPerm.reason || 'Department permission denied.' });
          return;
        }
      }
      try {
        const validEntries = body.entries.filter(
          (e) => e.memberId && e.memberName && ['present', 'absent', 'excused'].includes(e.status)
        );
        const batchSaved = await recordAttendanceBatchSql({
          branchId: body.branchId,
          branchName: body.branchName,
          branchCode: body.branchCode,
          departmentId: body.departmentId || '',
          departmentName: body.departmentName || '',
          sessionDate: body.sessionDate || new Date().toISOString().slice(0, 10),
          serviceTitle: body.serviceTitle || 'Sunday Service Check-In',
          recordedByUid: req.authUser?.uid,
          recordedByEmail: req.authUser?.email,
          recordedByName: req.authUser?.name,
          entries: validEntries,
        });
        const presentIds = validEntries.filter((e) => e.status === 'present').map((e) => e.memberId);
        const presentRes = await markMembersPresentSql({
          memberIds: presentIds,
          attendedAtIso: body.sessionDate,
        });
        res.json({ ok: true, ...batchSaved, ...presentRes });
      } catch {
        res.status(500).json({ error: 'Failed to record member check-in.' });
      }
    }
  );

  app.post(
    '/api/admin/department-emails/sync',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      const body = (req.body || {}) as {
        scheduleKey?: string;
        branchId?: string;
        branchName?: string;
        branchCode?: string;
        departmentId?: string;
        departmentName?: string;
        audienceType?: string;
        includeInactive?: boolean;
        sourceType?: string;
        recipientCount?: number;
        recipientEmails?: Array<{ name: string; email: string }>;
        subject?: string;
        message?: string;
        meetingDate?: string;
        meetingTime?: string;
        venue?: string;
        recurrence?: string;
        nextRunAt?: string;
        status?: string;
        lastError?: string;
        lastSentCount?: number;
      };
      if (
        !body.scheduleKey ||
        !body.branchId ||
        !body.subject ||
        !body.nextRunAt
      ) {
        res.status(400).json({ error: 'Missing required scheduled email fields.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser!);
      const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, body.branchId);
      if (!perm.allowed) {
        res.status(403).json({ error: perm.reason || 'Permission denied.' });
        return;
      }
      if (body.departmentId) {
        const deptPerm = authorizeDepartmentAccess(caller, body.departmentId);
        if (!deptPerm.allowed) {
          res.status(403).json({ error: deptPerm.reason || 'Department permission denied.' });
          return;
        }
      }
      try {
        const row = await upsertScheduledEmailSql({
          scheduleKey: body.scheduleKey,
          branchId: body.branchId,
          branchName: body.branchName || 'GraceLove Chapel',
          branchCode: body.branchCode,
          departmentId: body.departmentId || '',
          departmentName: body.departmentName || '',
          audienceType: body.audienceType || (body.departmentId ? 'department' : 'all_active'),
          includeInactive: Boolean(body.includeInactive),
          sourceType: body.sourceType || 'department_reminder',
          recipientCount: body.recipientCount,
          recipientEmails: body.recipientEmails,
          subject: body.subject,
          message: body.message || '',
          meetingDate: body.meetingDate || '',
          meetingTime: body.meetingTime || '',
          venue: body.venue || '',
          recurrence: body.recurrence || 'once',
          nextRunAt: body.nextRunAt,
          status: body.status || 'active',
          lastError: body.lastError,
          lastSentCount: body.lastSentCount,
          createdByUid: req.authUser?.uid,
          createdByEmail: req.authUser?.email,
          createdByName: req.authUser?.name,
        });
        res.json({ ok: true, scheduledEmail: row });
      } catch {
        res.status(500).json({ error: 'Failed to sync scheduled email.' });
      }
    }
  );

  // Unified Communications History from Cloud SQL
  app.get('/api/communications/jobs', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const branchParam = req.query.branchId ? String(req.query.branchId).trim() : '';
    const caller = await resolveCallerRole(req.authUser!);
    if (
      !isCallerApproved(caller.accountStatus) ||
      !(STAFF_COMM_ROLES as readonly string[]).includes(caller.role)
    ) {
      res.status(403).json({ error: 'Only approved church leadership or department staff can view communications history.' });
      return;
    }

    let queryBranchFilter: string[] | null = null;
    if (caller.role === 'super_admin') {
      queryBranchFilter = branchParam && branchParam !== 'all' ? [branchParam, 'all'] : null;
    } else {
      if (branchParam && branchParam !== 'all' && !caller.branchIds.includes(branchParam)) {
        res.status(403).json({ error: 'You cannot view communications outside your assigned branch.' });
        return;
      }
      if (caller.branchIds.length === 0) {
        res.json({ ok: true, jobs: [] });
        return;
      }
      queryBranchFilter =
        branchParam && branchParam !== 'all'
          ? [branchParam, 'all']
          : [...caller.branchIds, 'all'];
    }

    try {
      const rows = await listAllScheduledEmailsSql(queryBranchFilter);
      res.json({
        ok: true,
        jobs: rows.map((r) => ({
          id: r.scheduleKey || String(r.id),
          sqlId: r.id,
          churchId: 'gracelove-chapel',
          branchId: r.branchId,
          branchName: r.branchName,
          departmentId: r.departmentId,
          departmentName: r.departmentName,
          audienceType: r.audienceType,
          includeInactive: r.includeInactive,
          sourceType: r.sourceType,
          recipientCount: Number(r.recipientCount || 0),
          subject: r.subject,
          message: r.message,
          meetingDate: r.meetingDate,
          meetingTime: r.meetingTime,
          venue: r.venue,
          recurrence: r.recurrence,
          nextRunAt: r.nextRunAt.toISOString(),
          lastSentAt: r.lastSentAt ? r.lastSentAt.toISOString() : undefined,
          lastSentCount: Number(r.lastSentCount || 0),
          lastError: r.lastError || undefined,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load communications history.' });
    }
  });

  // Editable Personalized Follow-Up Email Template (Head Pastor, Branch Pastor, General Secretary)
  const canEditFollowUpRole = (role: string) =>
    role === 'super_admin' || role === 'branch_pastor' || role === 'general_secretary';

  app.get(
    '/api/communications/followup-template',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser);
      if (!isCallerApproved(caller.accountStatus) || !canEditFollowUpRole(caller.role)) {
        res.status(403).json({
          error: 'Only Head Pastors, Branch Pastors, and General Secretaries can manage follow-up templates.',
        });
        return;
      }
      try {
        const template = await getOrSeedFollowUpTemplateSql();
        res.json({
          ok: true,
          template,
          variables: FOLLOWUP_TEMPLATE_VARIABLES,
        });
      } catch {
        res.status(500).json({ error: 'Failed to load follow-up template.' });
      }
    }
  );

  app.put(
    '/api/communications/followup-template',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser);
      if (!isCallerApproved(caller.accountStatus) || !canEditFollowUpRole(caller.role)) {
        res.status(403).json({
          error: 'Only Head Pastors, Branch Pastors, and General Secretaries can edit follow-up templates.',
        });
        return;
      }
      const body = (req.body || {}) as {
        subject?: string;
        body?: string;
        sendInactiveCareEmail?: boolean;
        inactiveCareSubject?: string;
        inactiveCareBody?: string;
      };
      if (!body.subject || !body.subject.trim() || !body.body || !body.body.trim()) {
        res.status(400).json({ error: 'Template subject and body are required.' });
        return;
      }
      try {
        const template = await upsertFollowUpTemplateSql({
          subject: body.subject,
          body: body.body,
          sendInactiveCareEmail: body.sendInactiveCareEmail,
          inactiveCareSubject: body.inactiveCareSubject,
          inactiveCareBody: body.inactiveCareBody,
          updatedByUid: req.authUser.uid,
          updatedByName: req.authUser.name,
        });
        await insertActivityLogSql({
          branchId: 'headquarters',
          actorUid: req.authUser.uid,
          actorEmail: req.authUser.email,
          action: 'followup_template_updated',
          targetType: 'scheduled_email',
          targetId: 'default',
          summary: `Updated automated member follow-up email template (${req.authUser.name}).`,
        });
        res.json({ ok: true, template });
      } catch {
        res.status(500).json({ error: 'Failed to save follow-up template.' });
      }
    }
  );

  app.post(
    '/api/communications/followup-template/reset',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const caller = await resolveCallerRole(req.authUser);
      if (!isCallerApproved(caller.accountStatus) || !canEditFollowUpRole(caller.role)) {
        res.status(403).json({
          error: 'Only Head Pastors, Branch Pastors, and General Secretaries can reset follow-up templates.',
        });
        return;
      }
      try {
        const template = await resetFollowUpTemplateSql({
          uid: req.authUser.uid,
          name: req.authUser.name,
        });
        await insertActivityLogSql({
          branchId: 'headquarters',
          actorUid: req.authUser.uid,
          actorEmail: req.authUser.email,
          action: 'followup_template_reset',
          targetType: 'scheduled_email',
          targetId: 'default',
          summary: `Reset automated member follow-up email template to default (${req.authUser.name}).`,
        });
        res.json({ ok: true, template });
      } catch {
        res.status(500).json({ error: 'Failed to reset follow-up template.' });
      }
    }
  );

  // Unified Communication Compose / Schedule / Send Now through scheduled_emails + Email Provider
  app.post('/api/communications/dispatch', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const cfg = getEmailProviderConfig();
    const body = (req.body || {}) as {
      scheduleKey?: string;
      branchId?: string;
      branchName?: string;
      branchCode?: string;
      departmentId?: string;
      departmentName?: string;
      audienceType?: 'all_active' | 'department' | 'leadership';
      audienceLabel?: string;
      includeInactive?: boolean;
      subject?: string;
      message?: string;
      meetingDate?: string;
      meetingTime?: string;
      venue?: string;
      recurrence?: EmailRecurrence;
      nextRunAt?: string;
      sendNow?: boolean;
      sentTodayBaseline?: number;
      recipients?: Array<{ name: string; email: string }>;
    };

    if (!body.branchId || !body.subject || !body.message) {
      res.status(400).json({ error: 'branchId, subject, and message are required.' });
      return;
    }

    const caller = await resolveCallerRole(req.authUser!);
    const audienceType = body.audienceType || (body.departmentId ? 'department' : 'all_active');
    const dispatchPerm = authorizeCommunicationDispatch(caller, {
      branchId: body.branchId,
      audienceType,
      departmentId: body.departmentId,
    });
    if (!dispatchPerm.allowed) {
      res.status(403).json({ error: dispatchPerm.reason || 'Permission denied.' });
      return;
    }

    const scheduleKey =
      (body.scheduleKey || '').trim() ||
      `comm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const recurrence: EmailRecurrence =
      body.recurrence === 'weekly' || body.recurrence === 'monthly' ? body.recurrence : 'once';
    const nextRunIso =
      body.nextRunAt && !Number.isNaN(Date.parse(body.nextRunAt))
        ? new Date(body.nextRunAt).toISOString()
        : new Date().toISOString();

    try {
      let recipients = Array.isArray(body.recipients)
        ? body.recipients.filter((r) => EMAIL_RE.test((r.email || '').trim()))
        : [];
      if (recipients.length === 0) {
        recipients = await resolveScheduledEmailRecipientsSql({
          branchId: body.branchId,
          departmentId: body.departmentId || '',
          audienceType,
          includeInactive: Boolean(body.includeInactive),
        });
      }

      if (!body.sendNow) {
        const scheduledStatus = recurrence === 'once' ? 'SCHEDULED' : 'active';
        const row = await upsertScheduledEmailSql({
          scheduleKey,
          branchId: body.branchId,
          branchName: body.branchName || 'GraceLove Chapel',
          branchCode: body.branchCode,
          departmentId: body.departmentId || '',
          departmentName: body.departmentName || body.audienceLabel || '',
          audienceType,
          includeInactive: Boolean(body.includeInactive),
          sourceType: 'communication',
          recipientCount: recipients.length,
          recipientEmails: recipients,
          subject: body.subject,
          message: body.message,
          meetingDate: body.meetingDate || '',
          meetingTime: body.meetingTime || '',
          venue: body.venue || '',
          recurrence,
          nextRunAt: nextRunIso,
          status: scheduledStatus,
          createdByUid: req.authUser?.uid,
          createdByEmail: req.authUser?.email,
          createdByName: req.authUser?.name,
        });

        await insertActivityLogSql({
          branchId: body.branchId,
          actorUid: req.authUser?.uid,
          actorEmail: req.authUser?.email,
          action: 'communication_scheduled',
          targetType: 'scheduled_email',
          targetId: scheduleKey,
          summary: `Scheduled communication "${body.subject.slice(0, 80)}" (${recipients.length} recipients).`,
        });

        res.json({
          ok: true,
          scheduleKey,
          status: scheduledStatus,
          recipientCount: recipients.length,
          sentCount: 0,
          queuedCount: recipients.length,
          failedCount: 0,
          scheduledEmail: row,
        });
        return;
      }

      // Send Now requested
      if (!cfg.configured) {
        for (const r of recipients) {
          console.log(
            `[Communication Console Fallback] To: ${r.name} <${r.email}> | Subject: ${body.subject}`
          );
        }
        const queuedMsg =
          'Console fallback mode is active (set BREVO_API_KEY and EMAIL_FROM for live delivery). Campaign queued safely in scheduled_emails.';
        const row = await upsertScheduledEmailSql({
          scheduleKey,
          branchId: body.branchId,
          branchName: body.branchName || 'GraceLove Chapel',
          branchCode: body.branchCode,
          departmentId: body.departmentId || '',
          departmentName: body.departmentName || body.audienceLabel || '',
          audienceType,
          includeInactive: Boolean(body.includeInactive),
          sourceType: 'communication',
          recipientCount: recipients.length,
          recipientEmails: recipients,
          subject: body.subject,
          message: body.message,
          meetingDate: body.meetingDate || '',
          meetingTime: body.meetingTime || '',
          venue: body.venue || '',
          recurrence,
          nextRunAt: nextRunIso,
          status: 'QUEUED',
          lastError: queuedMsg,
          lastSentCount: 0,
          createdByUid: req.authUser?.uid,
          createdByEmail: req.authUser?.email,
          createdByName: req.authUser?.name,
        });
        res.json({
          ok: true,
          provider: 'console',
          scheduleKey,
          status: 'QUEUED',
          recipientCount: recipients.length,
          sentCount: 0,
          queuedCount: recipients.length,
          failedCount: 0,
          message: queuedMsg,
          scheduledEmail: row,
        });
        return;
      }

      const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
      const baseUrl = resolveBaseUrl(req);
      let sentCount = 0;
      let failedCount = 0;
      let deferredCount = 0;
      let lastError = '';

      for (let i = 0; i < recipients.length; i += 5) {
        if (effectiveSentStart + sentCount >= cfg.dailyLimit) {
          deferredCount += recipients.length - i;
          lastError = `Daily free limit (${cfg.dailyLimit}/day) reached; remaining recipients queued.`;
          break;
        }
        const slice = recipients.slice(i, i + 5);
        const outcomes = await Promise.all(
          slice.map(async (recipient, idx) => {
            const rendered = buildCommunicationEmailHtml({
              branchName: (body.branchName || 'GraceLove Chapel').slice(0, 120),
              audienceLabel: (
                body.audienceLabel ||
                body.departmentName ||
                (audienceType === 'leadership' ? 'Leadership Team' : 'Active Members')
              ).slice(0, 120),
              subject: body.subject!.slice(0, 140),
              message: body.message!.slice(0, 2000),
              recipientName: recipient.name || 'Member',
              meetingDate: body.meetingDate?.trim() || undefined,
              meetingTime: body.meetingTime?.trim() || undefined,
              venue: body.venue?.trim() || undefined,
              logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
            });
            return sendSingleEmail({
              to: recipient.email.trim(),
              toName: recipient.name || undefined,
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
              idempotencyKey: `comm:${scheduleKey}:${Date.now()}:${i + idx}`,
              tags: ['gracelove-chapel', 'communications', audienceType],
            });
          })
        );

        for (const o of outcomes) {
          if (o.accepted) sentCount += 1;
          else if (o.quotaLimited) {
            deferredCount += 1;
            lastError = o.error || 'Daily email quota reached.';
          } else {
            failedCount += 1;
            lastError = o.error || 'Delivery error.';
          }
        }
        if (i + 5 < recipients.length) await sleep(250);
      }

      quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + sentCount);

      let finalStatus: 'SENT' | 'QUEUED' | 'FAILED' | 'active' = 'SENT';
      if (deferredCount > 0) {
        finalStatus = 'QUEUED';
      } else if (failedCount > 0 && sentCount === 0 && recipients.length > 0) {
        finalStatus = 'FAILED';
      } else if (recurrence !== 'once') {
        finalStatus = 'active';
      }

      const nextFollowRun =
        recurrence === 'once'
          ? nextRunIso
          : computeNextScheduledRunIso(nextRunIso, recurrence) || nextRunIso;

      const row = await upsertScheduledEmailSql({
        scheduleKey,
        branchId: body.branchId,
        branchName: body.branchName || 'GraceLove Chapel',
        branchCode: body.branchCode,
        departmentId: body.departmentId || '',
        departmentName: body.departmentName || body.audienceLabel || '',
        audienceType,
        includeInactive: Boolean(body.includeInactive),
        sourceType: 'communication',
        recipientCount: recipients.length,
        recipientEmails: recipients,
        subject: body.subject,
        message: body.message,
        meetingDate: body.meetingDate || '',
        meetingTime: body.meetingTime || '',
        venue: body.venue || '',
        recurrence,
        nextRunAt: nextFollowRun,
        status: finalStatus,
        lastError,
        lastSentCount: sentCount,
        createdByUid: req.authUser?.uid,
        createdByEmail: req.authUser?.email,
        createdByName: req.authUser?.name,
      });

      await insertActivityLogSql({
        branchId: body.branchId,
        actorUid: req.authUser?.uid,
        actorEmail: req.authUser?.email,
        action: 'communication_sent',
        targetType: 'scheduled_email',
        targetId: scheduleKey,
        summary: `Dispatched communication "${body.subject.slice(0, 80)}": ${sentCount} sent, ${deferredCount} queued, ${failedCount} failed.`,
      });

      res.json({
        ok: true,
        provider: cfg.provider,
        scheduleKey,
        status: finalStatus,
        recipientCount: recipients.length,
        sentCount,
        queuedCount: deferredCount,
        failedCount,
        nextRunAt: nextFollowRun,
        lastError: lastError || undefined,
        dailyLimit: cfg.dailyLimit,
        sentToday: quotaState.sentCount,
        remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
        scheduledEmail: row,
      });
    } catch {
      res.status(500).json({ error: 'Failed to dispatch or schedule communication.' });
    }
  });

  // 11. Cron Endpoint for Automated Recurring Scheduled Emails (Communications + Dept Reminders)
  // Secured by CRON_SECRET (Authorization: Bearer, x-cron-secret, or ?secret=) or Firebase Admin auth
  const handleDepartmentEmailCron = async (req: AuthedRequest, res: Response) => {
    const cfg = getEmailProviderConfig();
    const isValidCron = isCronSecretValid(req);
    let caller: CallerContext | null = null;

    if (!isValidCron) {
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerSecret = authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
      const user = bearerSecret ? await verifyFirebaseIdToken(bearerSecret) : null;
      if (!user || !user.emailVerified) {
        res.status(401).json({ error: 'Valid CRON_SECRET or authenticated administrator token required.' });
        return;
      }
      caller = await resolveCallerRole(user);
      if (
        !isCallerApproved(caller.accountStatus) ||
        !(STAFF_COMM_ROLES as readonly string[]).includes(caller.role)
      ) {
        res.status(403).json({ error: 'Only approved church leadership or department staff may run scheduled email dispatches.' });
        return;
      }
      req.authUser = user;
    }

    const body = (req.body || {}) as {
      sentTodayBaseline?: number;
      jobs?: Array<{
        id: string;
        sqlId?: number;
        branchId?: string;
        branchName: string;
        departmentId?: string;
        departmentName: string;
        audienceType?: string;
        subject: string;
        message: string;
        meetingDate: string;
        meetingTime: string;
        venue?: string;
        recurrence: EmailRecurrence;
        nextRunAt: string;
        recipients: Array<{ name: string; email: string }>;
      }>;
    };

    let jobs = Array.isArray(body.jobs) ? body.jobs : [];
    let sourceMode: 'payload' | 'cloudsql' = 'payload';

    if (jobs.length > 0 && caller && caller.role !== 'super_admin') {
      const unauthorizedJob = jobs.find((j) => {
        const perm = authorizeRoleAndBranch(caller!, STAFF_COMM_ROLES, j.branchId);
        if (!perm.allowed) return true;
        if (caller!.role === 'department_head') {
          return !authorizeDepartmentAccess(caller!, j.departmentId).allowed;
        }
        return false;
      });
      if (unauthorizedJob) {
        res.status(403).json({ error: 'Scheduled jobs include a branch or department outside your assigned scope.' });
        return;
      }
    }

    if (jobs.length === 0) {
      sourceMode = 'cloudsql';
      try {
        const dueRows = await listDueScheduledEmailsSql(new Date());
        const scopedDueRows =
          caller && caller.role !== 'super_admin'
            ? dueRows.filter(
                (r) =>
                  caller!.branchIds.includes(r.branchId) &&
                  (caller!.role !== 'department_head' ||
                    authorizeDepartmentAccess(caller!, r.departmentId).allowed)
              )
            : dueRows;
        const hydrated = [];
        for (const row of scopedDueRows) {
          const recipients = await resolveScheduledEmailRecipientsSql(row);
          hydrated.push({
            id: row.scheduleKey || String(row.id),
            sqlId: row.id,
            branchId: row.branchId,
            branchName: row.branchName,
            departmentId: row.departmentId,
            departmentName:
              row.departmentName ||
              (row.audienceType === 'leadership' ? 'Leadership Team' : 'Active Members'),
            audienceType: row.audienceType,
            subject: row.subject,
            message: row.message,
            meetingDate: row.meetingDate,
            meetingTime: row.meetingTime,
            venue: row.venue || undefined,
            recurrence: (row.recurrence === 'weekly' || row.recurrence === 'monthly'
              ? row.recurrence
              : 'once') as EmailRecurrence,
            nextRunAt: row.nextRunAt.toISOString(),
            recipients,
          });
        }
        jobs = hydrated;
      } catch {
        res.status(503).json({
          ok: false,
          error: 'Could not query due scheduled emails from the database.',
        });
        return;
      }
    }

    if (jobs.length === 0) {
      res.json({
        ok: true,
        provider: cfg.provider,
        mode: isValidCron ? 'cron' : 'manual_admin',
        sourceMode,
        processedJobs: 0,
        sentCount: 0,
        failedCount: 0,
        deferredCount: 0,
        dailyLimit: cfg.dailyLimit,
        remainingToday: Math.max(0, cfg.dailyLimit - getEffectiveSentToday(body.sentTodayBaseline)),
        jobResults: [],
        message: 'No scheduled emails are due right now.',
      });
      return;
    }

    if (!cfg.configured) {
      let queuedRecipients = 0;
      const jobResults = [];
      for (const job of jobs) {
        const validRecipients = (job.recipients || []).filter((r) =>
          EMAIL_RE.test((r.email || '').trim())
        );
        for (const r of validRecipients) {
          console.log(
            `[Scheduled Email Fallback] To: ${r.name} <${r.email}> | Subject: ${job.subject}`
          );
          queuedRecipients += 1;
        }
        if (typeof job.sqlId === 'number') {
          await updateScheduledEmailResultSql({
            id: job.sqlId,
            status: 'QUEUED',
            lastSentCount: 0,
            lastError: 'Console fallback active (set BREVO_API_KEY and EMAIL_FROM for live delivery).',
            nextRunAt: null,
          }).catch(() => undefined);
        }
        jobResults.push({
          id: job.id,
          status: 'deferred' as const,
          sentCount: 0,
          failedCount: 0,
          deferredCount: validRecipients.length,
          nextRunAt: job.nextRunAt,
          completed: false,
        });
      }
      res.json({
        ok: true,
        provider: 'console',
        mode: isValidCron ? 'cron' : 'manual_admin',
        sourceMode,
        processedJobs: jobs.length,
        sentCount: 0,
        failedCount: 0,
        deferredCount: queuedRecipients,
        dailyLimit: cfg.dailyLimit,
        sentToday: quotaState.sentCount,
        remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
        jobResults,
        message:
          'Console fallback active (set BREVO_API_KEY and EMAIL_FROM for live delivery). Due emails remain safely queued.',
      });
      return;
    }

    const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
    let sentTotal = 0;
    let failedTotal = 0;
    let deferredTotal = 0;
    const baseUrl = resolveBaseUrl(req);
    const jobResults: Array<{
      id: string;
      status: 'SENT' | 'FAILED' | 'active' | 'deferred';
      sentCount: number;
      failedCount: number;
      deferredCount: number;
      nextRunAt: string | null;
      completed: boolean;
    }> = [];

    for (const job of jobs) {
      const recipients = (job.recipients || []).filter((r) => EMAIL_RE.test((r.email || '').trim()));
      let jobSent = 0;
      let jobFailed = 0;
      let jobDeferred = 0;
      let lastError = '';

      for (const recipient of recipients) {
        if (effectiveSentStart + sentTotal >= cfg.dailyLimit) {
          jobDeferred += 1;
          deferredTotal += 1;
          continue;
        }

        const rendered =
          job.audienceType === 'department' && job.meetingDate
            ? buildDepartmentMeetingEmailHtml({
                departmentName: (job.departmentName || 'Department').slice(0, 120),
                branchName: (job.branchName || 'GraceLove Chapel').slice(0, 120),
                subject: (job.subject || 'Meeting Reminder').slice(0, 140),
                message: (job.message || '').slice(0, 2000),
                meetingDate: (job.meetingDate || '').slice(0, 20),
                meetingTime: (job.meetingTime || 'TBA').slice(0, 20),
                venue: job.venue ? job.venue.slice(0, 160) : undefined,
                recipientName: recipient.name || 'Member',
                logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
              })
            : buildCommunicationEmailHtml({
                branchName: (job.branchName || 'GraceLove Chapel').slice(0, 120),
                audienceLabel: (job.departmentName || 'Church Family').slice(0, 120),
                subject: (job.subject || 'Church Notice').slice(0, 140),
                message: (job.message || '').slice(0, 2000),
                recipientName: recipient.name || 'Member',
                meetingDate: job.meetingDate || undefined,
                meetingTime: job.meetingTime || undefined,
                venue: job.venue || undefined,
                logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
              });

        const outcome = await sendSingleEmail({
          to: recipient.email.trim(),
          toName: recipient.name || undefined,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          idempotencyKey: `cron:${job.id}:${job.nextRunAt}:${recipient.email.trim().toLowerCase()}`,
          tags: ['gracelove-chapel', 'scheduled-email', job.recurrence || 'once'],
        });

        if (outcome.accepted) {
          jobSent += 1;
          sentTotal += 1;
        } else if (outcome.quotaLimited) {
          jobDeferred += 1;
          deferredTotal += 1;
          lastError = outcome.error || 'Daily quota reached.';
        } else {
          jobFailed += 1;
          failedTotal += 1;
          lastError = outcome.error || 'Delivery rejected.';
        }
      }

      const completed = jobDeferred === 0 && job.recurrence === 'once';
      const nextRunAt =
        jobDeferred > 0 ? job.nextRunAt : computeNextScheduledRunIso(job.nextRunAt, job.recurrence);

      let resultStatus: 'SENT' | 'FAILED' | 'active' | 'deferred' = 'active';
      if (jobDeferred > 0) {
        resultStatus = 'deferred';
      } else if (jobFailed > 0 && jobSent === 0) {
        resultStatus = 'FAILED';
      } else if (completed) {
        resultStatus = 'SENT';
      }

      if (typeof job.sqlId === 'number') {
        await updateScheduledEmailResultSql({
          id: job.sqlId,
          status:
            jobDeferred > 0
              ? 'QUEUED'
              : jobFailed > 0 && jobSent === 0
              ? 'FAILED'
              : completed
              ? 'SENT'
              : 'active',
          lastSentCount: jobSent,
          lastError,
          nextRunAt: nextRunAt ? new Date(nextRunAt) : null,
        }).catch(() => undefined);
      }

      jobResults.push({
        id: job.id,
        status: resultStatus,
        sentCount: jobSent,
        failedCount: jobFailed,
        deferredCount: jobDeferred,
        nextRunAt,
        completed,
      });
    }

    quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + sentTotal);

    res.json({
      ok: true,
      provider: cfg.provider,
      sourceMode,
      processedJobs: jobs.length,
      sentCount: sentTotal,
      failedCount: failedTotal,
      deferredCount: deferredTotal,
      dailyLimit: cfg.dailyLimit,
      sentToday: quotaState.sentCount,
      remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      jobResults,
    });
  };

  app.get('/api/cron/send-department-emails', handleDepartmentEmailCron);
  app.post('/api/cron/send-department-emails', handleDepartmentEmailCron);

  // 12. Automated Attendance Follow-Up (1-Month >= 30d) & Auto-Inactivation (3-Month >= 90d) Cron + Manual Run
  const handleAttendanceAutomationCron = async (req: AuthedRequest, res: Response) => {
    const cfg = getEmailProviderConfig();
    const isValidCron = isCronSecretValid(req);
    let caller: CallerContext | null = null;

    if (!isValidCron) {
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerSecret = authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
      const user = bearerSecret ? await verifyFirebaseIdToken(bearerSecret) : null;
      if (!user || !user.emailVerified) {
        res.status(401).json({ error: 'Valid CRON_SECRET or authenticated administrator token required.' });
        return;
      }
      caller = await resolveCallerRole(user);
      if (
        !isCallerApproved(caller.accountStatus) ||
        !(STAFF_LEADERSHIP_ROLES as readonly string[]).includes(caller.role)
      ) {
        res.status(403).json({ error: 'Only approved Head Pastors, Branch Pastors, or General Secretaries may run attendance automations.' });
        return;
      }
      req.authUser = user;
    }

    const body = (req.body || {}) as {
      branchId?: string;
      churchName?: string;
      branches?: Array<{ branchId: string; name: string; code: string; status?: string }>;
      members?: MemberSqlSyncInput[];
      sentTodayBaseline?: number;
    };

    if (caller && caller.role !== 'super_admin') {
      const branchPerm = authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, body.branchId);
      if (!branchPerm.allowed) {
        res.status(403).json({ error: branchPerm.reason || 'Branch permission denied.' });
        return;
      }
      if (
        Array.isArray(body.branches) &&
        body.branches.some((b) => b.branchId && !caller!.branchIds.includes(b.branchId))
      ) {
        res.status(403).json({ error: 'Cannot sync branches outside your assigned branch scope.' });
        return;
      }
      if (
        Array.isArray(body.members) &&
        body.members.some((m) => m.branchId && !caller!.branchIds.includes(m.branchId))
      ) {
        res.status(403).json({ error: 'Cannot evaluate or sync members outside your assigned branch scope.' });
        return;
      }
    }

    try {
      // Sync optional branch/member snapshot from UI so Firestore members are evaluated & mirrored
      if (Array.isArray(body.branches)) {
        for (const b of body.branches) {
          if (b.branchId && b.name && b.code) {
            await upsertBranchDirectorySql({
              branchId: b.branchId,
              name: b.name,
              code: b.code,
              status: b.status || 'active',
            });
          }
        }
      }

      if (Array.isArray(body.members)) {
        for (const m of body.members) {
          if (m.id && m.memberCode && m.branchId) {
            await upsertMemberSql({
              ...m,
              createdByUid: req.authUser?.uid,
              createdByEmail: req.authUser?.email,
              createdByName: req.authUser?.name,
            });
          }
        }
      }

      const effectiveSentStart = getEffectiveSentToday(body.sentTodayBaseline);
      let quotaSpent = 0;
      const baseUrl = resolveBaseUrl(req);

      const summary = await runAttendanceAutomationsSql({
        branchId: body.branchId || null,
        churchName: body.churchName,
        actorUid: req.authUser?.uid || 'system-cron',
        actorEmail: req.authUser?.email || 'cron@gracelove.local',
        dispatcher: {
          isConfigured: () => cfg.configured,
          logoAbsoluteUrl: `${baseUrl}/assets/aistudio/glc_logo_with_stroke_fbdd524a.png`,
          sendEmail: async (emailArgs) => {
            if (effectiveSentStart + quotaSpent >= cfg.dailyLimit) {
              return {
                accepted: false,
                quotaLimited: true,
                error: `Free daily limit reached (${cfg.dailyLimit}/day); follow-up queued.`,
              };
            }
            const outcome = await sendSingleEmail({
              ...emailArgs,
              tags: ['gracelove-chapel', 'attendance-followup'],
            });
            if (outcome.accepted) quotaSpent += 1;
            return outcome;
          },
        },
      });

      quotaState.sentCount = Math.max(quotaState.sentCount, effectiveSentStart + quotaSpent);

      await insertActivityLogSql({
        branchId: body.branchId || 'headquarters',
        actorUid: req.authUser?.uid || 'system-cron',
        actorEmail: req.authUser?.email || 'cron@gracelove.local',
        action: 'attendance_automation_run',
        targetType: 'attendance',
        targetId: body.branchId || 'all',
        summary: `Attendance automation checked ${summary.evaluatedCount} members: ${summary.oneMonthCount} 1-month follow-ups, ${summary.threeMonthInactivatedCount} 3-month auto-inactivated.`,
      });

      res.json({
        ok: true,
        provider: cfg.provider,
        mode: isValidCron ? 'cron' : 'manual_admin',
        providerConfigured: cfg.configured,
        ...summary,
        dailyLimit: cfg.dailyLimit,
        sentToday: quotaState.sentCount,
        remainingToday: Math.max(0, cfg.dailyLimit - quotaState.sentCount),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Attendance automation check failed.',
      });
    }
  };

  app.get('/api/cron/attendance-automations', handleAttendanceAutomationCron);
  app.post('/api/cron/attendance-automations', handleAttendanceAutomationCron);

  // ------------------------------------------------------------------
  // 12. Automated Member Birthday Notifications & OneSignal Web Push
  // ------------------------------------------------------------------
  const resolveServerAppUrl = () =>
    (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');

  async function executeBirthdayRun(args: {
    actorUid: string;
    caller?: CallerContext | null;
    referenceDateIso?: string;
    snapshot?: {
      members: Array<{
        id: string;
        branchId: string;
        firstName: string;
        lastName: string;
        email?: string;
        dateOfBirth?: string;
        photoURL?: string;
        status: string;
      }>;
      branches: Array<{ branchId: string; name: string }>;
      departments: Array<{ id: string; branchId: string; name: string }>;
      memberships: Array<{ memberId: string; branchId: string; departmentId: string }>;
      users: Array<{
        uid: string;
        displayName: string;
        email: string;
        role: string;
        accountStatus: string;
        branchIds?: string[];
        departmentIds?: string[];
        notificationPreferences?: { birthdayRemindersEnabled?: boolean };
      }>;
    };
  }) {
    const settings = await getBirthdaySettingsSql();
    const osCfg = parseOneSignalConfig(process.env);
    const brevoCfg = parseBrevoConfig(process.env);
    if (!settings.enabled) {
      return {
        ok: true,
        checkedMembers: 0,
        created: 0,
        pushSent: 0,
        emailsSent: 0,
        skippedDuplicate: 0,
        failed: 0,
        onesignalConfigured: osCfg.configured,
        brevoConfigured: brevoCfg.configured,
        fcmConfigured: false,
        inAppNotifications: [] as Array<{
          docId: string;
          branchId: string;
          memberId: string;
          recipientUid: string;
          title: string;
          message: string;
          imageUrl?: string;
        }>,
        message: 'Birthday reminders are currently paused in settings.',
      };
    }

    const refDate =
      args.referenceDateIso && !Number.isNaN(Date.parse(args.referenceDateIso))
        ? new Date(args.referenceDateIso)
        : new Date();
    const todayAccra = getAccraDateParts(refDate);
    const reminderSet = new Set(settings.reminderDaysBefore);

    const dataSource = args.snapshot || (await getSqlBirthdaySnapshot());
    const branchMap = new Map<string, string>();
    for (const b of dataSource.branches || []) branchMap.set(b.branchId, b.name);

    const disabledUids = await getAllDisabledBirthdayRecipientUidsSql();
    const membersList = Array.isArray(dataSource.members) ? dataSource.members : [];
    const activeMembers = membersList.filter((m) => {
      if (m.status !== 'active' || !m.dateOfBirth) return false;
      if (
        args.caller &&
        args.caller.role !== 'super_admin' &&
        args.caller.role !== 'head_pastor' &&
        args.caller.branchIds.length > 0
      ) {
        return args.caller.branchIds.includes(m.branchId);
      }
      return true;
    });

    let created = 0;
    let pushSent = 0;
    let emailsSent = 0;
    let skippedDuplicate = 0;
    let failed = 0;
    const appBaseUrl = resolveServerAppUrl();
    const inAppNotifications: Array<{
      docId: string;
      branchId: string;
      memberId: string;
      recipientUid: string;
      title: string;
      message: string;
      imageUrl?: string;
    }> = [];

    for (const m of activeMembers) {
      const timing = computeBirthdayTiming(m.dateOfBirth, refDate);
      if (!timing) continue;

      const fullName = `${m.firstName} ${m.lastName}`.trim();
      const branchName = branchMap.get(m.branchId) || m.branchId;

      // Send automated branded birthday email directly to the celebrant on their birthday (Africa/Accra).
      if (timing.daysUntil === 0 && brevoCfg.configured && isValidEmailAddress(m.email)) {
        const emailIdempotencyKey = `bday-email:${m.id}:${todayAccra.iso}`;
        try {
          const existingEmail = await findDeliveryRecordByKey(emailIdempotencyKey);
          const alreadySent =
            existingEmail &&
            (existingEmail.status === 'accepted' ||
              existingEmail.status === 'delivered' ||
              existingEmail.status === 'submitted');
          if (!alreadySent) {
            const emailContent = buildBirthdayEmailContent({
              firstName: m.firstName,
              lastName: m.lastName,
              branchName,
            });
            const emailResult = await sendBrevoEmail({
              toEmail: m.email!,
              toName: fullName,
              ...emailContent,
            });
            if (emailResult.sent) {
              emailsSent += 1;
              await upsertDeliveryRecord({
                idempotencyKey: emailIdempotencyKey,
                providerMessageId: emailResult.messageId || '',
                branchId: m.branchId,
                memberId: m.id,
                memberName: fullName,
                recipientEmail: m.email!,
                notificationType: 'birthday_greeting',
                provider: 'brevo',
                status: 'accepted',
                submissionOutcome: 'accepted',
                sentAt: new Date().toISOString(),
              });
            } else {
              failed += 1;
              console.error('Automated birthday email failed for member:', m.id, emailResult.error);
              await upsertDeliveryRecord({
                idempotencyKey: emailIdempotencyKey,
                branchId: m.branchId,
                memberId: m.id,
                memberName: fullName,
                recipientEmail: m.email!,
                notificationType: 'birthday_greeting',
                provider: 'brevo',
                status: 'failed',
                submissionOutcome: 'failed',
                failureReason: emailResult.error || 'Brevo email send failed',
              });
            }
          }
        } catch (err) {
          failed += 1;
          console.error('Automated birthday email error for member:', m.id, err);
        }
      }

      if (!reminderSet.has(timing.daysUntil)) continue;

      const notificationType = notificationTypeForDaysBefore(timing.daysUntil);
      const recipients = resolveBirthdayRecipients({
        member: { id: m.id, branchId: m.branchId },
        memberships: (dataSource.memberships || []) as never,
        departments: (dataSource.departments || []) as never,
        users: (dataSource.users || []) as never,
        disabledRecipientUids: disabledUids,
      });

      for (const recipient of recipients) {
        const idempotencyKey = buildBirthdayIdempotencyKey(
          m.id,
          timing.nextBirthdayYear,
          notificationType,
          recipient.uid
        );

        const existing = await findBirthdayLogByKeySql(idempotencyKey);
        if (
          existing &&
          (existing.deliveryStatus === 'in_app_only' ||
            existing.deliveryStatus === 'submitted' ||
            existing.deliveryStatus === 'accepted')
        ) {
          skippedDuplicate += 1;
          continue;
        }

        const alertCopy = buildBirthdayAlertContent({
          memberName: fullName,
          departmentNames: recipient.matchedDepartments,
          daysBefore: timing.daysUntil,
          memberId: m.id,
          appBaseUrl,
        });

        try {
          const docId = buildBirthdayNotificationDocId(idempotencyKey);
          const sentAt = new Date().toISOString();
          const safeImg =
            m.photoURL && /^https?:\/\//i.test(m.photoURL) ? m.photoURL.slice(0, 1000) : '';

          let deliveryStatus: 'in_app_only' | 'submitted' | 'accepted' | 'failed' = 'in_app_only';
          let channel: 'in_app' | 'in_app+onesignal' | 'onesignal' = 'in_app';
          let pushError = '';

          if (osCfg.configured) {
            const pushResult = await sendOneSignalNotification({
              externalUserIds: [recipient.uid],
              title: alertCopy.title,
              message: alertCopy.message,
              url: alertCopy.url || '/birthdays',
              category: 'birthday',
              idempotencyKey,
              data: {
                memberId: m.id,
                branchId: m.branchId,
                notificationType,
              },
            });

            if (pushResult.invalidSubscriptionIds.length > 0) {
              await deactivateDeviceTokensByIdsSql(pushResult.invalidSubscriptionIds).catch(
                () => undefined
              );
            }

            if (pushResult.sent) {
              deliveryStatus = 'submitted';
              channel = 'in_app+onesignal';
              pushSent += 1;
            } else {
              deliveryStatus = 'in_app_only';
              channel = 'in_app';
              pushError = pushResult.errorMessage || 'OneSignal push skipped';
            }

            await insertPushNotificationLogSql({
              category: 'birthday',
              title: alertCopy.title,
              message: alertCopy.message,
              recipientUid: recipient.uid,
              recipientRole: recipient.role,
              branchId: m.branchId,
              provider: 'onesignal',
              providerMessageId: pushResult.providerMessageId || '',
              status: pushResult.sent ? 'sent' : 'failed',
              errorMessage: pushError,
              createdByUid: args.actorUid,
            }).catch(() => undefined);
          }

          await upsertBirthdayLogSql({
            idempotencyKey,
            memberId: m.id,
            memberName: fullName,
            memberPhotoUrl: safeImg,
            branchId: m.branchId,
            branchName,
            departmentNames: recipient.matchedDepartments,
            birthdayDate: m.dateOfBirth!,
            birthdayYear: timing.nextBirthdayYear,
            notificationType,
            recipientUid: recipient.uid,
            recipientName: recipient.displayName,
            recipientRole: recipient.role,
            scheduledDate: todayAccra.iso,
            sentAt,
            deliveryStatus,
            channel,
            errorDetails: pushError,
            attemptCount: (existing?.attemptCount || 0) + 1,
          });

          inAppNotifications.push({
            docId,
            branchId: m.branchId,
            memberId: m.id,
            recipientUid: recipient.uid,
            title: alertCopy.title,
            message: alertCopy.message,
            ...(safeImg ? { imageUrl: safeImg } : {}),
          });
          created += 1;
        } catch (err) {
          failed += 1;
          const errMsg = err instanceof Error ? err.message : 'Notification ledger error';
          await upsertBirthdayLogSql({
            idempotencyKey,
            memberId: m.id,
            memberName: fullName,
            memberPhotoUrl: '',
            branchId: m.branchId,
            branchName,
            departmentNames: recipient.matchedDepartments,
            birthdayDate: m.dateOfBirth!,
            birthdayYear: timing.nextBirthdayYear,
            notificationType,
            recipientUid: recipient.uid,
            recipientName: recipient.displayName,
            recipientRole: recipient.role,
            scheduledDate: todayAccra.iso,
            deliveryStatus: 'failed',
            channel: 'in_app',
            errorDetails: errMsg,
            attemptCount: (existing?.attemptCount || 0) + 1,
          });
        }
      }
    }

    if (created > 0 || emailsSent > 0) {
      await insertActivityLogSql({
        branchId: 'headquarters',
        actorUid: args.actorUid,
        actorEmail: 'birthday-automation@gracelove.local',
        action: 'birthday_reminder_sent',
        targetType: 'birthday_notification',
        targetId: todayAccra.iso,
        summary: `Birthday check (${todayAccra.iso}): ${emailsSent} email(s) sent, ${created} alert(s) created, ${pushSent} push sent, ${skippedDuplicate} duplicate skipped.`,
      });
    }

    return {
      ok: true,
      checkedMembers: activeMembers.length,
      created,
      pushSent,
      emailsSent,
      skippedDuplicate,
      failed,
      onesignalConfigured: osCfg.configured,
      brevoConfigured: brevoCfg.configured,
      fcmConfigured: osCfg.configured,
      inAppNotifications,
      message:
        emailsSent > 0
          ? `Sent ${emailsSent} birthday email(s) and created ${created} leader alert(s).`
          : created > 0
          ? `Created ${created} birthday alert(s).`
          : 'Birthday check complete.',
    };
  }

  app.get('/api/birthdays/settings', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }
      const settings = await getBirthdaySettingsSql();
      res.json({ ok: true, settings });
    } catch {
      res.status(500).json({ error: 'Failed to load birthday reminder settings.' });
    }
  });

  app.put('/api/birthdays/settings', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }
      if (caller.role !== 'super_admin' && caller.role !== 'general_secretary') {
        res.status(403).json({
          error: 'Only the Super Administrator or General Secretary may configure birthday reminder schedules.',
        });
        return;
      }
      const body = (req.body || {}) as {
        enabled?: boolean;
        reminderDaysBefore?: number[];
        sendHourAccra?: number;
        includeAge?: boolean;
      };
      const settings = await upsertBirthdaySettingsSql({
        enabled: body.enabled !== false,
        reminderDaysBefore: Array.isArray(body.reminderDaysBefore) ? body.reminderDaysBefore : [7, 3, 0],
        sendHourAccra: typeof body.sendHourAccra === 'number' ? body.sendHourAccra : 6,
        includeAge: Boolean(body.includeAge),
        updatedByUid: req.authUser!.uid,
        updatedByName: req.authUser!.name || req.authUser!.email || 'Administrator',
      });
      res.json({ ok: true, settings });
    } catch {
      res.status(500).json({ error: 'Failed to save birthday reminder settings.' });
    }
  });

  app.get('/api/birthdays/logs', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }
      if (caller.role === 'financial_secretary' || caller.role === 'general_member') {
        res.status(403).json({ error: 'You do not have permission to view birthday notification logs.' });
        return;
      }
      const branchParam = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : undefined;
      if (
        caller.role !== 'super_admin' &&
        caller.role !== 'head_pastor' &&
        branchParam &&
        branchParam !== 'all' &&
        !caller.branchIds.includes(branchParam)
      ) {
        res.status(403).json({ error: 'You cannot view birthday logs outside your assigned branch.' });
        return;
      }
      const isHq = caller.role === 'super_admin' || caller.role === 'head_pastor';
      const isBranchSec = caller.role === 'general_secretary';
      const effectiveBranch = isHq
        ? branchParam
        : isBranchSec
        ? branchParam || (caller.branchIds.length === 1 ? caller.branchIds[0] : undefined)
        : undefined;
      const logs = await listBirthdayLogsSql({
        branchId: effectiveBranch,
        recipientUid: isHq || isBranchSec ? undefined : req.authUser!.uid,
        limit: 120,
      });
      const scopedLogs =
        !isHq && isBranchSec && caller.branchIds.length > 0
          ? logs.filter((l) => caller.branchIds.includes(l.branchId))
          : logs;
      res.json({ ok: true, logs: scopedLogs });
    } catch {
      res.status(500).json({ error: 'Failed to load birthday notification logs.' });
    }
  });

  const handleBirthdayRunRequest = async (req: AuthedRequest, res: Response) => {
    const isCron = isCronSecretValid(req);
    let actorUid = 'system-birthday-cron';
    let birthdayCaller: CallerContext | null = null;
    if (!isCron) {
      const authHeader = String(req.headers.authorization || '').trim();
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const decoded = token ? await verifyFirebaseIdToken(token) : null;
      if (!decoded || !decoded.emailVerified) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const caller = await resolveCallerRole(decoded);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }
      if (caller.role !== 'super_admin' && caller.role !== 'general_secretary') {
        res.status(403).json({
          error: 'Only the Super Administrator or General Secretary may trigger birthday notifications.',
        });
        return;
      }
      birthdayCaller = caller;
      actorUid = decoded.uid;
    }

    try {
      const body = (req.body || {}) as {
        referenceDateIso?: string;
        members?: Array<{
          id: string;
          branchId: string;
          firstName: string;
          lastName: string;
          email?: string;
          dateOfBirth?: string;
          photoURL?: string;
          status: string;
        }>;
        branches?: Array<{ branchId: string; name: string }>;
        departments?: Array<{ id: string; branchId: string; name: string }>;
        memberships?: Array<{ memberId: string; branchId: string; departmentId: string }>;
        users?: Array<{
          uid: string;
          displayName: string;
          email: string;
          role: string;
          accountStatus: string;
          branchIds?: string[];
          departmentIds?: string[];
          notificationPreferences?: { birthdayRemindersEnabled?: boolean };
        }>;
      };

      const hasInlineSnapshot = Array.isArray(body.members) && body.members.length > 0;
      const result = await executeBirthdayRun({
        actorUid,
        caller: birthdayCaller,
        referenceDateIso: body.referenceDateIso,
        snapshot: hasInlineSnapshot
          ? {
              members: body.members || [],
              branches: body.branches || [],
              departments: body.departments || [],
              memberships: body.memberships || [],
              users: body.users || [],
            }
          : undefined,
      });
      res.json(result);
    } catch {
      res.status(500).json({ ok: false, error: 'Birthday notification check failed.' });
    }
  };

  app.post('/api/birthdays/run', handleBirthdayRunRequest);
  app.get('/api/cron/birthdays', handleBirthdayRunRequest);
  app.post('/api/cron/birthdays', handleBirthdayRunRequest);

  app.get('/api/auth/session', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const authUser = req.authUser!;
      const access = await resolveCallerRole(authUser);
      res.json({
        ok: true,
        user: {
          uid: authUser.uid,
          email: authUser.email,
          name: authUser.name,
          emailVerified: authUser.emailVerified,
          authProvider: authUser.authProvider || 'firebase',
        },
        access,
        bypassesAdminAccessPassword: isBypassAdminAccessRole(access.role),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to verify active session.' });
    }
  });

  app.get('/api/notifications/config', (_req, res) => {
    const osPublic = getPublicOneSignalConfig(process.env);
    const brevoPublic = getPublicBrevoStatus(process.env);
    res.json({
      ok: true,
      ...osPublic,
      brevoConfigured: brevoPublic.configured,
    });
  });

  app.post('/api/notifications/test-email', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ ok: false, error: 'Account approval required.' });
        return;
      }
      if (caller.role !== 'super_admin' && caller.role !== 'head_pastor') {
        res.status(403).json({ ok: false, error: 'Only administrators can send a test birthday email.' });
        return;
      }

      const recipientEmail = (req.authUser?.email || '').trim();
      if (!isValidEmailAddress(recipientEmail)) {
        res.status(400).json({ ok: false, error: 'Your account does not have a valid email address.' });
        return;
      }

      const brevoCfg = parseBrevoConfig(process.env);
      if (!brevoCfg.configured) {
        res.status(503).json({
          ok: false,
          configured: false,
          error: 'Brevo email is not configured yet.',
        });
        return;
      }

      const displayName = (req.authUser?.name || 'Administrator').trim();
      const [firstName, ...rest] = displayName.split(/\s+/);
      const content = buildBirthdayEmailContent({
        firstName: firstName || 'Friend',
        lastName: rest.join(' '),
        isTest: true,
      });

      const result = await sendBrevoEmail({
        toEmail: recipientEmail,
        toName: displayName,
        ...content,
      });

      if (!result.sent) {
        res.status(502).json({
          ok: false,
          configured: true,
          error: result.error || 'Could not send test email.',
        });
        return;
      }

      res.json({
        ok: true,
        configured: true,
        message: 'Test email sent to your inbox.',
      });
    } catch (err) {
      console.error('Test birthday email endpoint error:', err);
      res.status(500).json({ ok: false, error: 'Unable to send test email right now.' });
    }
  });

  app.get('/api/notifications/vapid-public-key', (_req, res) => {
    const vapidCfg = parseVapidConfig(process.env);
    res.json({
      configured: vapidCfg.configured,
      publicKey: vapidCfg.publicKey || '',
    });
  });

  app.get('/api/notifications/preferences', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const preferences = await getUserNotificationPreferencesSql(req.authUser!.uid);
      res.json({ ok: true, preferences });
    } catch {
      res.status(500).json({ error: 'Failed to load notification preferences.' });
    }
  });

  app.put('/api/notifications/preferences', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const preferences = await upsertUserNotificationPreferencesSql(req.authUser!.uid, {
        birthdayRemindersEnabled: body.birthdayRemindersEnabled !== false,
        pushNotificationsEnabled: body.pushNotificationsEnabled !== false,
        inAppRemindersEnabled: body.inAppRemindersEnabled !== false,
        churchAnnouncementsEnabled: body.churchAnnouncementsEnabled !== false,
        departmentAnnouncementsEnabled: body.departmentAnnouncementsEnabled !== false,
        meetingRemindersEnabled: body.meetingRemindersEnabled !== false,
        eventRemindersEnabled: body.eventRemindersEnabled !== false,
        adminAlertsEnabled: body.adminAlertsEnabled !== false,
        memberAdminAlertsEnabled: body.memberAdminAlertsEnabled !== false,
      });
      res.json({ ok: true, preferences });
    } catch {
      res.status(500).json({ error: 'Failed to save notification preferences.' });
    }
  });

  app.get('/api/notifications/history', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }

      if (caller.role === 'super_admin' || caller.role === 'head_pastor') {
        const items = await listPushNotificationLogsSql({ limit: 80 });
        res.json({ ok: true, scope: 'system', items });
        return;
      }

      if (caller.role === 'general_secretary') {
        const items = await listPushNotificationLogsSql({
          categories: ['birthday', 'church_announcement', 'meeting_reminder', 'event_reminder', 'member_admin'],
          branchIds: caller.branchIds.length > 0 ? caller.branchIds : undefined,
          limit: 60,
        });
        res.json({ ok: true, scope: 'secretary', items });
        return;
      }

      if (caller.role === 'department_head') {
        const items = await listPushNotificationLogsSql({
          recipientUid: req.authUser!.uid,
          limit: 40,
        });
        res.json({ ok: true, scope: 'department', items });
        return;
      }

      const items = await listPushNotificationLogsSql({
        recipientUid: req.authUser!.uid,
        limit: 30,
      });
      res.json({ ok: true, scope: 'self', items });
    } catch {
      res.status(500).json({ error: 'Failed to load notification activity.' });
    }
  });

  app.post('/api/notifications/test', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Account approval required.' });
        return;
      }
      const body = (req.body || {}) as { category?: string; subscriptionId?: string };
      const category: NotificationCategory =
        body.category &&
        [
          'birthday',
          'church_announcement',
          'department_announcement',
          'meeting_reminder',
          'event_reminder',
          'admin_alert',
          'member_admin',
        ].includes(body.category)
          ? (body.category as NotificationCategory)
          : 'church_announcement';

      if (!isCategoryAllowedForRole(category, caller.role)) {
        res.status(403).json({ error: 'You are not permitted to test that notification category.' });
        return;
      }

      const title = 'GraceLove Chapel — Test Notification';
      const message = 'Your OneSignal push notifications are connected and working on this device.';
      const result = await sendOneSignalNotification({
        externalUserIds: [req.authUser!.uid],
        subscriptionIds:
          typeof body.subscriptionId === 'string' && body.subscriptionId.trim()
            ? [body.subscriptionId.trim()]
            : undefined,
        title,
        message,
        url: `${resolveServerAppUrl()}/`,
        category,
      });

      await insertPushNotificationLogSql({
        category,
        title,
        message,
        recipientUid: req.authUser!.uid,
        recipientRole: caller.role,
        branchId: caller.branchIds[0] || 'headquarters',
        provider: 'onesignal',
        providerMessageId: result.providerMessageId || '',
        status: !result.configured ? 'not_configured' : result.sent ? 'sent' : 'failed',
        errorMessage: result.errorMessage || '',
        createdByUid: req.authUser!.uid,
      }).catch(() => undefined);

      res.json({
        ok: result.sent,
        configured: result.configured,
        providerMessageId: result.providerMessageId,
        message: result.sent
          ? 'Test push notification submitted to OneSignal.'
          : result.errorMessage || 'Could not send test push notification.',
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to send test push notification.' });
    }
  });

  app.get('/api/notifications/device-tokens', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const tokens = await listUserDeviceTokensSql(req.authUser!.uid);
      res.json({ ok: true, tokens });
    } catch {
      res.status(500).json({ error: 'Failed to list device notification tokens.' });
    }
  });

  app.post('/api/notifications/device-tokens', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        token?: string;
        deviceLabel?: string;
        platform?: string;
      };
      const token = (body.token || '').trim();
      if (token.length < 10 || token.length > 4000) {
        res.status(400).json({ error: 'Invalid push subscription endpoint or token.' });
        return;
      }
      await upsertUserDeviceTokenSql({
        uid: req.authUser!.uid,
        token,
        deviceLabel: body.deviceLabel,
        platform: body.platform || 'web-push',
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to register push notification subscription.' });
    }
  });

  app.delete('/api/notifications/device-tokens', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as { token?: string };
      const token = (body.token || '').trim();
      if (!token) {
        res.status(400).json({ error: 'Token is required.' });
        return;
      }
      await deactivateDeviceTokenSql(token, req.authUser!.uid);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to deactivate device notification token.' });
    }
  });

  app.get('/api/notifications/subscriptions', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const tokens = await listUserDeviceTokensSql(req.authUser!.uid);
      res.json({ ok: true, subscriptions: tokens });
    } catch {
      res.status(500).json({ error: 'Failed to list push subscriptions.' });
    }
  });

  app.post('/api/notifications/subscriptions', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        subscriptionId?: string;
        token?: string;
        deviceLabel?: string;
        platform?: string;
      };
      const subId = (body.subscriptionId || body.token || '').trim();
      if (subId.length < 6 || subId.length > 4000) {
        res.status(400).json({ error: 'Invalid OneSignal subscription ID.' });
        return;
      }
      await upsertUserDeviceTokenSql({
        uid: req.authUser!.uid,
        token: subId,
        deviceLabel: body.deviceLabel || 'Web Browser',
        platform: body.platform || 'onesignal-web',
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to save OneSignal device subscription.' });
    }
  });

  app.delete('/api/notifications/subscriptions', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as { subscriptionId?: string; token?: string };
      const subId = (body.subscriptionId || body.token || '').trim();
      if (!subId) {
        res.status(400).json({ error: 'Subscription ID is required.' });
        return;
      }
      await deactivateDeviceTokenSql(subId, req.authUser!.uid);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Failed to deactivate push subscription.' });
    }
  });

  // ------------------------------------------------------------------
  // Module A/B/C/D: Departmental Monthly Reports, Worker Commitment & 7-Stage Pipeline
  // ------------------------------------------------------------------

  app.get('/api/departments/reports', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : 'all';
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
    const monthYear = typeof req.query.monthYear === 'string' ? req.query.monthYear.trim() : '';

    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, branchId, { allowAllForNonHq: true });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    if (caller.role === 'department_head' && departmentId) {
      const deptPerm = authorizeDepartmentAccess(caller, departmentId);
      if (!deptPerm.allowed) {
        res.status(403).json({ error: deptPerm.reason || 'Department access denied.' });
        return;
      }
    }

    const branchFilter =
      caller.role === 'super_admin' || caller.role === 'head_pastor'
        ? branchId && branchId !== 'all'
          ? [branchId]
          : null
        : branchId && branchId !== 'all'
          ? [branchId]
          : caller.branchIds;

    const deptFilter =
      departmentId
        ? [departmentId]
        : caller.role === 'department_head' && (caller.departmentIds || []).length > 0
          ? (caller.departmentIds || [])
          : null;

    try {
      const reports = await listDepartmentReportsFilteredSql({
        branchIds: branchFilter,
        departmentIds: deptFilter,
        monthYear: /^\d{4}-\d{2}$/.test(monthYear) ? monthYear : undefined,
      });
      res.json({ ok: true, reports });
    } catch {
      res.status(500).json({ error: 'Failed to load departmental monthly reports.' });
    }
  });

  app.post('/api/departments/reports', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const body = (req.body || {}) as {
      branchId?: string;
      departmentId?: string;
      monthYear?: string;
      activitiesText?: string;
      attendanceSummaryText?: string;
      evangelismSummaryText?: string;
      financialSummaryText?: string;
      challengesText?: string;
      nextMonthPlansText?: string;
      status?: string;
      reviewRemarks?: string;
    };

    const branchId = String(body.branchId || '').trim();
    const departmentId = String(body.departmentId || '').trim();

    const branchPerm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, branchId);
    if (!branchPerm.allowed) {
      res.status(403).json({ error: branchPerm.reason || 'Permission denied.' });
      return;
    }

    const deptPerm = authorizeDepartmentAccess(caller, departmentId);
    if (!deptPerm.allowed) {
      res.status(403).json({ error: deptPerm.reason || 'Department access denied.' });
      return;
    }

    const validation = validateDepartmentReportInput(body);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error || 'Invalid report payload.' });
      return;
    }

    const access = canEditMemberGrowthAccess(caller.role);
    if (
      (validation.normalizedStatus === 'REVIEWED' || (body.reviewRemarks && body.reviewRemarks.trim())) &&
      !access.canReviewDepartmentReport
    ) {
      res.status(403).json({
        error: 'Only Super Administrator, Head Pastor, Branch Pastors, or General Secretaries may mark reports as Reviewed.',
      });
      return;
    }

    try {
      await ensureSqlUser(req.authUser!.uid, req.authUser!.email, req.authUser!.name);
      const report = await upsertDepartmentReportSql({
        branchId,
        departmentId,
        monthYear: String(body.monthYear || '').trim(),
        activitiesText: String(body.activitiesText || '').trim().slice(0, 4000),
        attendanceSummaryText: String(body.attendanceSummaryText || '').trim().slice(0, 2000),
        evangelismSummaryText: String(body.evangelismSummaryText || '').trim().slice(0, 2000),
        financialSummaryText: String(body.financialSummaryText || '').trim().slice(0, 2000),
        challengesText: String(body.challengesText || '').trim().slice(0, 2000),
        nextMonthPlansText: String(body.nextMonthPlansText || '').trim().slice(0, 2000),
        status: validation.normalizedStatus,
        reviewRemarks: access.canReviewDepartmentReport
          ? String(body.reviewRemarks || '').trim().slice(0, 1000)
          : undefined,
        userId: req.authUser!.uid,
        userName: req.authUser!.name || req.authUser!.email,
      });

      await insertActivityLogSql({
        branchId,
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        action: 'department_report_saved',
        targetType: 'department_report',
        targetId: report.reportId,
        summary: `Saved ${validation.normalizedStatus} monthly report (${report.monthYear}) for department ${departmentId}.`,
      });

      res.json({ ok: true, report });
    } catch {
      res.status(500).json({ error: 'Failed to save departmental monthly report.' });
    }
  });

  app.get('/api/members/growth', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : 'all';

    const perm = authorizeRoleAndBranch(
      caller,
      ALL_ACTIVE_ROLES,
      branchId,
      { allowAllForNonHq: true }
    );
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    const branchFilter =
      caller.role === 'super_admin' || caller.role === 'head_pastor'
        ? branchId && branchId !== 'all'
          ? [branchId]
          : null
        : branchId && branchId !== 'all'
          ? [branchId]
          : caller.branchIds;

    const includeEvaluationDetails = (STAFF_COMM_ROLES as readonly string[]).includes(caller.role);

    try {
      const profiles = await listMembersGrowthSql({
        branchIds: branchFilter,
        includeTithe: canViewMemberFinancialCommitment(caller.role),
        includeEvaluationDetails,
      });
      res.json({ ok: true, profiles });
    } catch {
      res.status(500).json({ error: 'Failed to load spiritual growth and worker evaluation profiles.' });
    }
  });

  app.put('/api/members/:memberId/growth', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const memberId = String(req.params.memberId || '').trim();
    if (!memberId) {
      res.status(400).json({ error: 'Member ID is required.' });
      return;
    }

    const body = (req.body || {}) as {
      branchId?: string;
      memberCode?: string;
      firstName?: string;
      lastName?: string;
      phone?: string;
      email?: string;
      entryCategory?: string;
      conversionDate?: string;
      invitedByMemberId?: string;
      invitedByName?: string;
      assignedOfficerId?: string;
      discipleshipCount?: number;
      membershipStage?: string;
      titheCommitmentStatus?: string;
      workerEvaluationScore?: number;
      workerEvaluationNotes?: string;
      trainingSessionsCount?: number;
      spiritualPipeline?: unknown;
    };

    const existingBranch = await getMemberBranchInSql(memberId);
    const effectiveBranchId = existingBranch || String(body.branchId || '').trim();

    if (existingBranch && body.branchId && body.branchId.trim() && existingBranch !== body.branchId.trim()) {
      res.status(403).json({ error: 'Member branch mismatch detected.' });
      return;
    }

    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, effectiveBranchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    const access = canEditMemberGrowthAccess(caller.role);
    if (!access.canEditGrowth) {
      res.status(403).json({ error: 'Your role cannot update spiritual growth profiles.' });
      return;
    }

    try {
      const updated = await upsertMemberGrowthSql({
        memberId,
        memberCode: body.memberCode,
        branchId: effectiveBranchId,
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        email: body.email,
        entryCategory: body.entryCategory,
        conversionDate: body.conversionDate,
        invitedByMemberId: body.invitedByMemberId,
        invitedByName: body.invitedByName,
        assignedOfficerId: body.assignedOfficerId,
        discipleshipCount: body.discipleshipCount,
        membershipStage: body.membershipStage,
        titheCommitmentStatus: body.titheCommitmentStatus,
        canUpdateTithe: access.canEditTitheCommitment,
        workerEvaluationScore: body.workerEvaluationScore,
        workerEvaluationNotes: body.workerEvaluationNotes,
        trainingSessionsCount: body.trainingSessionsCount,
        spiritualPipeline: body.spiritualPipeline,
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        actorName: req.authUser!.name,
      });

      await insertActivityLogSql({
        branchId: effectiveBranchId,
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        action: 'member_growth_updated',
        targetType: 'member',
        targetId: memberId,
        summary: `Updated spiritual growth & worker commitment evaluation for ${memberId}.`,
      });

      res.json({ ok: true, profile: updated });
    } catch {
      res.status(500).json({ error: 'Failed to save member spiritual growth profile.' });
    }
  });

  app.get('/api/members/followup-logs', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : 'all';
    const memberId = typeof req.query.memberId === 'string' ? req.query.memberId.trim() : undefined;

    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, branchId, { allowAllForNonHq: true });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    const branchFilter =
      caller.role === 'super_admin' || caller.role === 'head_pastor'
        ? branchId && branchId !== 'all'
          ? [branchId]
          : null
        : branchId && branchId !== 'all'
          ? [branchId]
          : caller.branchIds;

    try {
      const logs = await listFollowUpLogsFilteredSql({
        branchIds: branchFilter,
        memberId,
      });
      res.json({ ok: true, logs });
    } catch {
      res.status(500).json({ error: 'Failed to load member follow-up logs.' });
    }
  });

  app.post('/api/members/:memberId/followup-logs', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const caller = await resolveCallerRole(req.authUser!);
    const memberId = String(req.params.memberId || '').trim();
    if (!memberId) {
      res.status(400).json({ error: 'Member ID is required.' });
      return;
    }

    const body = (req.body || {}) as {
      branchId?: string;
      contactDate?: string;
      channel?: string;
      outcome?: string;
      notes?: string;
      nextActionDate?: string;
    };

    const existingBranch = await getMemberBranchInSql(memberId);
    const effectiveBranchId = existingBranch || String(body.branchId || '').trim();
    if (existingBranch && body.branchId && body.branchId.trim() && existingBranch !== body.branchId.trim()) {
      res.status(403).json({ error: 'Member branch mismatch detected.' });
      return;
    }

    const perm = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, effectiveBranchId);
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason || 'Permission denied.' });
      return;
    }

    const channel = String(body.channel || 'WHATSAPP').trim().toUpperCase();
    const outcome = String(body.outcome || 'REACHED_POSITIVE').trim().toUpperCase();
    const contactDate = String(body.contactDate || new Date().toISOString().slice(0, 10)).trim();
    if (!['CALL', 'WHATSAPP', 'VISIT', 'EMAIL'].includes(channel)) {
      res.status(400).json({ error: 'Invalid follow-up channel.' });
      return;
    }
    if (
      !['REACHED_POSITIVE', 'NEEDS_PRAYER', 'PROMISED_TO_COME', 'NO_ANSWER', 'RELOCATED'].includes(outcome)
    ) {
      res.status(400).json({ error: 'Invalid follow-up outcome.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(contactDate)) {
      res.status(400).json({ error: 'Contact date must be YYYY-MM-DD.' });
      return;
    }

    try {
      await ensureSqlUser(req.authUser!.uid, req.authUser!.email, req.authUser!.name);
      const log = await createFollowUpLogSql({
        branchId: effectiveBranchId,
        memberId,
        officerId: req.authUser!.uid,
        officerName: req.authUser!.name || req.authUser!.email,
        contactDate,
        channel,
        outcome,
        notes: String(body.notes || '').trim().slice(0, 1000),
        nextActionDate: String(body.nextActionDate || '').trim().slice(0, 20),
        createdByUid: req.authUser!.uid,
      });

      await insertActivityLogSql({
        branchId: effectiveBranchId,
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email,
        action: 'member_followup_logged',
        targetType: 'member',
        targetId: memberId,
        summary: `Logged ${channel} follow-up (${outcome}) for member ${memberId}.`,
      });

      res.status(201).json({ ok: true, log });
    } catch {
      res.status(500).json({ error: 'Failed to create follow-up log.' });
    }
  });

  // ------------------------------------------------------------------
  // 13. Central Admin Access Password System (Super Admin config & User unlock)
  // ------------------------------------------------------------------

  function extractAdminAccessToken(req: Request): string {
    const headerToken = req.headers['x-admin-access-token'];
    if (typeof headerToken === 'string' && headerToken.trim()) {
      return headerToken.trim();
    }
    const bodyToken = (req.body as { sessionToken?: unknown } | undefined)?.sessionToken;
    return typeof bodyToken === 'string' ? bodyToken.trim() : '';
  }

  app.get('/api/admin-access/config', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const caller = await resolveCallerRole(req.authUser!);
      const isSuper = caller.role === 'super_admin' && isCallerApproved(caller.accountStatus);
      const bypassRequired = isRoleBypassingAdminAccess(caller.role);
      const config = await getAdminAccessConfigSql();

      if (isSuper) {
        const activeSessionCount = await countActiveAdminSessionsSql();
        res.json({
          ok: true,
          enabled: config.enabled,
          hasPassword: config.hasPassword,
          hasDbPassword: Boolean(config.hasDbPassword),
          usesEnvPassword: Boolean(config.usesEnvPassword),
          sessionDurationMinutes: config.sessionDurationMinutes,
          enabledSections: config.enabledSections,
          eligibleRoles: config.eligibleRoles,
          activeSessionCount,
          updatedAt: config.updatedAt,
          updatedByName: config.updatedByName,
          isSuperAdmin: true,
          bypassRequired: true,
          isEligible: false,
        });
        return;
      }

      // Non-Super Admins receive strictly non-sensitive availability metadata
      res.json({
        ok: true,
        enabled: config.enabled,
        hasPassword: config.hasPassword,
        sessionDurationMinutes: config.sessionDurationMinutes,
        isSuperAdmin: false,
        bypassRequired,
        isEligible: isRoleEligibleForAdminAccess(caller.role, config.eligibleRoles),
      });
    } catch (err) {
      console.error('GET /api/admin-access/config error:', err);
      res.status(500).json({ error: 'Failed to load admin access configuration.' });
    }
  });

  app.put('/api/admin-access/config', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus) || caller.role !== 'super_admin') {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'denied',
          success: false,
          reason: 'Unauthorized attempt to modify Admin Access configuration',
          ipAddress: ip,
        }).catch(() => undefined);
        res.status(403).json({ error: 'Only the Super Administrator may configure Admin Access.' });
        return;
      }
      const body = (req.body || {}) as {
        enabled?: boolean;
        newPassword?: string;
        confirmPassword?: string;
        clearPassword?: boolean;
        sessionDurationMinutes?: number;
        enabledSections?: unknown;
        eligibleRoles?: unknown;
      };

      const hasNewPassword = Boolean(body.newPassword && body.newPassword.trim().length > 0);
      if (hasNewPassword) {
        const pwCheck = validateNewAdminPassword(
          String(body.newPassword || ''),
          String(body.confirmPassword || '')
        );
        if (!pwCheck.valid) {
          res.status(400).json({ error: pwCheck.error || 'Invalid password.' });
          return;
        }
      }

      const config = await updateAdminAccessSettingsSql({
        enabled: body.enabled,
        sessionDurationMinutes:
          body.sessionDurationMinutes !== undefined
            ? clampSessionDurationMinutes(body.sessionDurationMinutes)
            : undefined,
        enabledSections:
          body.enabledSections !== undefined
            ? sanitizeEnabledSections(body.enabledSections)
            : undefined,
        eligibleRoles:
          body.eligibleRoles !== undefined
            ? sanitizeEligibleRoles(body.eligibleRoles)
            : undefined,
        newPassword: hasNewPassword ? String(body.newPassword) : undefined,
        clearPassword: !hasNewPassword && Boolean(body.clearPassword),
        updatedByUid: req.authUser!.uid,
        updatedByName: req.authUser!.name || req.authUser!.email || 'Super Administrator',
      });

      const activeSessionCount = await countActiveAdminSessionsSql();

      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'config_updated',
        success: true,
        reason: body.clearPassword && !hasNewPassword
          ? 'Super Administrator deleted central Admin Access Password and invalidated active sessions'
          : hasNewPassword
          ? 'Super Administrator set or rotated central Admin Access Password and invalidated active sessions'
          : `Super Administrator updated Admin Access settings (${config.enabled ? 'enabled' : 'disabled'}, ${config.eligibleRoles.length} eligible role(s))`,
        ipAddress: ip,
      });

      res.json({
        ok: true,
        passwordUpdated: hasNewPassword,
        passwordDeleted: Boolean(body.clearPassword && !hasNewPassword),
        config: {
          ...config,
          activeSessionCount,
        },
      });
    } catch (err) {
      console.error('PUT /api/admin-access/config error:', err);
      res.status(500).json({ error: 'Failed to update admin access configuration.' });
    }
  });

  app.delete('/api/admin-access/password', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus) || caller.role !== 'super_admin') {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'denied',
          success: false,
          reason: 'Unauthorized attempt to delete Admin Access password',
          ipAddress: ip,
        }).catch(() => undefined);
        res.status(403).json({ error: 'Only the Super Administrator may delete the Admin Access password.' });
        return;
      }

      const config = await updateAdminAccessSettingsSql({
        clearPassword: true,
        updatedByUid: req.authUser!.uid,
        updatedByName: req.authUser!.name || req.authUser!.email || 'Super Administrator',
      });
      const activeSessionCount = await countActiveAdminSessionsSql();

      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'config_updated',
        success: true,
        reason: 'Super Administrator deleted central Admin Access Password and revoked active sessions',
        ipAddress: ip,
      });

      res.json({
        ok: true,
        config: {
          ...config,
          activeSessionCount,
        },
        message: config.usesEnvPassword
          ? 'Saved database password removed. Note: a server environment Admin Access secret is still active.'
          : 'Admin Access password deleted and all elevated sessions locked.',
      });
    } catch (err) {
      console.error('DELETE /api/admin-access/password error:', err);
      res.status(500).json({ error: 'Failed to delete admin access password.' });
    }
  });

  app.post('/api/admin-access/revoke', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus) || caller.role !== 'super_admin') {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'denied',
          success: false,
          reason: 'Unauthorized attempt to revoke Admin Access sessions',
          ipAddress: ip,
        }).catch(() => undefined);
        res.status(403).json({ error: 'Only the Super Administrator may revoke unlocked sessions.' });
        return;
      }
      const revokedCount = await revokeAllAdminSessionsSql();
      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'revoked',
        success: true,
        reason: `Super Administrator revoked ${revokedCount} active elevated session(s)`,
        ipAddress: ip,
      });
      res.json({
        ok: true,
        revokedCount,
        message: 'All unlocked admin access sessions have been revoked.',
      });
    } catch (err) {
      console.error('POST /api/admin-access/revoke error:', err);
      res.status(500).json({ error: 'Failed to revoke sessions.' });
    }
  });

  app.get('/api/admin-access/audit', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus) || caller.role !== 'super_admin') {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'denied',
          success: false,
          reason: 'Unauthorized attempt to view Admin Access audit logs',
          ipAddress: ip,
        }).catch(() => undefined);
        res.status(403).json({ error: 'Only the Super Administrator may view admin access audit logs.' });
        return;
      }
      const logs = await listAdminAccessAuditLogsSql(150);
      res.json({ ok: true, logs });
    } catch (err) {
      console.error('GET /api/admin-access/audit error:', err);
      res.status(500).json({ error: 'Failed to load admin access audit logs.' });
    }
  });

  app.post('/api/admin-access/verify', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    const email = normalizeEmailAddress(String(req.body?.email || ''));
    const password = String(req.body?.password || '');

    const caller = await resolveCallerRole(req.authUser!);
    if (!isCallerApproved(caller.accountStatus)) {
      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'denied',
        success: false,
        reason: 'Account not approved/active',
        ipAddress: ip,
      }).catch(() => undefined);
      res.status(403).json({ error: 'Your account must be approved and active to unlock Admin Access.' });
      return;
    }

    // Super Administrator & Head Pastor bypass Admin Access Password entirely
    if (isRoleBypassingAdminAccess(caller.role)) {
      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'bypassed',
        success: true,
        reason: 'Direct dashboard access (Admin Access Password bypassed)',
        ipAddress: ip,
      }).catch(() => undefined);
      res.status(400).json({
        error: 'Your account already has direct dashboard access and does not require the Admin Access Password.',
        bypassRequired: true,
      });
      return;
    }

    // Enforce Super Administrator configured role eligibility
    const currentConfig = await getAdminAccessConfigSql();
    if (!isRoleEligibleForAdminAccess(caller.role, currentConfig.eligibleRoles)) {
      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'denied',
        success: false,
        reason: `Role '${caller.role}' is not authorized to request elevated Admin Access`,
        ipAddress: ip,
      }).catch(() => undefined);
      res.status(403).json({
        error: 'Your current role is not authorized to request elevated Admin Access. Please contact the Super Administrator.',
      });
      return;
    }

    if (!email || !password.trim()) {
      res.status(400).json({ error: 'Registered email address and Admin Access Password are required.' });
      return;
    }

    // Security check: email must match authenticated Firebase account
    const authEmail = normalizeEmailAddress(req.authUser!.email || '');
    if (!authEmail || email !== authEmail) {
      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'denied',
        success: false,
        reason: 'Email mismatch with authenticated Firebase account',
        ipAddress: ip,
      }).catch(() => undefined);
      res.status(403).json({
        error: 'The email address provided must match your currently signed-in account.',
      });
      return;
    }

    const rateKey = `${req.authUser!.uid}:${ip}`;
    const limitCheck = checkAdminAccessRateLimit(rateKey);
    if (limitCheck.locked) {
      res.status(429).json({
        error: `Too many incorrect password attempts. Please try again in ${Math.max(
          1,
          Math.ceil(limitCheck.retryAfterSeconds / 60)
        )} minute(s).`,
      });
      return;
    }

    try {
      const check = await verifyAdminAccessPassword(password);
      if (!check.valid) {
        recordAdminAccessFailure(rateKey);
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'denied',
          success: false,
          reason: check.reason || 'Incorrect password or feature disabled',
          ipAddress: ip,
        }).catch(() => undefined);
        const statusCode = check.config.enabled ? 401 : 403;
        res.status(statusCode).json({
          error: check.reason || 'Incorrect Admin Access Password.',
        });
        return;
      }

      clearAdminAccessFailure(rateKey);
      const session = await createAdminSessionSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        durationMinutes: check.config.sessionDurationMinutes,
      });

      await logAdminAccessAuditSql({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        displayName: req.authUser!.name || req.authUser!.email,
        originalRole: caller.role,
        elevatedStatus: 'granted',
        success: true,
        reason: `Unlocked Admin Panel (original role preserved: ${caller.role})`,
        ipAddress: ip,
      }).catch(() => undefined);

      res.json({
        ok: true,
        sessionToken: session.sessionToken,
        expiresAt: session.expiresAt.toISOString(),
        durationMinutes: session.durationMinutes,
        enabledSections: check.config.enabledSections,
        preservedRole: caller.role,
      });
    } catch (err) {
      console.error('POST /api/admin-access/verify error:', err);
      res.status(500).json({ error: 'Admin access verification failed. Please try again.' });
    }
  });

  app.post('/api/admin-access/status', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      const sessionToken = extractAdminAccessToken(req);
      const status = await getValidAdminSessionSql({
        uid: req.authUser!.uid,
        sessionToken,
      });
      if (status.expired) {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'expired',
          success: false,
          reason: 'Temporary Admin Access session expired',
          ipAddress: ip,
        }).catch(() => undefined);
      }
      const roleStillEligible =
        isRoleBypassingAdminAccess(caller.role) ||
        isRoleEligibleForAdminAccess(caller.role, status.eligibleRoles);
      res.json({
        ok: true,
        unlocked: status.valid && roleStillEligible,
        expiresAt: status.expiresAt || null,
        enabledSections: status.valid && roleStillEligible ? status.enabledSections : [],
      });
    } catch (err) {
      console.error('POST /api/admin-access/status error:', err);
      res.status(500).json({ error: 'Failed to verify session status.' });
    }
  });

  app.post('/api/admin-access/lock', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      const sessionToken = extractAdminAccessToken(req);
      const revoked = await revokeAdminSessionByTokenSql({
        uid: req.authUser!.uid,
        sessionToken,
      });
      if (revoked) {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'locked',
          success: true,
          reason: 'Manually locked Admin Panel session (logged out of elevated access)',
          ipAddress: ip,
        }).catch(() => undefined);
      }
      res.json({ ok: true, locked: true });
    } catch (err) {
      console.error('POST /api/admin-access/lock error:', err);
      res.status(500).json({ error: 'Failed to lock admin access session.' });
    }
  });

  app.get('/api/admin-access/panel', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const ip = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
    try {
      const caller = await resolveCallerRole(req.authUser!);
      if (!isCallerApproved(caller.accountStatus)) {
        res.status(403).json({ error: 'Approved account required.' });
        return;
      }
      const sessionToken = extractAdminAccessToken(req);
      const status = await getValidAdminSessionSql({
        uid: req.authUser!.uid,
        sessionToken,
      });
      if (status.expired) {
        await logAdminAccessAuditSql({
          uid: req.authUser!.uid,
          email: req.authUser!.email,
          displayName: req.authUser!.name || req.authUser!.email,
          originalRole: caller.role,
          elevatedStatus: 'expired',
          success: false,
          reason: 'Attempted to access Admin Panel with expired session',
          ipAddress: ip,
        }).catch(() => undefined);
      }
      if (!status.valid || !status.expiresAt) {
        res.status(401).json({
          error: 'Your Admin Access session is locked, expired, or has been revoked. Please unlock again.',
        });
        return;
      }

      if (
        !isRoleBypassingAdminAccess(caller.role) &&
        !isRoleEligibleForAdminAccess(caller.role, status.eligibleRoles)
      ) {
        res.status(403).json({
          error: 'Your current role is no longer authorized for elevated Admin Access.',
        });
        return;
      }

      const data = await getAdminAccessPanelDataSql({
        enabledSections: status.enabledSections,
        expiresAt: status.expiresAt,
      });

      res.json({
        ok: true,
        preservedRole: caller.role,
        data,
      });
    } catch (err) {
      console.error('GET /api/admin-access/panel error:', err);
      res.status(500).json({ error: 'Failed to load protected administrative information.' });
    }
  });

  // ------------------------------------------------------------------
  // Event Google Form Attachment & Registration / Payment Tracking
  // ------------------------------------------------------------------

  const EVENT_REG_STAFF_ROLES = [
    'super_admin',
    'head_pastor',
    'branch_pastor',
    'general_secretary',
    'department_head',
    'financial_secretary',
  ] as const;

  const EVENT_PAYMENT_STATUSES: EventPaymentStatus[] = [
    'paid',
    'unpaid',
    'waived',
    'not_required',
  ];

  const EVENT_VERIFICATION_STATUSES: EventVerificationStatus[] = [
    'pending',
    'verified',
    'rejected',
  ];

  app.get(
    '/api/events/registrations/summary',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const caller = await resolveCallerRole(req.authUser!);
        if (!isCallerApproved(caller.accountStatus) || !EVENT_REG_STAFF_ROLES.includes(caller.role as typeof EVENT_REG_STAFF_ROLES[number])) {
          res.status(403).json({ error: 'Not authorized to view event registrations.' });
          return;
        }
        const isHq = caller.role === 'super_admin' || caller.role === 'head_pastor';
        const summaries = await listEventRegistrationSummariesSql(isHq ? null : caller.branchIds);
        res.json({ ok: true, summaries });
      } catch (err) {
        console.error('GET /api/events/registrations/summary error:', err);
        res.status(500).json({ error: 'Failed to load registration summaries.' });
      }
    }
  );

  app.get(
    '/api/events/:eventId/registrations',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const branchId = String(req.query.branchId || 'headquarters').trim();
        if (!eventId || eventId.length > 128) {
          res.status(400).json({ error: 'Valid eventId is required.' });
          return;
        }
        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(caller, EVENT_REG_STAFF_ROLES, branchId, {
          allowAllForNonHq: true,
        });
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }
        const registrations = await listEventRegistrationsSql(eventId);
        res.json({ ok: true, registrations });
      } catch (err) {
        console.error('GET /api/events/:eventId/registrations error:', err);
        res.status(500).json({ error: 'Failed to load event registrations.' });
      }
    }
  );

  app.post(
    '/api/events/:eventId/registrations/sync-google-form',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const {
          branchId = 'headquarters',
          formId = '',
          requiresPayment = false,
          registrationFeeGHS = 0,
        } = (req.body || {}) as {
          branchId?: string;
          formId?: string;
          requiresPayment?: boolean;
          registrationFeeGHS?: number;
        };

        const googleAccessToken = String(req.headers['x-google-access-token'] || '').trim();
        if (!googleAccessToken) {
          res.status(401).json({
            error: 'Please connect Google Forms first to sync responses.',
            code: 'GOOGLE_REAUTH_REQUIRED',
          });
          return;
        }

        if (!eventId || eventId.length > 128) {
          res.status(400).json({ error: 'Valid eventId is required.' });
          return;
        }
        const trimmedFormId = String(formId || '').trim();
        if (!isValidGoogleFormId(trimmedFormId)) {
          res.status(400).json({
            error:
              'Enter a valid Google Form ID (copied from your form edit link /forms/d/<FORM_ID>/edit).',
          });
          return;
        }

        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(caller, EVENT_REG_STAFF_ROLES, branchId, {
          allowAllForNonHq: true,
        });
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }

        const safeFormId = encodeURIComponent(trimmedFormId);
        const formMetaResp = await fetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        });

        if (formMetaResp.status === 401) {
          res.status(401).json({
            error: 'Your Google Forms session expired. Please reconnect with Google.',
            code: 'GOOGLE_REAUTH_REQUIRED',
          });
          return;
        }
        if (formMetaResp.status === 403) {
          res.status(403).json({
            error:
              'Your Google account does not have view/editor permission on this Google Form, or the form belongs to a different account.',
          });
          return;
        }
        if (formMetaResp.status === 404) {
          res.status(404).json({
            error:
              'Google Form not found. Ensure you used the Form ID from the /d/<FORM_ID>/edit URL (not the public /d/e/ link).',
          });
          return;
        }
        if (!formMetaResp.ok) {
          res.status(502).json({
            error: 'Unable to reach Google Forms API. Verify the Form ID and try again.',
          });
          return;
        }

        interface GoogleFormSchema {
          info?: { title?: string; documentTitle?: string };
          items?: Array<{
            title?: string;
            questionItem?: { question?: { questionId?: string } };
            questionGroupItem?: {
              questions?: Array<{ questionId?: string; rowQuestion?: { title?: string } }>;
            };
          }>;
        }

        const formSchema = (await formMetaResp.json()) as GoogleFormSchema;
        const formTitle =
          (formSchema.info?.title || formSchema.info?.documentTitle || '').trim();
        const questionTitles = new Map<string, string>();
        const orderedQuestionIds: string[] = [];

        for (const item of formSchema.items || []) {
          const itemTitle = (item.title || 'Question').trim();
          const singleId = item.questionItem?.question?.questionId;
          if (singleId) {
            questionTitles.set(singleId, itemTitle);
            orderedQuestionIds.push(singleId);
          }
          for (const gq of item.questionGroupItem?.questions || []) {
            if (gq.questionId) {
              const subLabel = gq.rowQuestion?.title
                ? `${itemTitle} — ${gq.rowQuestion.title}`
                : itemTitle;
              questionTitles.set(gq.questionId, subLabel);
              orderedQuestionIds.push(gq.questionId);
            }
          }
        }

        interface GoogleFormResponseItem {
          responseId?: string;
          createTime?: string;
          lastSubmittedTime?: string;
          respondentEmail?: string;
          answers?: Record<
            string,
            {
              questionId?: string;
              textAnswers?: { answers?: Array<{ value?: string }> };
            }
          >;
        }

        const allResponses: GoogleFormResponseItem[] = [];
        let pageToken: string | undefined;
        let pageCount = 0;

        while (pageCount < 10) {
          pageCount += 1;
          const url = new URL(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses`);
          if (pageToken) {
            url.searchParams.set('pageToken', pageToken);
          }
          const respListRes = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${googleAccessToken}` },
          });

          if (respListRes.status === 401) {
            res.status(401).json({
              error: 'Your Google Forms session expired. Please reconnect with Google.',
              code: 'GOOGLE_REAUTH_REQUIRED',
            });
            return;
          }
          if (!respListRes.ok) {
            res.status(502).json({ error: 'Failed to read Google Form responses.' });
            return;
          }

          const respPage = (await respListRes.json()) as {
            responses?: GoogleFormResponseItem[];
            nextPageToken?: string;
          };
          if (Array.isArray(respPage.responses)) {
            allResponses.push(...respPage.responses);
          }
          if (!respPage.nextPageToken) break;
          pageToken = respPage.nextPageToken;
        }

        const feeNumber =
          typeof registrationFeeGHS === 'number' && Number.isFinite(registrationFeeGHS)
            ? Math.max(0, registrationFeeGHS)
            : 0;

        const mappedItems = allResponses
          .filter((r) => Boolean(r.responseId))
          .map((r, index) => {
            const answerMap = r.answers || {};
            const keysInOrder = [
              ...orderedQuestionIds.filter((qid) => Boolean(answerMap[qid])),
              ...Object.keys(answerMap).filter((qid) => !orderedQuestionIds.includes(qid)),
            ];

            const answers: EventRegistrationAnswer[] = [];
            let detectedName = '';
            let detectedFirstName = '';
            let detectedLastName = '';
            let detectedEmail = (r.respondentEmail || '').trim();
            let detectedPhone = '';
            let detectedPaymentText = '';
            let detectedRef = '';
            let detectedAmount = 0;

            for (const qid of keysInOrder) {
              const entry = answerMap[qid];
              const qTitle = questionTitles.get(qid) || 'Response';
              const valueText = (entry?.textAnswers?.answers || [])
                .map((a) => (a.value || '').trim())
                .filter(Boolean)
                .join(', ');
              if (!valueText) continue;

              answers.push({ question: qTitle, answer: valueText });
              const lowerQ = qTitle.toLowerCase();

              if (!detectedFirstName && /\bfirst\s*name\b/i.test(lowerQ)) {
                detectedFirstName = valueText;
              } else if (!detectedLastName && /\b(last\s*name|surname)\b/i.test(lowerQ)) {
                detectedLastName = valueText;
              } else if (
                !detectedName &&
                /\b(full\s*name|your\s*name|attendee\s*name|member\s*name|participant|name)\b/i.test(
                  lowerQ
                ) &&
                !/branch|church|department|emergency|next of kin/i.test(lowerQ)
              ) {
                detectedName = valueText;
              }

              if (!detectedEmail && /e-?mail/i.test(lowerQ)) {
                detectedEmail = valueText;
              }
              if (!detectedPhone && /phone|tel|mobile|whatsapp|contact\s*num/i.test(lowerQ)) {
                detectedPhone = valueText;
              }
              if (/reference|momo\s*id|transaction\s*id|receipt\s*no/i.test(lowerQ)) {
                detectedRef = detectedRef || valueText;
              }
              if (/amount\s*paid|fee\s*paid|how\s*much/i.test(lowerQ)) {
                const parsedAmt = Number(valueText.replace(/[^0-9.]/g, ''));
                if (Number.isFinite(parsedAmt) && parsedAmt > 0) {
                  detectedAmount = Math.round((parsedAmt + Number.EPSILON) * 100) / 100;
                }
              }
              if (/paid|payment\s*status|have\s*you\s*paid|fee\s*status/i.test(lowerQ)) {
                detectedPaymentText = detectedPaymentText || valueText;
              }
            }

            if (!detectedName && (detectedFirstName || detectedLastName)) {
              detectedName = `${detectedFirstName} ${detectedLastName}`.trim();
            }
            const respondentName = (
              detectedName ||
              detectedEmail ||
              detectedPhone ||
              `Registrant #${index + 1}`
            ).slice(0, 120);

            let paymentStatus = inferPaymentStatusFromText(
              detectedPaymentText,
              Boolean(requiresPayment)
            );
            if (detectedAmount > 0 && paymentStatus === 'unpaid') {
              paymentStatus = 'paid';
            }
            const amountPaidGHS =
              detectedAmount > 0
                ? detectedAmount
                : paymentStatus === 'paid' && feeNumber > 0
                ? feeNumber
                : 0;

            return {
              googleResponseId: String(r.responseId || ''),
              respondentName,
              respondentEmail: detectedEmail.slice(0, 160),
              respondentPhone: detectedPhone.slice(0, 40),
              paymentStatus,
              amountPaidGHS,
              paymentReference: detectedRef.slice(0, 80),
              answers,
              submittedAt: r.lastSubmittedTime || r.createTime || new Date().toISOString(),
            };
          });

        const { inserted, updated } = await upsertGoogleFormResponsesSql({
          eventId,
          branchId: branchId || 'headquarters',
          actorUid: req.authUser!.uid,
          items: mappedItems,
        });

        await insertActivityLogSql({
          branchId: branchId || 'headquarters',
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          action: 'event_google_form_synced',
          targetType: 'event',
          targetId: eventId,
          summary: `Synced ${mappedItems.length} Google Form response(s) (${inserted} new, ${updated} updated).`,
        }).catch(() => undefined);

        const registrations = await listEventRegistrationsSql(eventId);
        res.json({
          ok: true,
          formTitle,
          totalFetched: mappedItems.length,
          inserted,
          updated,
          registrations,
        });
      } catch (err) {
        console.error('POST /api/events/:eventId/registrations/sync-google-form error:', err);
        res.status(500).json({ error: 'Failed to sync Google Form responses.' });
      }
    }
  );

  app.post(
    '/api/events/:eventId/registrations/import-csv',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const { branchId = 'headquarters', items = [] } = (req.body || {}) as {
          branchId?: string;
          items?: Array<{
            respondentName: string;
            respondentEmail?: string;
            respondentPhone?: string;
            paymentStatus?: EventPaymentStatus;
            amountPaidGHS?: number;
            paymentReference?: string;
            submittedAt?: string;
            answers?: EventRegistrationAnswer[];
          }>;
        };

        if (!eventId || !Array.isArray(items) || items.length === 0) {
          res.status(400).json({ error: 'Provide at least one registration row to import.' });
          return;
        }
        if (items.length > 500) {
          res.status(400).json({ error: 'Import is limited to 500 rows per batch.' });
          return;
        }

        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(caller, EVENT_REG_STAFF_ROLES, branchId, {
          allowAllForNonHq: true,
        });
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }

        const sanitized = items
          .filter((item) => item && typeof item.respondentName === 'string' && item.respondentName.trim())
          .map((item) => ({
            respondentName: item.respondentName.trim(),
            respondentEmail: item.respondentEmail || '',
            respondentPhone: item.respondentPhone || '',
            paymentStatus: EVENT_PAYMENT_STATUSES.includes(item.paymentStatus as EventPaymentStatus)
              ? item.paymentStatus
              : 'unpaid',
            amountPaidGHS:
              typeof item.amountPaidGHS === 'number' && Number.isFinite(item.amountPaidGHS)
                ? Math.max(0, item.amountPaidGHS)
                : 0,
            paymentReference: item.paymentReference || '',
            submittedAt: item.submittedAt || new Date().toISOString(),
            answers: Array.isArray(item.answers) ? item.answers.slice(0, 40) : [],
          }));

        const created = await createOrImportRegistrationsSql({
          eventId,
          branchId: branchId || 'headquarters',
          source: 'csv_import',
          actorUid: req.authUser!.uid,
          items: sanitized,
        });

        await insertActivityLogSql({
          branchId: branchId || 'headquarters',
          actorUid: req.authUser!.uid,
          actorEmail: req.authUser!.email,
          action: 'event_registrations_imported',
          targetType: 'event',
          targetId: eventId,
          summary: `Imported ${created.length} event registration record(s) from CSV.`,
        }).catch(() => undefined);

        const registrations = await listEventRegistrationsSql(eventId);
        res.json({ ok: true, importedCount: created.length, registrations });
      } catch (err) {
        console.error('POST /api/events/:eventId/registrations/import-csv error:', err);
        res.status(500).json({ error: 'Failed to import event registrations.' });
      }
    }
  );

  app.post(
    '/api/events/:eventId/registrations',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const {
          branchId = 'headquarters',
          respondentName = '',
          respondentEmail = '',
          respondentPhone = '',
          paymentStatus = 'unpaid',
          amountPaidGHS = 0,
          paymentMethod = '',
          paymentReference = '',
          verificationStatus = 'pending',
          notes = '',
        } = (req.body || {}) as {
          branchId?: string;
          respondentName?: string;
          respondentEmail?: string;
          respondentPhone?: string;
          paymentStatus?: EventPaymentStatus;
          amountPaidGHS?: number;
          paymentMethod?: string;
          paymentReference?: string;
          verificationStatus?: EventVerificationStatus;
          notes?: string;
        };

        if (!eventId || !respondentName.trim()) {
          res.status(400).json({ error: 'Attendee full name is required.' });
          return;
        }

        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(caller, EVENT_REG_STAFF_ROLES, branchId, {
          allowAllForNonHq: true,
        });
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }

        const safePaymentStatus = EVENT_PAYMENT_STATUSES.includes(paymentStatus)
          ? paymentStatus
          : 'unpaid';
        const safeVerification = EVENT_VERIFICATION_STATUSES.includes(verificationStatus)
          ? verificationStatus
          : 'pending';

        const created = await createOrImportRegistrationsSql({
          eventId,
          branchId: branchId || 'headquarters',
          source: 'manual',
          actorUid: req.authUser!.uid,
          items: [
            {
              respondentName: respondentName.trim(),
              respondentEmail: respondentEmail.trim(),
              respondentPhone: respondentPhone.trim(),
              paymentStatus: safePaymentStatus,
              amountPaidGHS: Number.isFinite(Number(amountPaidGHS))
                ? Math.max(0, Number(amountPaidGHS))
                : 0,
              paymentMethod: paymentMethod.trim(),
              paymentReference: paymentReference.trim(),
              verificationStatus: safeVerification,
              verifiedByName: req.authUser!.name || req.authUser!.email,
              notes: notes.trim(),
            },
          ],
        });

        res.json({ ok: true, registration: created[0] });
      } catch (err) {
        console.error('POST /api/events/:eventId/registrations error:', err);
        res.status(500).json({ error: 'Failed to add registration record.' });
      }
    }
  );

  app.patch(
    '/api/events/:eventId/registrations/:registrationId',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const registrationId = String(req.params.registrationId || '').trim();
        const body = (req.body || {}) as {
          branchId?: string;
          paymentStatus?: EventPaymentStatus;
          amountPaidGHS?: number;
          paymentMethod?: string;
          paymentReference?: string;
          verificationStatus?: EventVerificationStatus;
          notes?: string;
        };

        const existing = await getEventRegistrationByIdSql(registrationId);
        if (!existing || existing.eventId !== eventId) {
          res.status(404).json({ error: 'Registration record not found.' });
          return;
        }

        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(
          caller,
          EVENT_REG_STAFF_ROLES,
          existing.branchId || body.branchId || 'headquarters',
          { allowAllForNonHq: true }
        );
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }

        const nextPayment =
          body.paymentStatus !== undefined && EVENT_PAYMENT_STATUSES.includes(body.paymentStatus)
            ? body.paymentStatus
            : undefined;
        const nextVerification =
          body.verificationStatus !== undefined &&
          EVENT_VERIFICATION_STATUSES.includes(body.verificationStatus)
            ? body.verificationStatus
            : undefined;

        const updated = await updateEventRegistrationSql({
          eventId,
          registrationId,
          paymentStatus: nextPayment,
          amountPaidGHS:
            typeof body.amountPaidGHS === 'number' && Number.isFinite(body.amountPaidGHS)
              ? Math.max(0, body.amountPaidGHS)
              : undefined,
          paymentMethod: body.paymentMethod,
          paymentReference: body.paymentReference,
          verificationStatus: nextVerification,
          verifiedByUid: req.authUser!.uid,
          verifiedByName: req.authUser!.name || req.authUser!.email,
          notes: body.notes,
        });

        res.json({ ok: true, registration: updated });
      } catch (err) {
        console.error('PATCH /api/events/:eventId/registrations/:registrationId error:', err);
        res.status(500).json({ error: 'Failed to update registration.' });
      }
    }
  );

  app.delete(
    '/api/events/:eventId/registrations/:registrationId',
    requireFirebaseAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const registrationId = String(req.params.registrationId || '').trim();
        const existing = await getEventRegistrationByIdSql(registrationId);
        if (!existing || existing.eventId !== eventId) {
          res.status(404).json({ error: 'Registration record not found.' });
          return;
        }

        const caller = await resolveCallerRole(req.authUser!);
        const perm = authorizeRoleAndBranch(caller, EVENT_REG_STAFF_ROLES, existing.branchId, {
          allowAllForNonHq: true,
        });
        if (!perm.allowed) {
          res.status(403).json({ error: perm.reason || 'Forbidden.' });
          return;
        }

        await deleteEventRegistrationSql({ eventId, registrationId });
        res.json({ ok: true });
      } catch (err) {
        console.error('DELETE /api/events/:eventId/registrations/:registrationId error:', err);
        res.status(500).json({ error: 'Failed to delete registration.' });
      }
    }
  );

  return app;
}

async function startServer() {
  const app = createApp();

  // Always serve OneSignal Web SDK v16 service worker from root as JavaScript
  // (never fall through to the SPA index.html fallback).
  app.get('/OneSignalSDKWorker.js', (_req, res) => {
    const distWorker = path.resolve(__dirname, 'dist', 'OneSignalSDKWorker.js');
    const publicWorker = path.resolve(__dirname, 'public', 'OneSignalSDKWorker.js');
    const workerPath = fs.existsSync(distWorker)
      ? distWorker
      : fs.existsSync(publicWorker)
      ? publicWorker
      : null;

    if (!workerPath) {
      res.status(404).type('text/plain').send('OneSignalSDKWorker.js not found.');
      return;
    }

    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(workerPath);
  });

  // Mount Vite middlewares in development or static dist in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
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
    // Lightweight in-process Africa/Accra daily birthday check (runs every 15 minutes while awake).
    // Note: Free-tier serverless/scale-to-zero hosts sleep when idle; pair with cron-job.org / GitHub Actions hitting /api/cron/birthdays.
    let lastCheckedAccraDate = '';
    const checkAccraBirthdayWindow = async () => {
      try {
        const now = new Date();
        const todayAccra = getAccraDateParts(now);
        const hourStr = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Accra',
          hour: '2-digit',
          hour12: false,
        }).format(now);
        const currentHourAccra = Number(hourStr);
        const settings = await getBirthdaySettingsSql();
        if (!settings.enabled) return;
        if (currentHourAccra !== settings.sendHourAccra) return;
        if (lastCheckedAccraDate === todayAccra.iso) return;
        lastCheckedAccraDate = todayAccra.iso;
        const cronSecret = (process.env.CRON_SECRET || '').trim();
        if (!cronSecret) return;
        await fetch(`http://127.0.0.1:${PORT}/api/cron/birthdays`, {
          method: 'POST',
          headers: { 'x-cron-secret': cronSecret },
        });
      } catch {
        // Non-fatal; external cron remains primary on scale-to-zero hosts
      }
    };
    const timer = setInterval(() => {
      void checkAccraBirthdayWindow();
    }, 15 * 60 * 1000);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

const isDirectMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (!process.env.VERCEL && isDirectMain) {
  void startServer();
}
