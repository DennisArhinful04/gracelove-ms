/**
 * GraceLove Chapel — Firebase Cloud Functions (v2) for Brevo Free-Plan Email Automation
 *
 * Strictly uses Brevo's free transactional email API (max 300 sends/day).
 * Never enables paid upgrades or pay-as-you-go billing.
 *
 * Deploy separately on a Firebase Blaze plan project:
 *   cd functions && npm install
 *   firebase functions:secrets:set BREVO_API_KEY
 *   firebase functions:secrets:set EMAIL_WEBHOOK_SECRET
 *   firebase functions:secrets:set EVENT_TOKEN_SECRET
 *   firebase deploy --only functions
 *
 * Configure EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME, and APP_URL via
 * functions/.env.<project-id> before deploying.
 */
import * as crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';

admin.initializeApp();
const db = admin.firestore();

const BREVO_API_KEY = defineSecret('BREVO_API_KEY');
const EMAIL_WEBHOOK_SECRET = defineSecret('EMAIL_WEBHOOK_SECRET');
const EVENT_TOKEN_SECRET = defineSecret('EVENT_TOKEN_SECRET');

const BREVO_SMTP_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const BREVO_FREE_DAILY_LIMIT = 300;
const CHURCH_ID = 'gracelove-chapel';
const FROM_EMAIL = process.env.EMAIL_FROM_ADDRESS || '';
const FROM_NAME = process.env.EMAIL_FROM_NAME || 'GraceLove Chapel';
const APP_URL = (process.env.APP_URL || '').replace(/\/+$/, '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface EventDoc {
  id: string;
  churchId: string;
  branchId: string;
  title: string;
  category: string;
  description?: string;
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  venue?: string;
  organizer?: string;
  publicationStatus?: string;
  status?: string;
  audienceType?: string;
  audienceBranchIds?: string[];
  audienceDepartmentIds?: string[];
  audienceMemberIds?: string[];
  calendarSequence?: number;
  notificationSettings?: {
    sendOnPublish?: boolean;
    send48hReminder?: boolean;
    send24hReminder?: boolean;
    notifyOnUpdate?: boolean;
    replyToEmail?: string;
  };
}

interface MemberDoc {
  id: string;
  branchId: string;
  firstName: string;
  lastName: string;
  email?: string;
  status: string;
}

function getUtcDateKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function getNextQuotaResetIso(d: Date = new Date()): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

function getPriority(campaignType: string): { priority: string; rank: number } {
  if (campaignType === 'cancellation' || campaignType === 'update') {
    return { priority: 'critical', rank: 1 };
  }
  if (campaignType === 'invitation' || campaignType === 'test') {
    return { priority: 'high', rank: 2 };
  }
  if (campaignType === 'reminder_24h') {
    return { priority: 'normal', rank: 3 };
  }
  return { priority: 'low', rank: 4 };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function signToken(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function safeEquals(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function resolveRecipientsFromBackend(ev: EventDoc, isReminder: boolean): Promise<MemberDoc[]> {
  const [membersSnap, branchesSnap, deptMemSnap, prefsSnap] = await Promise.all([
    db.collection('members').where('churchId', '==', CHURCH_ID).get(),
    db.collection('branches').where('churchId', '==', CHURCH_ID).get(),
    db.collection('departmentMemberships').where('churchId', '==', CHURCH_ID).get(),
    db.collection('memberNotificationPreferences').where('churchId', '==', CHURCH_ID).get(),
  ]);

  const activeBranches = new Set(
    branchesSnap.docs.filter((d) => d.data().status === 'active').map((d) => d.id)
  );
  const deptMembers = new Set<string>();
  const targetDepts = new Set(ev.audienceDepartmentIds || []);
  for (const doc of deptMemSnap.docs) {
    if (targetDepts.has(doc.data().departmentId)) {
      deptMembers.add(doc.data().memberId);
    }
  }
  const prefsByMember = new Map<string, admin.firestore.DocumentData>();
  for (const doc of prefsSnap.docs) {
    prefsByMember.set(doc.id, doc.data());
  }

  const audience = ev.audienceType || (ev.branchId === 'all' ? 'all_church' : 'branch');
  const selectedBranches = new Set(ev.audienceBranchIds || []);
  const selectedMembers = new Set(ev.audienceMemberIds || []);
  const seenEmails = new Set<string>();
  const result: MemberDoc[] = [];

  for (const doc of membersSnap.docs) {
    const m = doc.data() as MemberDoc;
    if (m.status !== 'active') continue;
    const email = (m.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seenEmails.has(email)) continue;

    let match = false;
    if (audience === 'all_church') match = activeBranches.has(m.branchId);
    else if (audience === 'branch') match = m.branchId === ev.branchId;
    else if (audience === 'selected_branches') match = selectedBranches.has(m.branchId);
    else if (audience === 'department') match = deptMembers.has(m.id);
    else if (audience === 'selected_members') match = selectedMembers.has(m.id);

    if (!match) continue;

    const pref = prefsByMember.get(m.id);
    if (pref?.unsubscribed) continue;
    if (isReminder && pref?.reminderPreferences === false) continue;
    if (audience === 'all_church' && pref?.eventNotifications === false) continue;
    if ((audience === 'branch' || audience === 'selected_branches') && pref?.branchNotifications === false) continue;
    if (audience === 'department' && pref?.departmentNotifications === false) continue;

    seenEmails.add(email);
    result.push({ ...m, email });
  }

  return result;
}

async function getRemainingDailyAllowance(dateKey: string): Promise<number> {
  const usageRef = db.collection('emailUsageDaily').doc(dateKey);
  const snap = await usageRef.get();
  const sentToday = snap.exists ? Number(snap.data()?.sentCount || 0) : 0;
  return Math.max(0, BREVO_FREE_DAILY_LIMIT - sentToday);
}

async function incrementDailyUsage(dateKey: string, deltaSent: number, deltaFailed: number): Promise<void> {
  const usageRef = db.collection('emailUsageDaily').doc(dateKey);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(usageRef);
    const prevSent = snap.exists ? Number(snap.data()?.sentCount || 0) : 0;
    const prevFailed = snap.exists ? Number(snap.data()?.failedCount || 0) : 0;
    tx.set(
      usageRef,
      {
        dateKey,
        churchId: CHURCH_ID,
        provider: 'brevo',
        dailyLimit: BREVO_FREE_DAILY_LIMIT,
        sentCount: prevSent + deltaSent,
        failedCount: prevFailed + deltaFailed,
        queuedCount: snap.exists ? Number(snap.data()?.queuedCount || 0) : 0,
        lastSentAt: deltaSent > 0 ? new Date().toISOString() : snap.data()?.lastSentAt || '',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

async function dispatchSingleViaBrevo(args: {
  ev: EventDoc;
  campaignType: string;
  idempotencyKey: string;
  member: MemberDoc;
  apiKey: string;
  tokenSecret: string;
}): Promise<{ accepted: boolean; quotaLimited?: boolean; messageId?: string; error?: string }> {
  const { ev, campaignType, idempotencyKey, member, apiKey, tokenSecret } = args;
  const rsvpToken = signToken(
    {
      typ: 'rsvp',
      eventId: ev.id,
      memberId: member.id,
      memberName: `${member.firstName} ${member.lastName}`.trim(),
      branchId: member.branchId,
      exp: Math.floor(Date.now() / 1000) + 45 * 86400,
    },
    tokenSecret
  );
  const rsvpLink = APP_URL
    ? `${APP_URL}/?rsvp=${encodeURIComponent(rsvpToken)}&event=${encodeURIComponent(ev.id)}`
    : '';
  const subjectPrefix =
    campaignType === 'cancellation'
      ? 'Event Cancelled'
      : campaignType === 'reminder_48h'
      ? 'Reminder (48 Hours)'
      : campaignType === 'reminder_24h'
      ? 'Final Reminder'
      : "You're Invited";

  const resp = await fetch(BREVO_SMTP_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: FROM_NAME, email: FROM_EMAIL },
      to: [{ email: member.email, name: `${member.firstName} ${member.lastName}`.trim() }],
      subject: `${subjectPrefix}: ${ev.title} — GraceLove Chapel`,
      htmlContent: `<div style="font-family:Inter,Arial,sans-serif;color:#172B18;"><h2>${escapeHtml(subjectPrefix)}: ${escapeHtml(ev.title)}</h2><p>Dear ${escapeHtml(member.firstName || 'Member')},</p><p>${escapeHtml(ev.description || 'GraceLove Chapel warmly invites you to join us.')}</p>${rsvpLink ? `<p><a href="${escapeHtml(rsvpLink)}" style="background:#06602B;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">RSVP Now</a></p>` : ''}</div>`,
      textContent: `${subjectPrefix}: ${ev.title}\n\nDear ${member.firstName || 'Member'},\n${ev.description || 'GraceLove Chapel warmly invites you to join us.'}${rsvpLink ? `\n\nRSVP: ${rsvpLink}` : ''}`,
      headers: {
        'X-Idempotency-Key': `${idempotencyKey}:${member.id}`.slice(0, 180),
      },
      tags: ['gracelove-chapel', campaignType],
    }),
  });

  if (resp.ok || resp.status === 201 || resp.status === 202) {
    const data = (await resp.json().catch(() => ({}))) as { messageId?: string };
    return { accepted: true, messageId: data.messageId || undefined };
  }

  const errText = await resp.text();
  if (resp.status === 429 || /limit|quota|credit/i.test(errText)) {
    return { accepted: false, quotaLimited: true, error: `Brevo quota reached (${resp.status})` };
  }
  return { accepted: false, error: `Brevo HTTP ${resp.status}: ${errText.slice(0, 160)}` };
}

async function dispatchCampaignViaBrevo(
  ev: EventDoc,
  campaignType: 'invitation' | 'reminder_48h' | 'reminder_24h' | 'cancellation',
  idempotencyKey: string,
  apiKey: string,
  tokenSecret: string
): Promise<void> {
  if (!apiKey || !FROM_EMAIL) {
    console.warn('Brevo provider not configured; skipping dispatch for', ev.id);
    return;
  }

  const campaignRef = db.collection('eventNotificationCampaigns').doc(idempotencyKey);
  const created = await db.runTransaction(async (tx) => {
    const snap = await tx.get(campaignRef);
    if (snap.exists && snap.data()?.status !== 'failed') return false;
    tx.set(campaignRef, {
      campaignId: idempotencyKey,
      eventId: ev.id,
      eventTitle: ev.title,
      churchId: CHURCH_ID,
      branchId: ev.branchId,
      campaignType,
      audienceType: ev.audienceType || (ev.branchId === 'all' ? 'all_church' : 'branch'),
      audienceLabel: ev.branchId === 'all' ? 'Entire GraceLove Chapel' : ev.branchId,
      idempotencyKey,
      status: 'processing',
      provider: 'brevo',
      startedAt: new Date().toISOString(),
      recipientCount: 0,
      successCount: 0,
      failureCount: 0,
      queuedCount: 0,
      createdBy: 'cloud-function',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  });

  if (!created) return;

  const recipients = await resolveRecipientsFromBackend(ev, campaignType.startsWith('reminder'));
  const todayKey = getUtcDateKey();
  let remaining = await getRemainingDailyAllowance(todayKey);
  const nextResetAt = getNextQuotaResetIso();
  const { priority, rank } = getPriority(campaignType);

  let successCount = 0;
  let failureCount = 0;
  let queuedCount = 0;
  let quotaHit = false;

  for (const member of recipients) {
    const invitationId = `${idempotencyKey}__${member.id}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);

    if (quotaHit || remaining <= 0) {
      queuedCount += 1;
      await db.collection('emailQueue').doc(invitationId).set({
        id: invitationId,
        churchId: CHURCH_ID,
        branchId: member.branchId,
        campaignId: idempotencyKey,
        eventId: ev.id,
        eventTitle: ev.title,
        campaignType,
        memberId: member.id,
        firstName: member.firstName,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        recipientEmail: member.email,
        priority,
        priorityRank: rank,
        status: 'deferred_quota',
        attempts: 0,
        lastError: `Deferred until ${nextResetAt} (Brevo 300/day free quota reached).`,
        scheduledAfter: nextResetAt,
        queuedAt: new Date().toISOString(),
        createdBy: 'cloud-function',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await db.collection('eventInvitations').doc(invitationId).set({
        invitationId,
        eventId: ev.id,
        campaignId: idempotencyKey,
        churchId: CHURCH_ID,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        recipientEmail: member.email,
        branchId: member.branchId,
        deliveryStatus: 'queued',
        errorMessage: `Queued for ${nextResetAt} (Brevo 300/day free quota reached).`,
        createdBy: 'cloud-function',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      continue;
    }

    const res = await dispatchSingleViaBrevo({
      ev,
      campaignType,
      idempotencyKey,
      member,
      apiKey,
      tokenSecret,
    });

    if (res.quotaLimited) {
      quotaHit = true;
      queuedCount += 1;
      await db.collection('emailQueue').doc(invitationId).set({
        id: invitationId,
        churchId: CHURCH_ID,
        branchId: member.branchId,
        campaignId: idempotencyKey,
        eventId: ev.id,
        eventTitle: ev.title,
        campaignType,
        memberId: member.id,
        firstName: member.firstName,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        recipientEmail: member.email,
        priority,
        priorityRank: rank,
        status: 'deferred_quota',
        attempts: 1,
        lastError: res.error || 'Brevo quota reached',
        scheduledAfter: nextResetAt,
        queuedAt: new Date().toISOString(),
        createdBy: 'cloud-function',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      continue;
    }

    if (res.accepted) {
      remaining -= 1;
      successCount += 1;
      await db.collection('eventInvitations').doc(invitationId).set({
        invitationId,
        eventId: ev.id,
        campaignId: idempotencyKey,
        churchId: CHURCH_ID,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        recipientEmail: member.email,
        branchId: member.branchId,
        deliveryStatus: 'accepted',
        providerMessageId: res.messageId || '',
        sentAt: new Date().toISOString(),
        createdBy: 'cloud-function',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      failureCount += 1;
      await db.collection('eventInvitations').doc(invitationId).set({
        invitationId,
        eventId: ev.id,
        campaignId: idempotencyKey,
        churchId: CHURCH_ID,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        recipientEmail: member.email,
        branchId: member.branchId,
        deliveryStatus: 'failed',
        errorMessage: res.error || 'Brevo dispatch failed',
        createdBy: 'cloud-function',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }

  await incrementDailyUsage(todayKey, successCount, failureCount);

  const finalStatus =
    queuedCount > 0 && successCount > 0
      ? 'partial_queued'
      : queuedCount > 0
      ? 'queued'
      : failureCount > 0 && successCount > 0
      ? 'partial_failure'
      : failureCount > 0
      ? 'failed'
      : 'accepted';

  await campaignRef.update({
    status: finalStatus,
    recipientCount: recipients.length,
    successCount,
    failureCount,
    queuedCount,
    completedAt: new Date().toISOString(),
  });
}

// 1. Trigger automatic invitations on publish or cancellation
export const onEventPublishedOrCancelled = onDocumentWritten(
  {
    document: 'events/{eventId}',
    secrets: [BREVO_API_KEY, EVENT_TOKEN_SECRET],
  },
  async (event) => {
    const before = event.data?.before?.data() as EventDoc | undefined;
    const after = event.data?.after?.data() as EventDoc | undefined;
    if (!after) return;

    const prevStatus = before?.publicationStatus || before?.status;
    const nextStatus = after.publicationStatus || after.status;

    if (nextStatus === 'published' && prevStatus !== 'published' && after.notificationSettings?.sendOnPublish) {
      await dispatchCampaignViaBrevo(
        after,
        'invitation',
        `${after.id}__invitation__v0`,
        BREVO_API_KEY.value(),
        EVENT_TOKEN_SECRET.value()
      );
    } else if (nextStatus === 'cancelled' && prevStatus !== 'cancelled' && after.notificationSettings?.notifyOnUpdate) {
      await dispatchCampaignViaBrevo(
        after,
        'cancellation',
        `${after.id}__cancellation__v${after.calendarSequence || 1}`,
        BREVO_API_KEY.value(),
        EVENT_TOKEN_SECRET.value()
      );
    }
  }
);

// 2. Scheduled 48h and 24h Reminders (runs every hour in Africa/Accra GMT)
export const processScheduledEventReminders = onSchedule(
  {
    schedule: 'every 60 minutes',
    timeZone: 'Africa/Accra',
    secrets: [BREVO_API_KEY, EVENT_TOKEN_SECRET],
  },
  async () => {
    const nowMs = Date.now();
    const eventsSnap = await db
      .collection('events')
      .where('churchId', '==', CHURCH_ID)
      .where('publicationStatus', '==', 'published')
      .get();

    for (const doc of eventsSnap.docs) {
      const ev = doc.data() as EventDoc;
      const startMs = Date.parse(`${ev.startDate}T${ev.startTime || '09:00'}:00Z`);
      if (!Number.isFinite(startMs)) continue;
      const hoursUntil = (startMs - nowMs) / (1000 * 60 * 60);
      if (hoursUntil <= 0) continue;

      if (ev.notificationSettings?.send48hReminder && hoursUntil <= 48 && hoursUntil > 24) {
        await dispatchCampaignViaBrevo(
          ev,
          'reminder_48h',
          `${ev.id}__reminder_48h__v0`,
          BREVO_API_KEY.value(),
          EVENT_TOKEN_SECRET.value()
        );
      } else if (ev.notificationSettings?.send24hReminder && hoursUntil <= 24) {
        await dispatchCampaignViaBrevo(
          ev,
          'reminder_24h',
          `${ev.id}__reminder_24h__v0`,
          BREVO_API_KEY.value(),
          EVENT_TOKEN_SECRET.value()
        );
      }
    }
  }
);

// 3. Resume Queued Emails When Brevo Daily Free Quota Resets (00:05 GMT daily)
export const processEmailQueue = onSchedule(
  {
    schedule: '5 0 * * *',
    timeZone: 'Africa/Accra',
    secrets: [BREVO_API_KEY, EVENT_TOKEN_SECRET],
  },
  async () => {
    const apiKey = BREVO_API_KEY.value();
    if (!apiKey || !FROM_EMAIL) return;

    const todayKey = getUtcDateKey();
    let remaining = await getRemainingDailyAllowance(todayKey);
    if (remaining <= 0) return;

    const qSnap = await db
      .collection('emailQueue')
      .where('churchId', '==', CHURCH_ID)
      .where('status', 'in', ['queued', 'deferred_quota'])
      .get();

    const items = qSnap.docs
      .map((d) => ({ ref: d.ref, data: d.data() }))
      .sort((a, b) => {
        const ra = Number(a.data.priorityRank || 4);
        const rb = Number(b.data.priorityRank || 4);
        if (ra !== rb) return ra - rb;
        return String(a.data.queuedAt || '').localeCompare(String(b.data.queuedAt || ''));
      });

    let sent = 0;
    let failed = 0;

    for (const entry of items) {
      if (remaining <= 0) break;
      const d = entry.data;
      const evSnap = await db.collection('events').doc(String(d.eventId)).get();
      if (!evSnap.exists) continue;
      const ev = evSnap.data() as EventDoc;

      const res = await dispatchSingleViaBrevo({
        ev,
        campaignType: String(d.campaignType || 'invitation'),
        idempotencyKey: String(d.campaignId),
        member: {
          id: String(d.memberId),
          branchId: String(d.branchId),
          firstName: String(d.firstName || 'Member'),
          lastName: String(d.memberName || '').replace(String(d.firstName || ''), '').trim(),
          email: String(d.recipientEmail),
          status: 'active',
        },
        apiKey,
        tokenSecret: EVENT_TOKEN_SECRET.value(),
      });

      if (res.quotaLimited) break;

      if (res.accepted) {
        remaining -= 1;
        sent += 1;
        await entry.ref.update({
          status: 'sent',
          providerMessageId: res.messageId || '',
          processedAt: new Date().toISOString(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await db.collection('eventInvitations').doc(String(d.id)).set(
          {
            deliveryStatus: 'accepted',
            providerMessageId: res.messageId || '',
            sentAt: new Date().toISOString(),
            errorMessage: '',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        failed += 1;
        await entry.ref.update({
          status: 'failed',
          attempts: Number(d.attempts || 0) + 1,
          lastError: res.error || 'Dispatch failed',
          processedAt: new Date().toISOString(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    if (sent > 0 || failed > 0) {
      await incrementDailyUsage(todayKey, sent, failed);
    }
  }
);

// 4. Verified Delivery Status Webhook Handler (Brevo Bearer Token Auth)
export const emailDeliveryWebhook = onRequest(
  { secrets: [EMAIL_WEBHOOK_SECRET] },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const secret = EMAIL_WEBHOOK_SECRET.value();
    const authHeader = String(req.headers.authorization || '').trim();
    const provided = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : String(req.headers['x-webhook-secret'] || '').trim();

    if (!secret || !provided || !safeEquals(provided, secret)) {
      res.status(401).send('Unauthorized webhook request');
      return;
    }

    const payload = req.body as {
      event?: string;
      'message-id'?: string;
      ts_event?: number;
      date?: string;
      reason?: string;
    };

    const providerId = payload?.['message-id'];
    const eventName = String(payload?.event || '').toLowerCase();
    if (providerId && eventName) {
      const qSnap = await db
        .collection('eventInvitations')
        .where('providerMessageId', '==', providerId)
        .limit(1)
        .get();
      if (!qSnap.empty) {
        const ref = qSnap.docs[0].ref;
        const ts =
          typeof payload.ts_event === 'number'
            ? new Date(payload.ts_event * 1000).toISOString()
            : payload.date || new Date().toISOString();

        if (eventName === 'delivered') {
          await ref.update({ deliveryStatus: 'delivered', deliveredAt: ts, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
          await db.collection('emailUsageDaily').doc(getUtcDateKey(new Date(ts))).set(
            { lastDeliveredAt: ts, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
            { merge: true }
          );
        } else if (
          [
            'hard_bounce',
            'hardbounce',
            'soft_bounce',
            'softbounce',
            'invalid_email',
            'invalid',
          ].includes(eventName)
        ) {
          await ref.update({
            deliveryStatus: 'bounced',
            bouncedAt: ts,
            errorMessage: payload.reason ? `Brevo ${eventName}: ${payload.reason.slice(0, 180)}` : `Brevo ${eventName}`,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } else if (eventName === 'blocked') {
          await ref.update({
            deliveryStatus: 'blocked',
            bouncedAt: ts,
            errorMessage: payload.reason ? `Brevo blocked: ${payload.reason.slice(0, 180)}` : 'Brevo blocked recipient',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } else if (['spam', 'complaint', 'unsubscribed'].includes(eventName)) {
          await ref.update({
            deliveryStatus: 'complaint',
            bouncedAt: ts,
            errorMessage: payload.reason ? `Brevo ${eventName}: ${payload.reason.slice(0, 180)}` : `Brevo ${eventName}`,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } else if (eventName === 'deferred') {
          await ref.update({
            deliveryStatus: 'deferred',
            errorMessage: payload.reason ? `Brevo deferred: ${payload.reason.slice(0, 180)}` : 'Brevo deferred delivery',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } else if (['opened', 'unique_opened', 'uniqueopened', 'first_opening', 'loaded_by_proxy'].includes(eventName)) {
          await ref.update({ openedAt: ts, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        } else if (eventName === 'click') {
          await ref.update({ clickedAt: ts, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        } else if (eventName === 'error') {
          await ref.update({
            deliveryStatus: 'failed',
            errorMessage: payload.reason ? `Brevo error: ${payload.reason.slice(0, 180)}` : 'Brevo error',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    }

    res.status(200).json({ received: true, provider: 'brevo' });
  }
);

// 5. Daily Automated Member Birthday Notifications (07:00 Africa/Accra GMT)
// Dynamically resolves General Secretary + relevant Departmental Heads (no hardcoded UIDs),
// enforces idempotency per (memberId, birthdayYear, notificationType, recipientUid),
// creates in-app notifications, sends FCM push notifications, and removes expired tokens.
export const processDailyBirthdayNotifications = onSchedule(
  {
    schedule: '0 7 * * *',
    timeZone: 'Africa/Accra',
  },
  async () => {
    const settingsSnap = await db.collection('birthdaySettings').doc(CHURCH_ID).get();
    const settings = settingsSnap.exists
      ? settingsSnap.data() || {}
      : { enabled: true, reminderDaysBefore: [7, 3, 0], includeAge: false };
    if (settings.enabled === false) return;

    const reminderDays: number[] = Array.isArray(settings.reminderDaysBefore)
      ? settings.reminderDaysBefore.map((n: unknown) => Math.floor(Number(n)))
      : [7, 3, 0];
    const reminderSet = new Set(reminderDays);
    const includeAge = Boolean(settings.includeAge);

    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Accra',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(new Date());
    const todayY = Number(parts.find((p) => p.type === 'year')?.value);
    const todayM = Number(parts.find((p) => p.type === 'month')?.value);
    const todayD = Number(parts.find((p) => p.type === 'day')?.value);
    const todayIso = `${todayY}-${String(todayM).padStart(2, '0')}-${String(todayD).padStart(2, '0')}`;
    const todayIdx = Math.floor(Date.UTC(todayY, todayM - 1, todayD) / 86_400_000);
    const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

    const [membersSnap, branchesSnap, deptsSnap, deptMemSnap, usersSnap] = await Promise.all([
      db.collection('members').where('churchId', '==', CHURCH_ID).where('status', '==', 'active').get(),
      db.collection('branches').where('churchId', '==', CHURCH_ID).get(),
      db.collection('departments').where('churchId', '==', CHURCH_ID).get(),
      db.collection('departmentMemberships').where('churchId', '==', CHURCH_ID).get(),
      db.collection('users').where('churchId', '==', CHURCH_ID).get(),
    ]);

    const branchNameById = new Map<string, string>();
    for (const d of branchesSnap.docs) branchNameById.set(d.id, String(d.data().name || d.id));
    const deptNameById = new Map<string, string>();
    for (const d of deptsSnap.docs) deptNameById.set(d.id, String(d.data().name || d.id));

    const approvedUsers = usersSnap.docs
      .map((d) => d.data())
      .filter((u) => u.accountStatus === 'active' || u.accountStatus === 'approved');

    for (const mDoc of membersSnap.docs) {
      const m = mDoc.data();
      const dobRaw = String(m.dateOfBirth || '').trim().slice(0, 10);
      const match = dobRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) continue;
      const dobY = Number(match[1]);
      const dobM = Number(match[2]);
      const dobD = Number(match[3]);

      const projDate = (y: number) =>
        dobM === 2 && dobD === 29 && !isLeap(y)
          ? Date.UTC(y, 1, 28)
          : Date.UTC(y, dobM - 1, dobD);
      let nextYear = todayY;
      let nextIdx = Math.floor(projDate(todayY) / 86_400_000);
      if (nextIdx < todayIdx) {
        nextYear = todayY + 1;
        nextIdx = Math.floor(projDate(nextYear) / 86_400_000);
      }
      const daysUntil = nextIdx - todayIdx;
      if (!reminderSet.has(daysUntil)) continue;

      const notificationType = daysUntil === 0 ? 'birthday_today' : `upcoming_${daysUntil}d`;
      const memberDeptIds = new Set(
        deptMemSnap.docs
          .filter((d) => d.data().memberId === m.id && d.data().branchId === m.branchId)
          .map((d) => String(d.data().departmentId))
      );

      // Dynamically resolve General Secretary + relevant Department Heads (deduplicated)
      const recipients = new Map<string, { uid: string; role: string; displayName: string; depts: string[] }>();
      for (const u of approvedUsers) {
        if (u.notificationPreferences?.birthdayRemindersEnabled === false) continue;
        if (u.role === 'general_secretary') {
          const allB = !Array.isArray(u.branchIds) || u.branchIds.length === 0;
          if (allB || u.branchIds.includes(m.branchId)) {
            recipients.set(u.uid, {
              uid: u.uid,
              role: 'general_secretary',
              displayName: String(u.displayName || u.email),
              depts: [...memberDeptIds].map((id) => deptNameById.get(id) || id),
            });
          }
        } else if (u.role === 'department_head' && memberDeptIds.size > 0) {
          if (!Array.isArray(u.branchIds) || !u.branchIds.includes(m.branchId)) continue;
          const headDepts = new Set(Array.isArray(u.departmentIds) ? u.departmentIds : []);
          const matched = [...memberDeptIds].filter((id) => headDepts.has(id));
          if (matched.length === 0) continue;
          recipients.set(u.uid, {
            uid: u.uid,
            role: 'department_head',
            displayName: String(u.displayName || u.email),
            depts: matched.map((id) => deptNameById.get(id) || id),
          });
        }
      }

      const fullName = `${m.firstName || ''} ${m.lastName || ''}`.trim();
      const branchName = branchNameById.get(m.branchId) || m.branchId;
      const dateLabel = `${dobD} ${months[dobM - 1] || ''}`;

      for (const recipient of recipients.values()) {
        const idempotencyKey = `bday:${m.id}:${nextYear}:${notificationType}:${recipient.uid}`
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .slice(0, 120);
        const logRef = db.collection('birthdayNotifications').doc(idempotencyKey);
        const existing = await logRef.get();
        if (existing.exists && ['in_app_only', 'submitted', 'accepted'].includes(existing.data()?.deliveryStatus)) {
          continue;
        }

        const deptLabel = recipient.depts.length > 0 ? recipient.depts.join(', ') : 'General Congregation';
        const ageLine = includeAge ? ` Turning ${nextYear - dobY}.` : '';
        const title =
          daysUntil === 0
            ? `Happy Birthday Reminder! ${fullName}`.slice(0, 120)
            : `Upcoming Birthday (${dateLabel}): ${fullName}`.slice(0, 120);
        const body =
          daysUntil === 0
            ? `Today is the birthday of ${fullName}, a member of ${deptLabel} at ${branchName}.${ageLine} Please remember to celebrate and acknowledge them.`.slice(0, 240)
            : `${fullName} (${deptLabel}, ${branchName}) celebrates a birthday in ${daysUntil} day(s) on ${dateLabel}.${ageLine} Remember to acknowledge this member.`.slice(0, 240);

        await db.collection('notifications').doc(idempotencyKey).set({
          id: idempotencyKey,
          churchId: CHURCH_ID,
          branchId: m.branchId,
          title,
          message: body,
          category: 'birthday',
          targetModule: 'members',
          targetId: m.id,
          memberId: m.id,
          recipientUid: recipient.uid,
          ...(m.photoURL ? { imageUrl: String(m.photoURL).slice(0, 1000) } : {}),
          createdBy: 'cloud-function-birthdays',
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        let deliveryStatus: 'in_app_only' | 'submitted' | 'failed' = 'in_app_only';
        let channel: 'in_app' | 'in_app+fcm' = 'in_app';
        let errorDetails = '';

        const tokenSnap = await db
          .collection('userDeviceTokens')
          .where('uid', '==', recipient.uid)
          .where('active', '==', true)
          .get();

        if (!tokenSnap.empty) {
          const tokens = tokenSnap.docs.map((d) => String(d.data().token));
          try {
            const resp = await admin.messaging().sendEachForMulticast({
              tokens,
              notification: {
                title,
                body,
                ...(m.photoURL ? { imageUrl: String(m.photoURL) } : {}),
              },
              data: {
                memberId: String(m.id),
                targetModule: 'members',
                url: `/?module=members&memberId=${encodeURIComponent(String(m.id))}`,
              },
            });
            channel = 'in_app+fcm';
            deliveryStatus = resp.successCount > 0 ? 'submitted' : 'failed';
            // Remove invalid/expired device tokens automatically
            const cleanupPromises: Promise<unknown>[] = [];
            resp.responses.forEach((r, idx) => {
              const code = r.error?.code || '';
              if (
                !r.success &&
                (code === 'messaging/registration-token-not-registered' ||
                  code === 'messaging/invalid-registration-token')
              ) {
                cleanupPromises.push(tokenSnap.docs[idx].ref.delete());
              }
            });
            if (cleanupPromises.length > 0) await Promise.all(cleanupPromises);
            if (resp.failureCount > 0 && resp.successCount === 0) {
              errorDetails = resp.responses[0]?.error?.message || 'FCM send failed';
            }
          } catch (err) {
            deliveryStatus = 'failed';
            errorDetails = err instanceof Error ? err.message : 'FCM multicast failed';
          }
        }

        await logRef.set({
          idempotencyKey,
          memberId: m.id,
          memberName: fullName,
          memberPhotoUrl: m.photoURL || '',
          branchId: m.branchId,
          branchName,
          departmentNames: recipient.depts,
          birthdayDate: dobRaw,
          birthdayYear: nextYear,
          notificationType,
          recipientUid: recipient.uid,
          recipientName: recipient.displayName,
          recipientRole: recipient.role,
          scheduledDate: todayIso,
          sentAt: new Date().toISOString(),
          deliveryStatus,
          channel,
          errorDetails: errorDetails.slice(0, 300),
          attemptCount: 1,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }
  }
);

