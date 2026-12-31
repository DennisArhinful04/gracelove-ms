import type {
  CampaignType,
  EmailQuotaSummary,
  EmailQueuePriority,
  EventInvitation,
  InvitationDeliveryStatus,
} from '../types/chms';

/** Brevo Free Plan hard cap — never auto-upgrade or assume unlimited sending. */
export const BREVO_FREE_DAILY_LIMIT = 300;
export const BREVO_SMTP_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
export const BREVO_ACCOUNT_ENDPOINT = 'https://api.brevo.com/v3/account';
export const BREVO_SENDERS_ENDPOINT = 'https://api.brevo.com/v3/senders';
export const BREVO_WEBHOOKS_ENDPOINT = 'https://api.brevo.com/v3/webhooks';

export const PRIORITY_RANKS: Record<EmailQueuePriority, number> = {
  critical: 1,
  high: 2,
  normal: 3,
  low: 4,
};

export const PRIORITY_LABELS: Record<EmailQueuePriority, string> = {
  critical: 'Critical (Cancellation / Update)',
  high: 'High (Invitation / Test)',
  normal: 'Normal (24h Reminder)',
  low: 'Low (48h Reminder / Non-Urgent)',
};

/**
 * Returns the UTC/GMT date key (YYYY-MM-DD). Brevo resets its daily free quota
 * at 00:00 UTC, which matches Africa/Accra (GMT+0).
 */
export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the ISO timestamp of the next daily quota reset (00:00:00Z / GMT).
 */
export function getNextQuotaResetIso(date: Date = new Date()): string {
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

export function getPriorityForCampaignType(campaignType: CampaignType): {
  priority: EmailQueuePriority;
  priorityRank: number;
} {
  switch (campaignType) {
    case 'cancellation':
    case 'update':
      return { priority: 'critical', priorityRank: PRIORITY_RANKS.critical };
    case 'invitation':
    case 'test':
      return { priority: 'high', priorityRank: PRIORITY_RANKS.high };
    case 'reminder_24h':
      return { priority: 'normal', priorityRank: PRIORITY_RANKS.normal };
    case 'reminder_48h':
    default:
      return { priority: 'low', priorityRank: PRIORITY_RANKS.low };
  }
}

export interface PrioritizableQueueEntry {
  priorityRank: number;
  queuedAt: string;
}

/**
 * Deterministic comparator: higher priority (lower rank number) first,
 * then FIFO by `queuedAt` timestamp.
 */
export function compareQueueItems(
  a: PrioritizableQueueEntry,
  b: PrioritizableQueueEntry
): number {
  if (a.priorityRank !== b.priorityRank) {
    return a.priorityRank - b.priorityRank;
  }
  return (a.queuedAt || '').localeCompare(b.queuedAt || '');
}

export function calculateQuotaSummary(
  sentToday: number,
  queuedCount: number,
  failedToday: number,
  dailyLimit: number = BREVO_FREE_DAILY_LIMIT,
  now: Date = new Date()
): EmailQuotaSummary {
  const safeLimit = Math.max(0, Math.min(BREVO_FREE_DAILY_LIMIT, Math.floor(dailyLimit)));
  const safeSent = Math.max(0, Math.floor(sentToday));
  const safeQueued = Math.max(0, Math.floor(queuedCount));
  const safeFailed = Math.max(0, Math.floor(failedToday));
  const remainingToday = Math.max(0, safeLimit - safeSent);

  return {
    dailyLimit: safeLimit,
    sentToday: safeSent,
    remainingToday,
    queuedCount: safeQueued,
    failedToday: safeFailed,
    quotaExhausted: remainingToday === 0,
    dateKey: getUtcDateKey(now),
    nextResetAt: getNextQuotaResetIso(now),
  };
}

/**
 * Partitions queued messages into those that can be sent within the remaining
 * Brevo daily free allowance and those that must be safely deferred until reset.
 * Never discards queued items.
 */
export function planQuotaDispatch<T extends PrioritizableQueueEntry>(
  items: T[],
  remainingToday: number
): { toSendNow: T[]; toDefer: T[] } {
  const sorted = [...items].sort(compareQueueItems);
  const allowance = Math.max(0, Math.floor(remainingToday));
  return {
    toSendNow: sorted.slice(0, allowance),
    toDefer: sorted.slice(allowance),
  };
}

export type EmailSubmissionOutcome =
  | 'accepted'
  | 'definite_rejection'
  | 'temporary_error'
  | 'uncertain_timeout'
  | 'quota_limited';

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CONSUMER_FREEMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'aol.com',
  'protonmail.com',
]);

/**
 * Returns true if the sender address uses a consumer freemail domain (e.g. @gmail.com)
 * which frequently fails DMARC alignment or triggers spam filtering on transactional relays.
 */
export function isConsumerFreemailDomain(email?: string | null): boolean {
  if (!email) return false;
  const domain = email.trim().toLowerCase().split('@')[1] || '';
  return CONSUMER_FREEMAIL_DOMAINS.has(domain);
}

/**
 * Deterministic idempotency key per (event, recipient, notificationType, version).
 * Prevents duplicate submissions and wasted Brevo credits on retries/double-clicks.
 */
export function buildEmailIdempotencyKey(
  eventId: string,
  recipientId: string,
  notificationType: string,
  versionTag?: string | number
): string {
  const cleanEvent = String(eventId || 'evt').trim().replace(/[^a-zA-Z0-9_.-]/g, '-');
  const cleanRecipient = String(recipientId || 'rcp').trim().toLowerCase().replace(/[^a-zA-Z0-9_.@-]/g, '-');
  const cleanType = String(notificationType || 'invitation').trim().replace(/[^a-zA-Z0-9_.-]/g, '-');
  const base = `${cleanEvent}:${cleanRecipient}:${cleanType}`;
  if (versionTag !== undefined && versionTag !== '') {
    return `${base}:v${String(versionTag).trim().replace(/[^a-zA-Z0-9_.-]/g, '-')}`.slice(0, 180);
  }
  return base.slice(0, 180);
}

export interface DeduplicateRecipientsResult<T> {
  unique: T[];
  skippedInvalid: number;
  skippedDuplicate: number;
}

/**
 * Filters out empty/invalid emails and deduplicates case-insensitively before calling Brevo.
 */
export function deduplicateRecipients<T extends { email?: string | null }>(
  recipients: T[]
): DeduplicateRecipientsResult<T> {
  const seen = new Set<string>();
  const unique: T[] = [];
  let skippedInvalid = 0;
  let skippedDuplicate = 0;

  for (const r of recipients) {
    const normalized = (r.email || '').trim().toLowerCase();
    if (!normalized || !EMAIL_FORMAT_RE.test(normalized)) {
      skippedInvalid += 1;
      continue;
    }
    if (seen.has(normalized)) {
      skippedDuplicate += 1;
      continue;
    }
    seen.add(normalized);
    unique.push(r);
  }

  return { unique, skippedInvalid, skippedDuplicate };
}

/**
 * Determines whether a delivery record may be safely retried without risking
 * duplicate sends or unnecessary credit consumption.
 * NEVER auto-retry accepted, sent, delivered, processing, or uncertain_timeout records.
 */
export function canSafelyRetryStatus(
  status: InvitationDeliveryStatus,
  submissionOutcome?: EmailSubmissionOutcome | string | null
): boolean {
  if (
    status === 'accepted' ||
    status === 'sent' ||
    status === 'delivered' ||
    status === 'processing' ||
    status === 'complaint' ||
    status === 'cancelled' ||
    status === 'skipped'
  ) {
    return false;
  }
  if (submissionOutcome === 'uncertain_timeout' || submissionOutcome === 'accepted') {
    return false;
  }
  if (status === 'failed' || status === 'deferred') {
    return true;
  }
  return false;
}

/**
 * Status precedence prevents delayed webhook events (e.g. a late "sent"/"request")
 * from overwriting stronger or terminal delivery outcomes (e.g. "delivered", "bounced", "complaint").
 */
const DELIVERY_STATUS_RANK: Record<InvitationDeliveryStatus, number> = {
  cancelled: 100,
  skipped: 100,
  complaint: 95,
  blocked: 90,
  bounced: 85,
  delivered: 80,
  failed: 70,
  deferred: 50,
  sent: 40,
  accepted: 30,
  processing: 20,
  awaiting_provider: 10,
  queued: 5,
};

export function shouldAdvanceDeliveryStatus(
  currentStatus: InvitationDeliveryStatus | string | null | undefined,
  nextStatus: InvitationDeliveryStatus
): boolean {
  if (!currentStatus) return true;
  const cur = currentStatus as InvitationDeliveryStatus;
  if (!(cur in DELIVERY_STATUS_RANK)) return true;
  // Allow retrying a failed record to re-enter accepted/processing/sent/delivered
  if (cur === 'failed' && (nextStatus === 'queued' || nextStatus === 'processing' || nextStatus === 'accepted' || nextStatus === 'sent' || nextStatus === 'delivered')) {
    return true;
  }
  // Allow a deferred message to advance to delivered, bounced, blocked, complaint, or failed
  if (cur === 'deferred' && DELIVERY_STATUS_RANK[nextStatus] > DELIVERY_STATUS_RANK.deferred) {
    return true;
  }
  return DELIVERY_STATUS_RANK[nextStatus] >= DELIVERY_STATUS_RANK[cur];
}

export function shouldCountAsSentToday(
  invitation: Pick<EventInvitation, 'deliveryStatus' | 'sentAt'>,
  todayKey: string = getUtcDateKey()
): boolean {
  if (!invitation.sentAt || !invitation.sentAt.startsWith(todayKey)) {
    return false;
  }
  return (
    invitation.deliveryStatus === 'accepted' ||
    invitation.deliveryStatus === 'sent' ||
    invitation.deliveryStatus === 'delivered' ||
    invitation.deliveryStatus === 'deferred' ||
    invitation.deliveryStatus === 'bounced' ||
    invitation.deliveryStatus === 'blocked' ||
    invitation.deliveryStatus === 'complaint'
  );
}

/**
 * Builds an official Brevo transactional email payload for POST /v3/smtp/email.
 */
export function buildBrevoEmailPayload(args: {
  senderEmail: string;
  senderName: string;
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent: string;
  replyToEmail?: string;
  icsContent?: string;
  icsFilename?: string;
  idempotencyKey?: string;
  tags?: string[];
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    sender: {
      name: args.senderName || 'GraceLove Chapel',
      email: args.senderEmail,
    },
    to: [
      args.toName?.trim()
        ? { email: args.toEmail, name: args.toName.trim() }
        : { email: args.toEmail },
    ],
    subject: args.subject,
    htmlContent: args.htmlContent,
    textContent: args.textContent,
  };

  if (args.replyToEmail?.trim()) {
    payload.replyTo = { email: args.replyToEmail.trim() };
  }

  if (args.icsContent) {
    payload.attachment = [
      {
        name: args.icsFilename || 'event-invitation.ics',
        content: Buffer.from(args.icsContent, 'utf8').toString('base64'),
      },
    ];
  }

  if (args.idempotencyKey) {
    payload.headers = {
      'X-Idempotency-Key': args.idempotencyKey.slice(0, 180),
      'X-Mailin-custom': args.idempotencyKey.slice(0, 180),
    };
  }

  if (args.tags && args.tags.length > 0) {
    payload.tags = args.tags.slice(0, 10);
  }

  return payload;
}

export interface BrevoWebhookUpdate {
  deliveryStatus?: InvitationDeliveryStatus;
  deliveredAt?: string;
  bouncedAt?: string;
  openedAt?: string;
  clickedAt?: string;
  errorMessage?: string;
}

/**
 * Maps official Brevo transactional webhook event names to GraceLove delivery updates.
 * Distinct statuses ensure bounces, blocks, spam complaints, and deferrals are never masked.
 */
export function mapBrevoWebhookEvent(
  eventName: string,
  timestampIso: string = new Date().toISOString(),
  reason?: string
): BrevoWebhookUpdate | null {
  const normalized = (eventName || '').trim().toLowerCase();
  const cleanReason = reason ? reason.trim().slice(0, 220) : '';
  switch (normalized) {
    case 'request':
    case 'sent':
      return {
        deliveryStatus: 'sent',
      };
    case 'delivered':
      return {
        deliveryStatus: 'delivered',
        deliveredAt: timestampIso,
      };
    case 'hard_bounce':
    case 'hardbounce':
    case 'soft_bounce':
    case 'softbounce':
    case 'invalid_email':
    case 'invalid':
      return {
        deliveryStatus: 'bounced',
        bouncedAt: timestampIso,
        errorMessage: cleanReason ? `Brevo ${normalized}: ${cleanReason}` : `Brevo ${normalized}`,
      };
    case 'blocked':
      return {
        deliveryStatus: 'blocked',
        bouncedAt: timestampIso,
        errorMessage: cleanReason ? `Brevo blocked: ${cleanReason}` : 'Brevo blocked recipient',
      };
    case 'spam':
    case 'complaint':
    case 'unsubscribed':
      return {
        deliveryStatus: 'complaint',
        bouncedAt: timestampIso,
        errorMessage: cleanReason ? `Brevo ${normalized}: ${cleanReason}` : `Brevo ${normalized}`,
      };
    case 'opened':
    case 'unique_opened':
    case 'uniqueopened':
    case 'first_opening':
    case 'loaded_by_proxy':
      return {
        openedAt: timestampIso,
      };
    case 'click':
      return {
        clickedAt: timestampIso,
      };
    case 'deferred':
      return {
        deliveryStatus: 'deferred',
        errorMessage: cleanReason ? `Brevo deferred: ${cleanReason}` : 'Brevo temporarily deferred delivery',
      };
    case 'error':
      return {
        deliveryStatus: 'failed',
        errorMessage: cleanReason ? `Brevo error: ${cleanReason}` : 'Brevo delivery error',
      };
    default:
      return null;
  }
}
