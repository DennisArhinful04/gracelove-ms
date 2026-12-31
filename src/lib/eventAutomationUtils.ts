import type {
  Branch,
  ChurchEvent,
  DepartmentMembership,
  EventAudienceType,
  EventFormValues,
  EventInvitation,
  EventNotificationCampaign,
  EventNotificationSettings,
  EventPublicationStatus,
  EventRSVP,
  Member,
  MemberNotificationPreferences,
} from '../types/chms';
import { EMAIL_PATTERN } from './validation';

export const DEFAULT_NOTIFICATION_SETTINGS: EventNotificationSettings = {
  sendOnPublish: true,
  send48hReminder: true,
  send24hReminder: true,
  notifyOnUpdate: true,
  rsvpRequired: false,
  rsvpDeadline: '',
  replyToEmail: '',
};

export const PUBLICATION_STATUS_LABELS: Record<EventPublicationStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

export const AUDIENCE_TYPE_LABELS: Record<EventAudienceType, string> = {
  all_church: 'Entire GraceLove Chapel',
  branch: 'Single Branch',
  selected_branches: 'Selected Branches',
  department: 'Specific Department',
  selected_members: 'Selected Members',
};

export function resolveEffectivePublicationStatus(event: ChurchEvent): EventPublicationStatus {
  if (event.publicationStatus) return event.publicationStatus;
  if (event.status === 'cancelled') return 'cancelled';
  if (event.status === 'completed') return 'completed';
  return 'published';
}

export function resolveEffectiveAudienceType(event: ChurchEvent): EventAudienceType {
  if (event.audienceType) return event.audienceType;
  return event.branchId === 'all' ? 'all_church' : 'branch';
}

export function isValidRecipientEmail(email?: string | null): boolean {
  if (!email) return false;
  return EMAIL_PATTERN.test(email.trim());
}

export interface EligibleRecipientResult {
  eligible: Member[];
  skippedNoEmail: number;
  skippedInactive: number;
  skippedOptedOut: number;
  totalMatchedAudience: number;
}

export interface AudienceSelectionInput {
  audienceType: EventAudienceType;
  branchId: string;
  audienceBranchIds?: string[];
  audienceDepartmentIds?: string[];
  audienceMemberIds?: string[];
  isReminder?: boolean;
}

export function resolveEligibleRecipients(
  audience: AudienceSelectionInput,
  members: Member[],
  branches: Branch[],
  departmentMemberships: DepartmentMembership[],
  preferences: MemberNotificationPreferences[]
): EligibleRecipientResult {
  const activeBranchIds = new Set(
    branches.filter((b) => b.status === 'active').map((b) => b.branchId)
  );
  const selectedBranches = new Set(
    (audience.audienceBranchIds || []).filter((id) => Boolean(id) && id !== 'all')
  );
  if (audience.audienceType === 'branch' && audience.branchId && audience.branchId !== 'all') {
    selectedBranches.add(audience.branchId);
  }

  const selectedDepartments = new Set((audience.audienceDepartmentIds || []).filter(Boolean));
  const deptMemberIds = new Set<string>();
  if (audience.audienceType === 'department') {
    for (const dm of departmentMemberships) {
      if (selectedDepartments.has(dm.departmentId)) {
        deptMemberIds.add(dm.memberId);
      }
    }
  }

  const explicitMemberIds = new Set((audience.audienceMemberIds || []).filter(Boolean));

  const prefMap = new Map<string, MemberNotificationPreferences>();
  for (const p of preferences) {
    prefMap.set(p.memberId, p);
    if (p.email) prefMap.set(p.email.trim().toLowerCase(), p);
  }

  const eligible: Member[] = [];
  const seenEmails = new Set<string>();
  let skippedNoEmail = 0;
  let skippedInactive = 0;
  let skippedOptedOut = 0;
  let totalMatchedAudience = 0;

  for (const member of members) {
    // 1. Check audience membership strictly (never leak across branches)
    let matchesAudience = false;
    switch (audience.audienceType) {
      case 'all_church':
        matchesAudience = activeBranchIds.size === 0 || activeBranchIds.has(member.branchId);
        break;
      case 'branch':
        matchesAudience = member.branchId === audience.branchId;
        break;
      case 'selected_branches':
        matchesAudience = selectedBranches.has(member.branchId);
        break;
      case 'department':
        matchesAudience = deptMemberIds.has(member.id);
        break;
      case 'selected_members':
        matchesAudience = explicitMemberIds.has(member.id);
        break;
    }

    if (!matchesAudience) continue;
    totalMatchedAudience += 1;

    // 2. Active member check
    if (member.status !== 'active') {
      skippedInactive += 1;
      continue;
    }

    // 3. Valid email check
    const rawEmail = (member.email || '').trim().toLowerCase();
    if (!isValidRecipientEmail(rawEmail)) {
      skippedNoEmail += 1;
      continue;
    }

    // 4. Deduplicate email within campaign
    if (seenEmails.has(rawEmail)) continue;

    // 5. Respect member notification preferences
    const pref = prefMap.get(member.id) || prefMap.get(rawEmail);
    if (pref) {
      if (pref.unsubscribed) {
        skippedOptedOut += 1;
        continue;
      }
      if (audience.isReminder && pref.reminderPreferences === false) {
        skippedOptedOut += 1;
        continue;
      }
      if (audience.audienceType === 'all_church' && pref.eventNotifications === false) {
        skippedOptedOut += 1;
        continue;
      }
      if (
        (audience.audienceType === 'branch' || audience.audienceType === 'selected_branches') &&
        pref.branchNotifications === false
      ) {
        skippedOptedOut += 1;
        continue;
      }
      if (audience.audienceType === 'department' && pref.departmentNotifications === false) {
        skippedOptedOut += 1;
        continue;
      }
    }

    seenEmails.add(rawEmail);
    eligible.push(member);
  }

  return {
    eligible,
    skippedNoEmail,
    skippedInactive,
    skippedOptedOut,
    totalMatchedAudience,
  };
}

export function buildCampaignIdempotencyKey(
  eventId: string,
  campaignType: EventNotificationCampaign['campaignType'],
  versionTag: string | number = 0
): string {
  return `${eventId}__${campaignType}__v${versionTag}`;
}

export function hasDuplicateCampaign(
  campaigns: EventNotificationCampaign[],
  eventId: string,
  campaignType: EventNotificationCampaign['campaignType'],
  versionTag?: string | number
): boolean {
  if (campaignType === 'test') return false;
  if (versionTag !== undefined) {
    const key = buildCampaignIdempotencyKey(eventId, campaignType, versionTag);
    return campaigns.some(
      (c) =>
        c.eventId === eventId &&
        c.idempotencyKey === key &&
        c.status !== 'failed'
    );
  }
  return campaigns.some(
    (c) =>
      c.eventId === eventId &&
      c.campaignType === campaignType &&
      c.status !== 'failed'
  );
}

export function detectSignificantEventChanges(
  previous: ChurchEvent,
  next: EventFormValues
): string[] {
  const changes: string[] = [];
  const prevStatus = resolveEffectivePublicationStatus(previous);

  if (next.publicationStatus === 'cancelled' && prevStatus !== 'cancelled') {
    changes.push('Event cancelled');
    return changes;
  }

  if ((previous.startDate || '') !== next.startDate.trim()) {
    changes.push(`Start date changed from ${previous.startDate || 'TBD'} to ${next.startDate.trim()}`);
  }
  if ((previous.endDate || '') !== next.endDate.trim() && next.endDate.trim()) {
    changes.push(`End date changed to ${next.endDate.trim()}`);
  }
  if ((previous.startTime || '') !== next.startTime.trim()) {
    changes.push(`Start time changed from ${previous.startTime || 'All day'} to ${next.startTime.trim() || 'All day'}`);
  }
  if ((previous.endTime || '') !== next.endTime.trim()) {
    changes.push(`End time changed to ${next.endTime.trim() || 'Unspecified'}`);
  }
  if ((previous.venue || '').trim() !== next.venue.trim()) {
    changes.push(`Venue changed from "${previous.venue || 'TBD'}" to "${next.venue.trim() || 'TBD'}"`);
  }
  if ((previous.branchId || '') !== next.branchId.trim()) {
    changes.push('Host branch changed');
  }

  const prevDesc = (previous.description || '').trim();
  const nextDesc = next.description.trim();
  // Ignore trivial whitespace/typo-scale edits (< 25 chars delta and same length)
  if (prevDesc !== nextDesc && Math.abs(prevDesc.length - nextDesc.length) >= 25) {
    changes.push('Event description updated');
  }

  return changes;
}

export function getDueReminderTypes(
  event: ChurchEvent,
  campaigns: EventNotificationCampaign[],
  now: Date = new Date()
): Array<'reminder_48h' | 'reminder_24h'> {
  const pubStatus = resolveEffectivePublicationStatus(event);
  if (pubStatus !== 'published') return [];

  const settings = event.notificationSettings;
  if (!settings) return [];

  const startTime = event.startTime?.trim() || '09:00';
  const startIso = `${event.startDate.trim()}T${startTime}:00Z`;
  const startMs = Date.parse(startIso);
  if (!Number.isFinite(startMs)) return [];

  const hoursUntil = (startMs - now.getTime()) / (1000 * 60 * 60);
  if (hoursUntil <= 0) return [];

  const due: Array<'reminder_48h' | 'reminder_24h'> = [];

  if (
    settings.send48hReminder &&
    hoursUntil <= 48 &&
    hoursUntil > 24 &&
    !hasDuplicateCampaign(campaigns, event.id, 'reminder_48h')
  ) {
    due.push('reminder_48h');
  }

  if (
    settings.send24hReminder &&
    hoursUntil <= 24 &&
    !hasDuplicateCampaign(campaigns, event.id, 'reminder_24h')
  ) {
    due.push('reminder_24h');
  }

  return due;
}

export interface EventCommunicationAnalytics {
  totalEligible: number;
  queued: number;
  processing: number;
  awaitingProvider: number;
  accepted: number;
  sent: number;
  delivered: number;
  deferred: number;
  bounced: number;
  blocked: number;
  failed: number;
  complaint: number;
  cancelled: number;
  skipped: number;
  opens: number;
  clicks: number;
  openRatePct: number | null;
  clickRatePct: number | null;
  rsvpInvited: number;
  rsvpAttending: number;
  rsvpNotAttending: number;
  rsvpMaybe: number;
  rsvpNoResponse: number;
}

export function computeEventAnalytics(
  invitations: EventInvitation[],
  rsvps: EventRSVP[],
  eligibleCountOverride?: number
): EventCommunicationAnalytics {
  let queued = 0;
  let processing = 0;
  let awaitingProvider = 0;
  let accepted = 0;
  let sent = 0;
  let delivered = 0;
  let deferred = 0;
  let bounced = 0;
  let blocked = 0;
  let failed = 0;
  let complaint = 0;
  let cancelled = 0;
  let skipped = 0;
  let opens = 0;
  let clicks = 0;

  const uniqueInvitedMemberIds = new Set<string>();

  for (const inv of invitations) {
    uniqueInvitedMemberIds.add(inv.memberId);
    if (inv.deliveryStatus === 'queued') queued += 1;
    else if (inv.deliveryStatus === 'processing') processing += 1;
    else if (inv.deliveryStatus === 'awaiting_provider') awaitingProvider += 1;
    else if (inv.deliveryStatus === 'accepted') accepted += 1;
    else if (inv.deliveryStatus === 'sent') sent += 1;
    else if (inv.deliveryStatus === 'delivered') delivered += 1;
    else if (inv.deliveryStatus === 'deferred') deferred += 1;
    else if (inv.deliveryStatus === 'bounced') bounced += 1;
    else if (inv.deliveryStatus === 'blocked') blocked += 1;
    else if (inv.deliveryStatus === 'failed') failed += 1;
    else if (inv.deliveryStatus === 'complaint') complaint += 1;
    else if (inv.deliveryStatus === 'cancelled') cancelled += 1;
    else if (inv.deliveryStatus === 'skipped') skipped += 1;

    if (inv.openedAt) opens += 1;
    if (inv.clickedAt) clicks += 1;
  }

  let rsvpAttending = 0;
  let rsvpNotAttending = 0;
  let rsvpMaybe = 0;
  const respondedMemberIds = new Set<string>();

  for (const r of rsvps) {
    respondedMemberIds.add(r.memberId);
    if (r.response === 'attending') rsvpAttending += 1;
    else if (r.response === 'not_attending') rsvpNotAttending += 1;
    else if (r.response === 'maybe') rsvpMaybe += 1;
  }

  const rsvpInvited =
    eligibleCountOverride !== undefined
      ? Math.max(uniqueInvitedMemberIds.size, eligibleCountOverride)
      : uniqueInvitedMemberIds.size;

  const rsvpNoResponse = Math.max(0, rsvpInvited - respondedMemberIds.size);

  return {
    totalEligible: rsvpInvited,
    queued,
    processing,
    awaitingProvider,
    accepted,
    sent,
    delivered,
    deferred,
    bounced,
    blocked,
    failed,
    complaint,
    cancelled,
    skipped,
    opens,
    clicks,
    openRatePct: delivered > 0 && opens > 0 ? Math.round((opens / delivered) * 100) : null,
    clickRatePct: delivered > 0 && clicks > 0 ? Math.round((clicks / delivered) * 100) : null,
    rsvpInvited,
    rsvpAttending,
    rsvpNotAttending,
    rsvpMaybe,
    rsvpNoResponse,
  };
}
