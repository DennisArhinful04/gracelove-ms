import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CHURCH_ID } from '../lib/constants';
import {
  BREVO_FREE_DAILY_LIMIT,
  compareQueueItems,
  getNextQuotaResetIso,
  getPriorityForCampaignType,
  getUtcDateKey,
} from '../lib/emailQuotaQueue';
import {
  buildCampaignIdempotencyKey,
  hasDuplicateCampaign,
} from '../lib/eventAutomationUtils';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isActiveAccount, isHQViewer } from '../lib/rbac';
import type {
  CampaignType,
  Church,
  ChurchEvent,
  EmailProviderStatus,
  EmailQueueItem,
  EmailUsageDaily,
  EventInvitation,
  EventNotificationCampaign,
  EventRSVP,
  Member,
  MemberNotificationPreferences,
  RSVPResponse,
  UserProfile,
} from '../types/chms';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function getBearerHeader(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('You must be signed in to perform this action.');
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

// ------------------------------------------------------------------
// Brevo Server Status, Connection Test & Test Email Send
// ------------------------------------------------------------------

export async function fetchEmailProviderStatus(): Promise<EmailProviderStatus> {
  try {
    const resp = await fetch('/api/email/status');
    if (!resp.ok) throw new Error('Status endpoint unavailable');
    return (await resp.json()) as EmailProviderStatus;
  } catch {
    return {
      configured: false,
      provider: null,
      planLabel: 'Brevo Free Plan (300/day)',
      freePlanOnly: true,
      senderEmail: null,
      senderName: 'GraceLove Chapel',
      senderVerified: null,
      webhookConfigured: false,
      remindersConfigured: false,
      dailyLimit: BREVO_FREE_DAILY_LIMIT,
      sentToday: 0,
      remainingToday: BREVO_FREE_DAILY_LIMIT,
      dateKey: getUtcDateKey(),
      nextResetAt: getNextQuotaResetIso(),
      lastTestSentAt: null,
      message: 'Unable to reach email service status endpoint. Confirm the backend server is running.',
    };
  }
}

export interface BrevoConnectionCheckResult {
  connected: boolean;
  provider?: string;
  accountEmail?: string | null;
  planType?: string;
  brevoReportedCredits?: number | null;
  senderEmail?: string;
  senderFound?: boolean;
  senderActive?: boolean;
  isConsumerFreemailSender?: boolean;
  webhookSecretConfigured?: boolean;
  webhookRegisteredOnBrevo?: boolean;
  registeredWebhooksCount?: number;
  webhookMatchingUrl?: string | null;
  expectedWebhookUrl?: string;
  dailyLimit?: number;
  message?: string;
  error?: string;
  code?: string;
}

export interface ServerDeliveryRecord {
  id: number;
  idempotencyKey: string;
  providerMessageId: string;
  campaignId: string;
  eventId: string;
  branchId: string;
  memberId: string;
  memberName: string;
  recipientEmail: string;
  notificationType: string;
  provider: string;
  status: EventInvitation['deliveryStatus'];
  submissionOutcome: string;
  failureReason: string;
  attemptCount: number;
  lastWebhookEvent: string;
  sentAt: string;
  deliveredAt: string;
  bouncedAt: string;
  openedAt: string;
  clickedAt: string;
  updatedAt?: string;
}

export interface ServerWebhookEvent {
  id: number;
  provider: string;
  eventName: string;
  providerMessageId: string;
  recipientEmail: string;
  reason: string;
  eventTimestamp: string;
  matchedRecordId: string;
  createdAt?: string;
}

export async function fetchServerEmailDeliveryRecords(filters?: {
  eventId?: string;
  campaignId?: string;
}): Promise<{ records: ServerDeliveryRecord[]; webhookEvents: ServerWebhookEvent[] }> {
  try {
    const headers = await getBearerHeader();
    const params = new URLSearchParams();
    if (filters?.eventId) params.set('eventId', filters.eventId);
    if (filters?.campaignId) params.set('campaignId', filters.campaignId);
    const resp = await fetch(`/api/email/delivery-records?${params.toString()}`, { headers });
    if (!resp.ok) return { records: [], webhookEvents: [] };
    const data = (await resp.json()) as {
      records?: ServerDeliveryRecord[];
      webhookEvents?: ServerWebhookEvent[];
    };
    return {
      records: Array.isArray(data.records) ? data.records : [],
      webhookEvents: Array.isArray(data.webhookEvents) ? data.webhookEvents : [],
    };
  } catch {
    return { records: [], webhookEvents: [] };
  }
}

export async function retryFailedEmailRecord(args: {
  recordId: number;
  event: ChurchEvent;
  church: Church | null;
  branchName: string;
  sentTodayBaseline?: number;
}): Promise<{ ok: boolean; error?: string | null }> {
  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/retry-failed', {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
  const data = (await resp.json()) as { ok?: boolean; error?: string | null };
  if (!resp.ok) {
    return { ok: false, error: data.error || 'Safe retry rejected by server.' };
  }
  return { ok: Boolean(data.ok), error: data.error || null };
}

export async function sendAccountStatusNotificationEmail(args: {
  toEmail: string;
  displayName: string;
  status: string;
  roleLabel: string;
  branchNames: string[];
  reason?: string;
}): Promise<{ sent: boolean; reason?: string | null }> {
  try {
    const headers = await getBearerHeader();
    const resp = await fetch('/api/email/notify-account-status', {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    });
    if (!resp.ok) return { sent: false, reason: 'Notification endpoint unavailable' };
    const data = (await resp.json()) as { sent?: boolean; reason?: string | null };
    return { sent: Boolean(data.sent), reason: data.reason || null };
  } catch {
    return { sent: false, reason: 'Network error sending notification email' };
  }
}

export async function verifyBrevoConnection(): Promise<BrevoConnectionCheckResult> {
  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/verify-connection', {
    method: 'POST',
    headers,
  });
  return (await resp.json()) as BrevoConnectionCheckResult;
}

export async function registerBrevoWebhook(): Promise<{
  ok: boolean;
  updated?: boolean;
  webhookId?: number | null;
  url?: string;
  error?: string;
}> {
  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/register-brevo-webhook', {
    method: 'POST',
    headers,
  });
  return (await resp.json()) as {
    ok: boolean;
    updated?: boolean;
    webhookId?: number | null;
    url?: string;
    error?: string;
  };
}

export async function sendTestEventEmail(args: {
  toEmail: string;
  event: ChurchEvent;
  church: Church | null;
  branchName: string;
  sentTodayBaseline?: number;
}): Promise<{
  accepted: boolean;
  provider?: string;
  sentToday?: number;
  remainingToday?: number;
  error?: string;
  code?: string;
}> {
  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/send-test', {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
  const data = (await resp.json()) as {
    accepted?: boolean;
    provider?: string;
    sentToday?: number;
    remainingToday?: number;
    error?: string;
    code?: string;
  };
  if (!resp.ok) {
    return {
      accepted: false,
      code: data.code,
      error: data.error || 'Could not send test email via Brevo.',
    };
  }
  return {
    accepted: Boolean(data.accepted),
    provider: data.provider || 'brevo',
    sentToday: data.sentToday,
    remainingToday: data.remainingToday,
  };
}

export async function verifyEventLinkToken(token: string): Promise<{
  valid: boolean;
  payload?: {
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
  };
  error?: string;
}> {
  try {
    const resp = await fetch('/api/tokens/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    return (await resp.json()) as {
      valid: boolean;
      payload?: {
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
      };
      error?: string;
    };
  } catch {
    return { valid: false, error: 'Unable to verify invitation link right now.' };
  }
}

// ------------------------------------------------------------------
// Firestore Queries
// ------------------------------------------------------------------

function buildScopedCollectionQuery(colName: string, user: UserProfile, max = 250) {
  if (isHQViewer(user)) {
    return query(collection(db, colName), where('churchId', '==', CHURCH_ID), limit(max));
  }
  if (!isActiveAccount(user) || user.branchIds.length === 0) return null;
  const branches =
    colName === 'eventNotificationCampaigns'
      ? Array.from(new Set(['all', ...user.branchIds.slice(0, 29)]))
      : user.branchIds.slice(0, 30);
  return query(collection(db, colName), where('branchId', 'in', branches), limit(max));
}

export async function fetchEventCampaigns(
  user: UserProfile
): Promise<EventNotificationCampaign[]> {
  const q = buildScopedCollectionQuery('eventNotificationCampaigns', user, 150);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EventNotificationCampaign)
      .sort((a, b) => (b.startedAt || b.scheduledAt || '').localeCompare(a.startedAt || a.scheduledAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'eventNotificationCampaigns');
  }
}

export async function fetchEventInvitations(user: UserProfile): Promise<EventInvitation[]> {
  const q = buildScopedCollectionQuery('eventInvitations', user, 400);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EventInvitation)
      .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'eventInvitations');
  }
}

export async function fetchEventRSVPs(user: UserProfile): Promise<EventRSVP[]> {
  const q = buildScopedCollectionQuery('eventRSVPs', user, 400);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EventRSVP)
      .sort((a, b) => b.responseTimestamp.localeCompare(a.responseTimestamp));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'eventRSVPs');
  }
}

export async function fetchMemberNotificationPreferences(
  user: UserProfile
): Promise<MemberNotificationPreferences[]> {
  const q = buildScopedCollectionQuery('memberNotificationPreferences', user, 400);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MemberNotificationPreferences);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'memberNotificationPreferences');
  }
}

export async function fetchEmailQueue(user: UserProfile): Promise<EmailQueueItem[]> {
  const q = buildScopedCollectionQuery('emailQueue', user, 300);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as EmailQueueItem)
      .sort(compareQueueItems);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'emailQueue');
  }
}

export async function fetchEmailUsageDaily(
  dateKey: string = getUtcDateKey()
): Promise<EmailUsageDaily | null> {
  try {
    const snap = await getDoc(doc(db, 'emailUsageDaily', dateKey));
    if (!snap.exists()) return null;
    return snap.data() as EmailUsageDaily;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// RSVP & Notification Preferences Persistence
// ------------------------------------------------------------------

export async function upsertEventRSVP(
  actor: UserProfile | null,
  args: {
    eventId: string;
    branchId: string;
    memberId: string;
    memberName: string;
    response: RSVPResponse;
    guestCount?: number;
    note?: string;
    source: EventRSVP['source'];
  }
): Promise<void> {
  const id = `${args.eventId}_${args.memberId}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    eventId: args.eventId,
    churchId: CHURCH_ID,
    branchId: args.branchId,
    memberId: args.memberId,
    memberName: args.memberName.slice(0, 120),
    response: args.response,
    guestCount: Math.max(0, Math.min(20, Math.floor(args.guestCount || 0))),
    note: (args.note || '').trim().slice(0, 240),
    responseTimestamp: nowIso,
    source: args.source,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'eventRSVPs', id), payload);
    if (actor) {
      await setDoc(doc(db, 'auditLogs', makeId('log')), {
        churchId: CHURCH_ID,
        branchId: args.branchId === 'all' ? 'headquarters' : args.branchId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorName: actor.displayName.slice(0, 120),
        action: 'event_rsvp_recorded',
        targetType: 'event_rsvp',
        targetId: id,
        summary: `Recorded RSVP (${args.response}) for ${args.memberName}.`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `eventRSVPs/${id}`);
  }
}

export async function upsertMemberNotificationPreference(
  actor: UserProfile | null,
  pref: Omit<MemberNotificationPreferences, 'churchId' | 'updatedAt'>
): Promise<void> {
  const safeId = pref.memberId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  try {
    await setDoc(doc(db, 'memberNotificationPreferences', safeId), {
      memberId: safeId,
      churchId: CHURCH_ID,
      branchId: pref.branchId,
      email: pref.email.trim().toLowerCase(),
      eventNotifications: Boolean(pref.eventNotifications),
      branchNotifications: Boolean(pref.branchNotifications),
      departmentNotifications: Boolean(pref.departmentNotifications),
      reminderPreferences: Boolean(pref.reminderPreferences),
      unsubscribed: Boolean(pref.unsubscribed),
      updatedAt: serverTimestamp(),
    });
    if (actor) {
      await setDoc(doc(db, 'auditLogs', makeId('log')), {
        churchId: CHURCH_ID,
        branchId: pref.branchId === 'all' ? 'headquarters' : pref.branchId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorName: actor.displayName.slice(0, 120),
        action: 'event_preferences_updated',
        targetType: 'event_preferences',
        targetId: safeId,
        summary: `Updated email preferences for ${pref.email}.`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `memberNotificationPreferences/${safeId}`);
  }
}

async function syncDailyUsageDoc(
  deltaSent: number,
  deltaFailed: number,
  deltaQueued: number
): Promise<void> {
  const dateKey = getUtcDateKey();
  const ref = doc(db, 'emailUsageDaily', dateKey);
  try {
    const existing = await getDoc(ref);
    const prevSent = existing.exists() ? Number(existing.data().sentCount || 0) : 0;
    const prevFailed = existing.exists() ? Number(existing.data().failedCount || 0) : 0;
    const prevQueued = existing.exists() ? Number(existing.data().queuedCount || 0) : 0;
    await setDoc(
      ref,
      {
        dateKey,
        churchId: CHURCH_ID,
        provider: 'brevo',
        dailyLimit: BREVO_FREE_DAILY_LIMIT,
        sentCount: Math.max(0, prevSent + deltaSent),
        failedCount: Math.max(0, prevFailed + deltaFailed),
        queuedCount: Math.max(0, prevQueued + deltaQueued),
        lastSentAt: deltaSent > 0 ? new Date().toISOString() : existing.data()?.lastSentAt || '',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    // Do not mask primary campaign result if usage counter update is blocked
    console.warn('Could not update emailUsageDaily:', err);
  }
}

// ------------------------------------------------------------------
// Execute Campaign via Brevo Free Plan (Quota Guard + Priority Queue)
// ------------------------------------------------------------------

export async function executeEventCampaign(args: {
  actor: UserProfile;
  event: ChurchEvent;
  church: Church | null;
  branchName: string;
  campaignType: CampaignType;
  audienceLabel: string;
  recipients: Member[];
  existingCampaigns: EventNotificationCampaign[];
  sentTodayBaseline?: number;
  changeSummary?: string[];
  skippedCount?: number;
  versionTag?: string | number;
}): Promise<{
  status: 'accepted' | 'partial_queued' | 'partial_failure' | 'awaiting_provider' | 'duplicate' | 'failed';
  acceptedCount: number;
  queuedCount: number;
  failedCount: number;
  message: string;
}> {
  const version = args.versionTag ?? (args.event.calendarSequence || 0);
  if (
    hasDuplicateCampaign(
      args.existingCampaigns,
      args.event.id,
      args.campaignType,
      args.campaignType === 'update' || args.campaignType === 'cancellation' ? version : undefined
    )
  ) {
    return {
      status: 'duplicate',
      acceptedCount: 0,
      queuedCount: 0,
      failedCount: 0,
      message: 'A campaign of this type has already been created for this event version.',
    };
  }

  const idempotencyKey = buildCampaignIdempotencyKey(args.event.id, args.campaignType, version);
  const campaignId = makeId('cmp');
  const nowIso = new Date().toISOString();
  const nextResetAt = getNextQuotaResetIso();
  const { priority, priorityRank } = getPriorityForCampaignType(args.campaignType);

  // Record campaign first as queued (prevents duplicate UI clicks)
  await setDoc(doc(db, 'eventNotificationCampaigns', campaignId), {
    campaignId,
    eventId: args.event.id,
    eventTitle: args.event.title,
    churchId: CHURCH_ID,
    branchId: args.event.branchId,
    campaignType: args.campaignType,
    audienceType: args.event.audienceType || (args.event.branchId === 'all' ? 'all_church' : 'branch'),
    audienceLabel: args.audienceLabel,
    idempotencyKey,
    status: 'queued',
    provider: 'none',
    startedAt: nowIso,
    recipientCount: args.recipients.length,
    successCount: 0,
    failureCount: 0,
    queuedCount: 0,
    skippedCount: args.skippedCount || 0,
    createdBy: args.actor.uid,
    createdAt: serverTimestamp(),
  });

  // Dispatch via secure Brevo backend (never exposes API keys to frontend, never fakes delivery)
  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/send-campaign', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      campaignId,
      campaignType: args.campaignType,
      event: args.event,
      church: args.church,
      branchName: args.branchName,
      changeSummary: args.changeSummary,
      sentTodayBaseline: args.sentTodayBaseline || 0,
      recipients: args.recipients.map((m) => ({
        memberId: m.id,
        firstName: m.firstName,
        memberName: `${m.firstName} ${m.lastName}`.trim(),
        email: m.email || '',
        branchId: m.branchId,
      })),
    }),
  });

  const data = (await resp.json()) as {
    code?: string;
    error?: string;
    provider?: 'brevo';
    acceptedCount?: number;
    queuedCount?: number;
    failedCount?: number;
    remainingToday?: number;
    nextResetAt?: string;
    results?: Array<{
      memberId: string;
      status: 'accepted' | 'failed' | 'deferred_quota' | 'skipped';
      providerMessageId?: string;
      error?: string;
    }>;
  };

  const batch = writeBatch(db);

  if (resp.status === 503 && data.code === 'PROVIDER_NOT_CONFIGURED') {
    batch.update(doc(db, 'eventNotificationCampaigns', campaignId), {
      status: 'awaiting_provider',
      provider: 'none',
      queuedCount: args.recipients.length,
      notes: 'Brevo is not configured yet (BREVO_API_KEY and EMAIL_FROM_ADDRESS missing). All recipients preserved in queue.',
      completedAt: new Date().toISOString(),
    });
    for (const m of args.recipients) {
      const invId = `${campaignId}_${m.id}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
      batch.set(doc(db, 'eventInvitations', invId), {
        invitationId: invId,
        eventId: args.event.id,
        campaignId,
        churchId: CHURCH_ID,
        memberId: m.id,
        memberName: `${m.firstName} ${m.lastName}`.trim(),
        recipientEmail: (m.email || '').trim().toLowerCase(),
        branchId: m.branchId,
        deliveryStatus: 'awaiting_provider',
        errorMessage: 'Brevo email delivery not yet configured on server',
        createdBy: args.actor.uid,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'emailQueue', invId), {
        id: invId,
        churchId: CHURCH_ID,
        branchId: m.branchId,
        campaignId,
        eventId: args.event.id,
        eventTitle: args.event.title,
        campaignType: args.campaignType,
        memberId: m.id,
        firstName: m.firstName,
        memberName: `${m.firstName} ${m.lastName}`.trim(),
        recipientEmail: (m.email || '').trim().toLowerCase(),
        priority,
        priorityRank,
        status: 'awaiting_provider',
        attempts: 0,
        lastError: 'Awaiting BREVO_API_KEY and EMAIL_FROM_ADDRESS',
        changeSummary: args.changeSummary || [],
        scheduledAfter: nowIso,
        queuedAt: nowIso,
        createdBy: args.actor.uid,
        createdAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'auditLogs', makeId('log')), {
      churchId: CHURCH_ID,
      branchId: args.event.branchId === 'all' ? 'headquarters' : args.event.branchId,
      actorUid: args.actor.uid,
      actorEmail: args.actor.email,
      actorName: args.actor.displayName.slice(0, 120),
      action: 'event_invitation_campaign_created',
      targetType: 'event_campaign',
      targetId: campaignId,
      summary: `Saved ${args.campaignType} queue for ${args.event.title} (${args.recipients.length} recipient(s) awaiting Brevo setup).`.slice(0, 300),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    await syncDailyUsageDoc(0, 0, args.recipients.length);
    return {
      status: 'awaiting_provider',
      acceptedCount: 0,
      queuedCount: args.recipients.length,
      failedCount: 0,
      message:
        'Event saved and all recipients queued safely as awaiting Brevo configuration. No emails were sent yet.',
    };
  }

  if (!resp.ok) {
    batch.update(doc(db, 'eventNotificationCampaigns', campaignId), {
      status: 'failed',
      failureCount: args.recipients.length,
      notes: (data.error || 'Brevo server dispatch error').slice(0, 300),
      completedAt: new Date().toISOString(),
    });
    await batch.commit();
    await syncDailyUsageDoc(0, args.recipients.length, 0);
    return {
      status: 'failed',
      acceptedCount: 0,
      queuedCount: 0,
      failedCount: args.recipients.length,
      message: data.error || 'Failed to dispatch Brevo invitation campaign.',
    };
  }

  const acceptedCount = data.acceptedCount || 0;
  const queuedCount = data.queuedCount || 0;
  const failedCount = data.failedCount || 0;
  const resultsById = new Map((data.results || []).map((r) => [r.memberId, r]));

  const finalStatus =
    queuedCount > 0 && acceptedCount > 0
      ? 'partial_queued'
      : queuedCount > 0
      ? 'partial_queued'
      : failedCount > 0 && acceptedCount > 0
      ? 'partial_failure'
      : failedCount > 0
      ? 'failed'
      : 'accepted';

  batch.update(doc(db, 'eventNotificationCampaigns', campaignId), {
    status: finalStatus,
    provider: 'brevo',
    successCount: acceptedCount,
    failureCount: failedCount,
    queuedCount,
    notes:
      queuedCount > 0
        ? `Brevo 300/day free quota reached. ${queuedCount} recipient(s) preserved in priority queue for ${data.nextResetAt || nextResetAt}.`
        : '',
    completedAt: new Date().toISOString(),
  });

  for (const m of args.recipients) {
    const r = resultsById.get(m.id);
    const invId = `${campaignId}_${m.id}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
    const invStatus =
      r?.status === 'accepted'
        ? 'accepted'
        : r?.status === 'deferred_quota'
        ? 'queued'
        : r?.status === 'skipped'
        ? 'skipped'
        : 'failed';

    batch.set(doc(db, 'eventInvitations', invId), {
      invitationId: invId,
      eventId: args.event.id,
      campaignId,
      churchId: CHURCH_ID,
      memberId: m.id,
      memberName: `${m.firstName} ${m.lastName}`.trim(),
      recipientEmail: (m.email || '').trim().toLowerCase(),
      branchId: m.branchId,
      deliveryStatus: invStatus,
      providerMessageId: r?.providerMessageId || '',
      errorMessage: r?.error || '',
      sentAt: r?.status === 'accepted' ? new Date().toISOString() : '',
      createdBy: args.actor.uid,
      createdAt: serverTimestamp(),
    });

    if (r?.status === 'deferred_quota') {
      batch.set(doc(db, 'emailQueue', invId), {
        id: invId,
        churchId: CHURCH_ID,
        branchId: m.branchId,
        campaignId,
        eventId: args.event.id,
        eventTitle: args.event.title,
        campaignType: args.campaignType,
        memberId: m.id,
        firstName: m.firstName,
        memberName: `${m.firstName} ${m.lastName}`.trim(),
        recipientEmail: (m.email || '').trim().toLowerCase(),
        priority,
        priorityRank,
        status: 'deferred_quota',
        attempts: 0,
        lastError: r.error || `Deferred until ${data.nextResetAt || nextResetAt}`,
        changeSummary: args.changeSummary || [],
        scheduledAfter: data.nextResetAt || nextResetAt,
        queuedAt: nowIso,
        createdBy: args.actor.uid,
        createdAt: serverTimestamp(),
      });
    }
  }

  batch.set(doc(db, 'auditLogs', makeId('log')), {
    churchId: CHURCH_ID,
    branchId: args.event.branchId === 'all' ? 'headquarters' : args.event.branchId,
    actorUid: args.actor.uid,
    actorEmail: args.actor.email,
    actorName: args.actor.displayName.slice(0, 120),
    action: args.campaignType.startsWith('reminder')
      ? 'event_reminder_sent'
      : 'event_invitation_campaign_created',
    targetType: 'event_campaign',
    targetId: campaignId,
    summary: `Brevo ${args.campaignType} for ${args.event.title}: ${acceptedCount} accepted, ${queuedCount} queued (free quota), ${failedCount} failed.`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  await syncDailyUsageDoc(acceptedCount, failedCount, queuedCount);

  return {
    status: finalStatus,
    acceptedCount,
    queuedCount,
    failedCount,
    message:
      queuedCount > 0
        ? `Brevo accepted ${acceptedCount} email(s). ${queuedCount} remaining email(s) were safely queued because the 300/day free allowance was reached.`
        : failedCount === 0
        ? `${acceptedCount} message(s) accepted by Brevo. Delivery confirmation updates automatically via webhook.`
        : `${acceptedCount} accepted by Brevo, ${failedCount} failed. Check the delivery log for details.`,
  };
}

// ------------------------------------------------------------------
// Resume Queued Messages When Free Daily Allowance Is Available
// ------------------------------------------------------------------

export async function processDeferredEmailQueue(args: {
  queueItems: EmailQueueItem[];
  events: ChurchEvent[];
  church: Church | null;
  branchNameResolver: (branchId: string) => string;
  sentTodayBaseline?: number;
}): Promise<{
  acceptedCount: number;
  failedCount: number;
  remainingQueuedCount: number;
  message: string;
}> {
  const pending = args.queueItems.filter(
    (q) => q.status === 'queued' || q.status === 'deferred_quota' || q.status === 'awaiting_provider'
  );
  if (pending.length === 0) {
    return {
      acceptedCount: 0,
      failedCount: 0,
      remainingQueuedCount: 0,
      message: 'No queued emails waiting to be sent.',
    };
  }

  const eventsById = new Map(args.events.map((e) => [e.id, e]));
  const payloadItems = pending
    .map((q) => {
      const ev = eventsById.get(q.eventId);
      if (!ev) return null;
      return {
        id: q.id,
        campaignId: q.campaignId,
        campaignType: q.campaignType,
        event: ev,
        church: args.church,
        branchName: args.branchNameResolver(ev.branchId),
        memberId: q.memberId,
        firstName: q.firstName,
        memberName: q.memberName,
        recipientEmail: q.recipientEmail,
        branchId: q.branchId,
        priorityRank: q.priorityRank,
        queuedAt: q.queuedAt,
        changeSummary: q.changeSummary,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const headers = await getBearerHeader();
  const resp = await fetch('/api/email/process-queue', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sentTodayBaseline: args.sentTodayBaseline || 0,
      items: payloadItems,
    }),
  });

  const data = (await resp.json()) as {
    acceptedCount?: number;
    failedCount?: number;
    remainingQueuedCount?: number;
    error?: string;
    results?: Array<{
      id: string;
      status: 'sent' | 'failed' | 'deferred_quota';
      providerMessageId?: string;
      error?: string;
    }>;
  };

  if (!resp.ok) {
    return {
      acceptedCount: 0,
      failedCount: 0,
      remainingQueuedCount: pending.length,
      message: data.error || 'Could not process queued emails.',
    };
  }

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  for (const r of data.results || []) {
    if (r.status === 'sent') {
      batch.update(doc(db, 'emailQueue', r.id), {
        status: 'sent',
        providerMessageId: r.providerMessageId || '',
        processedAt: nowIso,
        lastError: '',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'eventInvitations', r.id), {
        deliveryStatus: 'accepted',
        providerMessageId: r.providerMessageId || '',
        sentAt: nowIso,
        errorMessage: '',
        updatedAt: serverTimestamp(),
      });
    } else if (r.status === 'failed') {
      batch.update(doc(db, 'emailQueue', r.id), {
        status: 'failed',
        lastError: r.error || 'Brevo rejected message',
        processedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'eventInvitations', r.id), {
        deliveryStatus: 'failed',
        errorMessage: r.error || 'Brevo rejected message',
        updatedAt: serverTimestamp(),
      });
    } else if (r.status === 'deferred_quota') {
      batch.update(doc(db, 'emailQueue', r.id), {
        status: 'deferred_quota',
        lastError: r.error || 'Still waiting for daily quota reset',
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();

  const acceptedCount = data.acceptedCount || 0;
  const failedCount = data.failedCount || 0;
  const remainingQueuedCount = data.remainingQueuedCount || 0;

  await syncDailyUsageDoc(acceptedCount, failedCount, -acceptedCount);

  return {
    acceptedCount,
    failedCount,
    remainingQueuedCount,
    message:
      remainingQueuedCount > 0
        ? `Sent ${acceptedCount} queued email(s). ${remainingQueuedCount} remain safely queued for the next daily quota reset.`
        : `Sent ${acceptedCount} queued email(s) via Brevo (${failedCount} failed).`,
  };
}
