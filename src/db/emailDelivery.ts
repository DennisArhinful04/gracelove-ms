import { createHash } from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import {
  mapBrevoWebhookEvent,
  shouldAdvanceDeliveryStatus,
} from '../lib/emailQuotaQueue.ts';
import type { InvitationDeliveryStatus } from '../types/chms.ts';
import { db } from './index.ts';
import { emailDeliveryRecords, emailWebhookEvents } from './schema.ts';

export interface UpsertDeliveryRecordInput {
  idempotencyKey: string;
  providerMessageId?: string;
  campaignId?: string;
  eventId?: string;
  branchId?: string;
  memberId?: string;
  memberName?: string;
  recipientEmail: string;
  notificationType?: string;
  provider?: string;
  status: InvitationDeliveryStatus;
  submissionOutcome?: string;
  failureReason?: string;
  attemptCount?: number;
  sentAt?: string;
}

export async function findDeliveryRecordByKey(idempotencyKey: string) {
  const rows = await db
    .select()
    .from(emailDeliveryRecords)
    .where(eq(emailDeliveryRecords.idempotencyKey, idempotencyKey))
    .limit(1);
  return rows[0] || null;
}

export async function findDeliveryRecordById(id: number) {
  const rows = await db
    .select()
    .from(emailDeliveryRecords)
    .where(eq(emailDeliveryRecords.id, id))
    .limit(1);
  return rows[0] || null;
}

export async function upsertDeliveryRecord(input: UpsertDeliveryRecordInput) {
  const normalizedEmail = input.recipientEmail.trim().toLowerCase();
  const existing = await findDeliveryRecordByKey(input.idempotencyKey);

  if (existing) {
    const nextStatus = shouldAdvanceDeliveryStatus(existing.status, input.status)
      ? input.status
      : (existing.status as InvitationDeliveryStatus);
    const [updated] = await db
      .update(emailDeliveryRecords)
      .set({
        providerMessageId: input.providerMessageId ?? existing.providerMessageId,
        status: nextStatus,
        submissionOutcome: input.submissionOutcome ?? existing.submissionOutcome,
        failureReason:
          input.failureReason !== undefined
            ? input.failureReason.slice(0, 300)
            : existing.failureReason,
        attemptCount:
          input.attemptCount !== undefined
            ? input.attemptCount
            : existing.attemptCount + 1,
        sentAt: input.sentAt || existing.sentAt,
        updatedAt: new Date(),
      })
      .where(eq(emailDeliveryRecords.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(emailDeliveryRecords)
    .values({
      idempotencyKey: input.idempotencyKey.slice(0, 180),
      providerMessageId: (input.providerMessageId || '').slice(0, 200),
      campaignId: (input.campaignId || '').slice(0, 140),
      eventId: (input.eventId || '').slice(0, 140),
      branchId: (input.branchId || 'headquarters').slice(0, 64),
      memberId: (input.memberId || '').slice(0, 140),
      memberName: (input.memberName || '').slice(0, 140),
      recipientEmail: normalizedEmail.slice(0, 160),
      notificationType: (input.notificationType || 'invitation').slice(0, 64),
      provider: (input.provider || 'brevo').slice(0, 32),
      status: input.status,
      submissionOutcome: (input.submissionOutcome || '').slice(0, 48),
      failureReason: (input.failureReason || '').slice(0, 300),
      attemptCount: input.attemptCount ?? 1,
      sentAt: input.sentAt || '',
      updatedAt: new Date(),
    })
    .returning();
  return created;
}

export async function listDeliveryRecords(filters: {
  eventId?: string;
  campaignId?: string;
  limit?: number;
}) {
  const max = Math.max(1, Math.min(500, filters.limit || 250));
  if (filters.campaignId) {
    return db
      .select()
      .from(emailDeliveryRecords)
      .where(eq(emailDeliveryRecords.campaignId, filters.campaignId))
      .orderBy(desc(emailDeliveryRecords.updatedAt))
      .limit(max);
  }
  if (filters.eventId) {
    return db
      .select()
      .from(emailDeliveryRecords)
      .where(eq(emailDeliveryRecords.eventId, filters.eventId))
      .orderBy(desc(emailDeliveryRecords.updatedAt))
      .limit(max);
  }
  return db
    .select()
    .from(emailDeliveryRecords)
    .orderBy(desc(emailDeliveryRecords.updatedAt))
    .limit(max);
}

export async function listWebhookEvents(limitCount = 100) {
  const max = Math.max(1, Math.min(300, limitCount));
  return db
    .select()
    .from(emailWebhookEvents)
    .orderBy(desc(emailWebhookEvents.createdAt))
    .limit(max);
}

export interface ProcessWebhookResult {
  duplicate: boolean;
  matched: boolean;
  recordId: number | null;
  mappedUpdate: ReturnType<typeof mapBrevoWebhookEvent>;
  eventName: string;
}

function buildWebhookDedupKey(args: {
  provider: string;
  eventName: string;
  messageId: string;
  email: string;
  timestampIso: string;
  reason: string;
}): string {
  const raw = [
    args.provider.toLowerCase(),
    args.eventName.toLowerCase(),
    args.messageId.trim(),
    args.email.trim().toLowerCase(),
    args.timestampIso.trim(),
    args.reason.trim().slice(0, 80),
  ].join('|');
  return createHash('sha256').update(raw).digest('hex');
}

/**
 * Idempotently stores a verified Brevo webhook event and updates the matching
 * email_delivery_records row without allowing late events to downgrade terminal statuses.
 */
export async function processBrevoWebhookEventSql(args: {
  provider: string;
  eventName: string;
  messageId?: string;
  email?: string;
  timestampIso: string;
  reason?: string;
  payload: Record<string, unknown>;
}): Promise<ProcessWebhookResult> {
  const messageId = (args.messageId || '').trim();
  const email = (args.email || '').trim().toLowerCase();
  const reason = (args.reason || '').trim().slice(0, 260);
  const mappedUpdate = mapBrevoWebhookEvent(args.eventName, args.timestampIso, reason);
  const dedupKey = buildWebhookDedupKey({
    provider: args.provider,
    eventName: args.eventName,
    messageId,
    email,
    timestampIso: args.timestampIso,
    reason,
  });

  // 1. Check idempotency ledger
  const existingEvt = await db
    .select({ id: emailWebhookEvents.id })
    .from(emailWebhookEvents)
    .where(eq(emailWebhookEvents.dedupKey, dedupKey))
    .limit(1);

  if (existingEvt.length > 0) {
    return {
      duplicate: true,
      matched: false,
      recordId: null,
      mappedUpdate,
      eventName: args.eventName,
    };
  }

  // 2. Match delivery record strictly by providerMessageId first, else custom idempotency header, else latest matching recipient email
  let targetRecord: (typeof emailDeliveryRecords.$inferSelect) | null = null;
  if (messageId) {
    const byMsg = await db
      .select()
      .from(emailDeliveryRecords)
      .where(eq(emailDeliveryRecords.providerMessageId, messageId))
      .limit(1);
    targetRecord = byMsg[0] || null;
  }

  const customHeaderKey =
    typeof args.payload['X-Mailin-custom'] === 'string'
      ? args.payload['X-Mailin-custom'].trim()
      : typeof args.payload['x-mailin-custom'] === 'string'
      ? args.payload['x-mailin-custom'].trim()
      : '';
  if (!targetRecord && customHeaderKey) {
    targetRecord = await findDeliveryRecordByKey(customHeaderKey);
  }

  if (!targetRecord && email) {
    const byEmail = await db
      .select()
      .from(emailDeliveryRecords)
      .where(sql`lower(${emailDeliveryRecords.recipientEmail}) = ${email}`)
      .orderBy(desc(emailDeliveryRecords.updatedAt))
      .limit(1);
    targetRecord = byEmail[0] || null;
  }

  // 3. Apply status update safely
  if (targetRecord && mappedUpdate) {
    const nextStatus =
      mappedUpdate.deliveryStatus &&
      shouldAdvanceDeliveryStatus(targetRecord.status, mappedUpdate.deliveryStatus)
        ? mappedUpdate.deliveryStatus
        : targetRecord.status;

    await db
      .update(emailDeliveryRecords)
      .set({
        status: nextStatus,
        lastWebhookEvent: args.eventName.slice(0, 64),
        deliveredAt: mappedUpdate.deliveredAt || targetRecord.deliveredAt,
        bouncedAt: mappedUpdate.bouncedAt || targetRecord.bouncedAt,
        openedAt: mappedUpdate.openedAt || targetRecord.openedAt,
        clickedAt: mappedUpdate.clickedAt || targetRecord.clickedAt,
        failureReason: mappedUpdate.errorMessage
          ? mappedUpdate.errorMessage.slice(0, 300)
          : nextStatus === 'delivered'
          ? ''
          : targetRecord.failureReason,
        updatedAt: new Date(),
      })
      .where(eq(emailDeliveryRecords.id, targetRecord.id));
  }

  // 4. Persist webhook event record
  await db
    .insert(emailWebhookEvents)
    .values({
      dedupKey,
      provider: args.provider.slice(0, 32),
      eventName: args.eventName.slice(0, 64),
      providerMessageId: messageId.slice(0, 200),
      recipientEmail: email.slice(0, 160),
      reason,
      eventTimestamp: args.timestampIso.slice(0, 64),
      matchedRecordId: targetRecord ? String(targetRecord.id) : '',
      payloadJson: JSON.stringify(args.payload).slice(0, 2000),
    })
    .onConflictDoNothing();

  return {
    duplicate: false,
    matched: Boolean(targetRecord),
    recordId: targetRecord ? targetRecord.id : null,
    mappedUpdate,
    eventName: args.eventName,
  };
}
