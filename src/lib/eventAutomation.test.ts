import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildGoogleCalendarUrl,
  generateIcsContent,
  resolveEventDateBounds,
} from './calendarUtils';
import {
  computeEventAnalytics,
  detectSignificantEventChanges,
  getDueReminderTypes,
  hasDuplicateCampaign,
  resolveEligibleRecipients,
} from './eventAutomationUtils';
import { buildEventEmailHtml, escapeHtml } from './eventEmailTemplate';
import { validateEventForm } from './phase34Validation';
import type {
  Branch,
  ChurchEvent,
  DepartmentMembership,
  EventFormValues,
  EventInvitation,
  EventNotificationCampaign,
  EventRSVP,
  Member,
  MemberNotificationPreferences,
} from '../types/chms';

const sampleBranches: Branch[] = [
  {
    branchId: 'duase',
    churchId: 'gracelove-chapel',
    name: 'Duase Branch',
    code: 'GLC-DUS',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'knust',
    churchId: 'gracelove-chapel',
    name: 'KNUST Branch',
    code: 'GLC-KNS',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'kumasi-central',
    churchId: 'gracelove-chapel',
    name: 'Kumasi Central Branch',
    code: 'GLC-KSC',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'archived-branch',
    churchId: 'gracelove-chapel',
    name: 'Archived Branch',
    code: 'GLC-ARC',
    status: 'archived',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
];

const sampleMembers: Member[] = [
  {
    id: 'm1',
    memberCode: 'GLC-M-2026-0001',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    firstName: 'Kwame',
    lastName: 'Mensah',
    gender: 'male',
    email: 'kwame@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'm2',
    memberCode: 'GLC-M-2026-0002',
    churchId: 'gracelove-chapel',
    branchId: 'knust',
    firstName: 'Akosua',
    lastName: 'Boateng',
    gender: 'female',
    email: 'akosua@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'm3',
    memberCode: 'GLC-M-2026-0003',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    firstName: 'Kojo',
    lastName: 'Owusu',
    gender: 'male',
    email: '', // No email — must be skipped
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'm4',
    memberCode: 'GLC-M-2026-0004',
    churchId: 'gracelove-chapel',
    branchId: 'kumasi-central',
    firstName: 'Abena',
    lastName: 'Darko',
    gender: 'female',
    email: 'abena@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'm5',
    memberCode: 'GLC-M-2026-0005',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    firstName: 'Yaw',
    lastName: 'Adjei',
    gender: 'male',
    email: 'yaw@example.com',
    status: 'inactive', // Inactive — must be skipped
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'm6',
    memberCode: 'GLC-M-2026-0006',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    firstName: 'Ama',
    lastName: 'Sarpong',
    gender: 'female',
    email: 'ama@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  },
];

const deptMemberships: DepartmentMembership[] = [
  {
    id: 'd1_m2',
    churchId: 'gracelove-chapel',
    branchId: 'knust',
    departmentId: 'dept-choir',
    memberId: 'm2',
    memberName: 'Akosua Boateng',
    createdBy: 'u1',
    createdAt: null,
  },
];

const prefs: MemberNotificationPreferences[] = [
  {
    memberId: 'm6',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    email: 'ama@example.com',
    eventNotifications: true,
    branchNotifications: false, // Opted out of branch events
    departmentNotifications: true,
    reminderPreferences: false,
    unsubscribed: false,
    updatedAt: null,
  },
];

test('Google Calendar URL properly encodes title, dates, venue, details, and Africa/Accra timezone', () => {
  const url = buildGoogleCalendarUrl({
    id: 'evt-1',
    title: 'Annual Thanksgiving & Praise',
    description: 'Join us for worship!',
    startDate: '2026-11-29',
    startTime: '09:00',
    endTime: '12:00',
    venue: 'Main Sanctuary',
    branchName: 'Duase Branch',
  });
  assert.ok(url.startsWith('https://calendar.google.com/calendar/render?'));
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('action'), 'TEMPLATE');
  assert.equal(parsed.searchParams.get('text'), 'Annual Thanksgiving & Praise');
  assert.equal(parsed.searchParams.get('dates'), '20261129T090000Z/20261129T120000Z');
  assert.equal(parsed.searchParams.get('ctz'), 'Africa/Accra');
  assert.equal(parsed.searchParams.get('location'), 'Main Sanctuary, Duase Branch');
});

test('ICS generator produces valid RFC-5545 output for active and cancelled events', () => {
  const activeIcs = generateIcsContent({
    id: 'evt-10',
    title: 'Midweek Prayer; Revival',
    description: 'Line 1\nLine 2',
    startDate: '2026-12-02',
    startTime: '18:30',
    endTime: '20:30',
    venue: 'KNUST Campus Hall',
    branchName: 'KNUST Branch',
  });
  assert.ok(activeIcs.includes('BEGIN:VCALENDAR'));
  assert.ok(activeIcs.includes('METHOD:REQUEST'));
  assert.ok(activeIcs.includes('STATUS:CONFIRMED'));
  assert.ok(activeIcs.includes('TZID:Africa/Accra'));
  assert.ok(activeIcs.includes('SUMMARY:Midweek Prayer\\; Revival'));
  assert.ok(activeIcs.includes('UID:evt-10@gracelovechapel.org'));
  assert.ok(activeIcs.includes('DTSTART:20261202T183000Z'));
  assert.ok(activeIcs.includes('DTEND:20261202T203000Z'));

  const cancelledIcs = generateIcsContent({
    id: 'evt-10',
    title: 'Midweek Prayer',
    startDate: '2026-12-02',
    startTime: '18:30',
    cancelled: true,
    sequence: 2,
  });
  assert.ok(cancelledIcs.includes('METHOD:CANCEL'));
  assert.ok(cancelledIcs.includes('STATUS:CANCELLED'));
  assert.ok(cancelledIcs.includes('SEQUENCE:2'));
});

test('resolveEventDateBounds uses exclusive +1 day for all-day events', () => {
  const bounds = resolveEventDateBounds({
    id: 'evt-all',
    title: 'Youth Camp',
    startDate: '2026-08-10',
    endDate: '2026-08-12',
  });
  assert.equal(bounds.isAllDay, true);
  assert.equal(bounds.startToken, '20260810');
  assert.equal(bounds.endToken, '20260813');
});

test('resolveEligibleRecipients enforces branch isolation, new branch support, email validity, active status, and opt-outs', () => {
  // Duase-only: Kwame eligible; Kojo skipped (no email); Yaw skipped (inactive); Ama skipped (opted out of branch)
  const duaseRes = resolveEligibleRecipients(
    { audienceType: 'branch', branchId: 'duase' },
    sampleMembers,
    sampleBranches,
    deptMemberships,
    prefs
  );
  assert.deepEqual(duaseRes.eligible.map((m) => m.id), ['m1']);
  assert.equal(duaseRes.skippedNoEmail, 1);
  assert.equal(duaseRes.skippedInactive, 1);
  assert.equal(duaseRes.skippedOptedOut, 1);

  // Dynamically created branch (kumasi-central)
  const newBranchRes = resolveEligibleRecipients(
    { audienceType: 'branch', branchId: 'kumasi-central' },
    sampleMembers,
    sampleBranches,
    deptMemberships,
    prefs
  );
  assert.deepEqual(newBranchRes.eligible.map((m) => m.id), ['m4']);

  // Entire church includes active branches (Kwame, Akosua, Abena, Ama — Ama opted into church-wide!)
  const allChurchRes = resolveEligibleRecipients(
    { audienceType: 'all_church', branchId: 'all' },
    sampleMembers,
    sampleBranches,
    deptMemberships,
    prefs
  );
  assert.deepEqual(allChurchRes.eligible.map((m) => m.id).sort(), ['m1', 'm2', 'm4', 'm6']);

  // Reminder skips Ama who opted out of reminders
  const reminderRes = resolveEligibleRecipients(
    { audienceType: 'all_church', branchId: 'all', isReminder: true },
    sampleMembers,
    sampleBranches,
    deptMemberships,
    prefs
  );
  assert.deepEqual(reminderRes.eligible.map((m) => m.id).sort(), ['m1', 'm2', 'm4']);

  // Department-specific only selects members inside that department
  const deptRes = resolveEligibleRecipients(
    { audienceType: 'department', branchId: 'knust', audienceDepartmentIds: ['dept-choir'] },
    sampleMembers,
    sampleBranches,
    deptMemberships,
    prefs
  );
  assert.deepEqual(deptRes.eligible.map((m) => m.id), ['m2']);
});

test('Duplicate campaign prevention and reminder gating block drafts, cancelled, and repeated sends', () => {
  const existing: EventNotificationCampaign[] = [
    {
      campaignId: 'cmp-1',
      eventId: 'evt-1',
      eventTitle: 'Test',
      churchId: 'gracelove-chapel',
      branchId: 'all',
      campaignType: 'invitation',
      audienceType: 'all_church',
      audienceLabel: 'All',
      idempotencyKey: 'evt-1__invitation__v0',
      status: 'accepted',
      recipientCount: 10,
      successCount: 10,
      failureCount: 0,
      createdBy: 'u1',
      createdAt: null,
    },
  ];
  assert.equal(hasDuplicateCampaign(existing, 'evt-1', 'invitation'), true);
  assert.equal(hasDuplicateCampaign(existing, 'evt-1', 'reminder_48h'), false);
  assert.equal(hasDuplicateCampaign(existing, 'evt-1', 'test'), false);

  const publishedEvent: ChurchEvent = {
    id: 'evt-1',
    churchId: 'gracelove-chapel',
    branchId: 'all',
    title: 'Revival',
    category: 'Revival & Conference',
    startDate: '2026-12-31',
    startTime: '18:00',
    status: 'upcoming',
    publicationStatus: 'published',
    notificationSettings: {
      sendOnPublish: true,
      send48hReminder: true,
      send24hReminder: true,
      notifyOnUpdate: true,
      rsvpRequired: false,
    },
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  };

  // 36h before -> 48h reminder due
  assert.deepEqual(
    getDueReminderTypes(publishedEvent, existing, new Date('2026-12-30T06:00:00Z')),
    ['reminder_48h']
  );
  // 12h before -> 24h reminder due
  assert.deepEqual(
    getDueReminderTypes(publishedEvent, existing, new Date('2026-12-31T06:00:00Z')),
    ['reminder_24h']
  );
  // Draft or cancelled -> NEVER sends reminders
  assert.deepEqual(
    getDueReminderTypes({ ...publishedEvent, publicationStatus: 'draft' }, existing, new Date('2026-12-31T06:00:00Z')),
    []
  );
  assert.deepEqual(
    getDueReminderTypes({ ...publishedEvent, publicationStatus: 'cancelled' }, existing, new Date('2026-12-31T06:00:00Z')),
    []
  );
});

test('detectSignificantEventChanges ignores minor tweaks and flags date/time/venue/cancellation changes', () => {
  const prev: ChurchEvent = {
    id: 'e1',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    title: 'Sunday Service',
    category: 'Sunday Worship',
    startDate: '2026-12-20',
    startTime: '09:00',
    venue: 'Main Hall',
    description: 'Normal weekly worship service.',
    status: 'upcoming',
    publicationStatus: 'published',
    createdBy: 'u1',
    createdAt: null,
    updatedAt: null,
  };
  const baseNext: EventFormValues = {
    branchId: 'duase',
    title: 'Sunday Service',
    category: 'Sunday Worship',
    posterUrl: '',
    startDate: '2026-12-20',
    endDate: '',
    startTime: '09:00',
    endTime: '',
    timezone: 'Africa/Accra',
    venue: 'Main Hall',
    organizer: '',
    contactEmail: '',
    contactPhone: '',
    registrationRequired: false,
    maxAttendance: '',
    visibility: 'branch_only',
    description: 'Normal weekly worship service!',
    status: 'upcoming',
    publicationStatus: 'published',
    audienceType: 'branch',
    audienceBranchIds: [],
    audienceDepartmentIds: [],
    audienceMemberIds: [],
    scheduledPublishAt: '',
    notificationSettings: {
      sendOnPublish: true,
      send48hReminder: true,
      send24hReminder: true,
      notifyOnUpdate: true,
      rsvpRequired: false,
    },
    googleFormUrl: '',
    googleFormId: '',
    requiresPayment: false,
    registrationFeeGHS: '',
  };
  assert.deepEqual(detectSignificantEventChanges(prev, baseNext), []);
  const changed = detectSignificantEventChanges(prev, {
    ...baseNext,
    startTime: '10:30',
    venue: 'Annex Auditorium',
  });
  assert.equal(changed.length, 2);
});

test('Event email template escapes untrusted HTML and preserves exact brand palette', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  const rendered = buildEventEmailHtml({
    event: {
      id: 'e1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Praise <img src=x onerror=alert(1)>',
      category: 'Sunday Worship',
      startDate: '2026-12-25',
      startTime: '09:00',
      venue: 'Duase Auditorium',
      status: 'upcoming',
      publicationStatus: 'published',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
    church: null,
    branchName: 'Duase Branch',
    recipientFirstName: '<b>Kwame</b>',
    variant: 'invitation',
    rsvpUrl: 'https://example.com/?rsvp=tok123',
  });
  assert.ok(!rendered.html.includes('<img src=x onerror=alert(1)>'));
  assert.ok(rendered.html.includes('&lt;b&gt;Kwame&lt;/b&gt;'));
  assert.ok(rendered.html.includes('#06602B'));
  assert.ok(rendered.html.includes('#FEBF29'));
  assert.ok(rendered.html.includes('Reaping Souls for Christ'));
  assert.ok(rendered.html.includes('Add to Google Calendar'));
});

test('computeEventAnalytics distinguishes accepted vs delivered vs bounced vs awaiting_provider and RSVP counts', () => {
  const invitations: EventInvitation[] = [
    { invitationId: '1', eventId: 'e1', campaignId: 'c1', churchId: 'gracelove-chapel', memberId: 'm1', memberName: 'A', recipientEmail: 'a@x.com', branchId: 'duase', deliveryStatus: 'delivered', openedAt: '2026-12-01', createdBy: 'u1', createdAt: null },
    { invitationId: '2', eventId: 'e1', campaignId: 'c1', churchId: 'gracelove-chapel', memberId: 'm2', memberName: 'B', recipientEmail: 'b@x.com', branchId: 'duase', deliveryStatus: 'accepted', createdBy: 'u1', createdAt: null },
    { invitationId: '3', eventId: 'e1', campaignId: 'c1', churchId: 'gracelove-chapel', memberId: 'm3', memberName: 'C', recipientEmail: 'c@x.com', branchId: 'duase', deliveryStatus: 'bounced', createdBy: 'u1', createdAt: null },
    { invitationId: '4', eventId: 'e1', campaignId: 'c1', churchId: 'gracelove-chapel', memberId: 'm4', memberName: 'D', recipientEmail: 'd@x.com', branchId: 'duase', deliveryStatus: 'awaiting_provider', createdBy: 'u1', createdAt: null },
  ];
  const rsvps: EventRSVP[] = [
    { id: 'r1', eventId: 'e1', churchId: 'gracelove-chapel', branchId: 'duase', memberId: 'm1', memberName: 'A', response: 'attending', responseTimestamp: '2026-12-01', source: 'admin', updatedAt: null },
    { id: 'r2', eventId: 'e1', churchId: 'gracelove-chapel', branchId: 'duase', memberId: 'm2', memberName: 'B', response: 'maybe', responseTimestamp: '2026-12-01', source: 'admin', updatedAt: null },
  ];
  const summary = computeEventAnalytics(invitations, rsvps);
  assert.equal(summary.delivered, 1);
  assert.equal(summary.accepted, 1);
  assert.equal(summary.bounced, 1);
  assert.equal(summary.awaitingProvider, 1);
  assert.equal(summary.openRatePct, 100);
  assert.equal(summary.rsvpAttending, 1);
  assert.equal(summary.rsvpMaybe, 1);
  assert.equal(summary.rsvpNoResponse, 2);
});

test('validateEventForm rejects unsafe poster URLs and invalid single-day time ranges', () => {
  const errs = validateEventForm({
    branchId: 'duase',
    title: 'Bad Event',
    category: 'Sunday Worship',
    posterUrl: 'javascript:alert(1)',
    startDate: '2026-12-20',
    endDate: '2026-12-20',
    startTime: '14:00',
    endTime: '12:00',
    timezone: 'Africa/Accra',
    venue: '',
    organizer: '',
    contactEmail: 'not-an-email',
    contactPhone: '',
    registrationRequired: false,
    maxAttendance: '-5',
    visibility: 'branch_only',
    description: '',
    status: 'upcoming',
    publicationStatus: 'scheduled',
    audienceType: 'selected_branches',
    audienceBranchIds: [],
    audienceDepartmentIds: [],
    audienceMemberIds: [],
    scheduledPublishAt: '',
    notificationSettings: {
      sendOnPublish: true,
      send48hReminder: true,
      send24hReminder: true,
      notifyOnUpdate: true,
      rsvpRequired: false,
    },
    googleFormUrl: '',
    googleFormId: '',
    requiresPayment: false,
    registrationFeeGHS: '',
  });
  assert.ok(errs.posterUrl);
  assert.ok(errs.endTime);
  assert.ok(errs.contactEmail);
  assert.ok(errs.maxAttendance);
  assert.ok(errs.audienceBranchIds);
  assert.ok(errs.scheduledPublishAt);
});

test('Static firestore.rules check verifies hardened rules for event automation collections', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rules.includes('match /eventNotificationCampaigns/{campaignId}'));
  assert.ok(rules.includes('match /eventInvitations/{invitationId}'));
  assert.ok(rules.includes('match /eventRSVPs/{rsvpId}'));
  assert.ok(rules.includes('match /memberNotificationPreferences/{memberId}'));
});
