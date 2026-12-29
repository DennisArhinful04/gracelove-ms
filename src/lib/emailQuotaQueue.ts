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

export function shouldCountAsSentToday(
  invitation: Pick<EventInvitation, 'deliveryStatus' | 'sentAt'>,
  todayKey: string = getUtcDateKey()
): boolean {
  if (!invitation.sentAt || !invitation.sentAt.startsWith(todayKey)) {
    return false;
  }
  return (
    invitation.deliveryStatus === 'accepted' ||
    invitation.deliveryStatus === 'delivered' ||
    invitation.deliveryStatus === 'bounced'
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
 * Maps official Brevo transactional webhook event names to GraceLove invitation updates.
 */
export function mapBrevoWebhookEvent(
  eventName: string,
  timestampIso: string = new Date().toISOString(),
  reason?: string
): BrevoWebhookUpdate | null {
  const normalized = (eventName || '').trim().toLowerCase();
  switch (normalized) {
    case 'delivered':
      return {
        deliveryStatus: 'delivered',
        deliveredAt: timestampIso,
      };
    case 'hard_bounce':
    case 'soft_bounce':
    case 'invalid_email':
    case 'blocked':
    case 'spam':
      return {
        deliveryStatus: 'bounced',
        bouncedAt: timestampIso,
        errorMessage: reason ? `Brevo ${normalized}: ${reason.slice(0, 180)}` : `Brevo ${normalized}`,
      };
    case 'opened':
    case 'unique_opened':
      return {
        openedAt: timestampIso,
      };
    case 'click':
      return {
        clickedAt: timestampIso,
      };
    case 'deferred':
      return {
        errorMessage: reason ? `Brevo deferred: ${reason.slice(0, 180)}` : 'Brevo temporarily deferred delivery',
      };
    case 'error':
      return {
        deliveryStatus: 'failed',
        errorMessage: reason ? `Brevo error: ${reason.slice(0, 180)}` : 'Brevo delivery error',
      };
    default:
      return null;
  }
}
