import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAY_MS,
  DEFAULT_FOLLOWUP_TEMPLATE_BODY,
  DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
  buildCommunicationEmailHtml,
  buildMissedYouFollowupEmailHtml,
  evaluateMemberAttendanceRules,
  filterCommunicationRecipients,
  normalizeUserRole,
  renderFollowUpTemplate,
} from './attendanceAutomations';
import { ROLE_DEFINITIONS } from './constants';
import type { DepartmentMembership, Member, UserProfile } from '../types/chms';

test('normalizeUserRole maps legacy roles cleanly and separates super_admin from head_pastor', () => {
  assert.equal(ROLE_DEFINITIONS.length, 6);
  assert.deepEqual(
    ROLE_DEFINITIONS.map((r) => r.id),
    ['super_admin', 'head_pastor', 'branch_pastor', 'financial_secretary', 'general_secretary', 'department_head']
  );

  assert.equal(normalizeUserRole('super_admin'), 'super_admin');
  assert.equal(normalizeUserRole('head_office_admin'), 'super_admin');
  assert.equal(normalizeUserRole('general_overseer'), 'super_admin');
  assert.equal(normalizeUserRole('head_pastor'), 'head_pastor');
  assert.equal(normalizeUserRole('branch_pastor'), 'branch_pastor');
  assert.equal(normalizeUserRole('branch_admin'), 'branch_pastor');
  assert.equal(normalizeUserRole('financial_secretary'), 'financial_secretary');
  assert.equal(normalizeUserRole('treasurer'), 'financial_secretary');
  assert.equal(normalizeUserRole('general_secretary'), 'general_secretary');
  assert.equal(normalizeUserRole('attendance_officer'), 'general_secretary');
  assert.equal(normalizeUserRole('department_head'), 'department_head');
  assert.equal(normalizeUserRole('unknown_legacy'), 'general_member');
});

test('evaluateMemberAttendanceRules distinguishes 29d (none), 35d (1-month follow-up), and 95d (auto-inactive)', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const isoDaysAgo = (days: number) => new Date(now - days * DAY_MS).toISOString();

  const result = evaluateMemberAttendanceRules(
    [
      {
        id: 'm-recent',
        branchId: 'duase',
        firstName: 'Kwame',
        lastName: 'Mensah',
        email: 'kwame@example.com',
        status: 'active',
        lastAttendedAt: isoDaysAgo(29),
        oneMonthFollowupSentAt: null,
      },
      {
        id: 'm-35d',
        branchId: 'duase',
        firstName: 'Abena',
        lastName: 'Boateng',
        email: 'abena@example.com',
        status: 'active',
        lastAttendedAt: isoDaysAgo(35),
        oneMonthFollowupSentAt: null,
      },
      {
        id: 'm-35d-already-sent',
        branchId: 'duase',
        firstName: 'Yaw',
        lastName: 'Owusu',
        email: 'yaw@example.com',
        status: 'active',
        lastAttendedAt: isoDaysAgo(35),
        oneMonthFollowupSentAt: isoDaysAgo(2),
      },
      {
        id: 'm-35d-reattended-reset',
        branchId: 'duase',
        firstName: 'Efua',
        lastName: 'Osei',
        email: 'efua@example.com',
        status: 'active',
        lastAttendedAt: isoDaysAgo(35),
        // Prior follow-up was older than lastAttendedAt, so the new absence triggers cleanly
        oneMonthFollowupSentAt: isoDaysAgo(70),
      },
      {
        id: 'm-35d-no-email',
        branchId: 'duase',
        firstName: 'Kofi',
        lastName: 'Asare',
        email: '',
        status: 'active',
        lastAttendedAt: isoDaysAgo(35),
        oneMonthFollowupSentAt: null,
      },
      {
        id: 'm-95d',
        branchId: 'knust',
        firstName: 'Esi',
        lastName: 'Appiah',
        email: 'esi@example.com',
        status: 'active',
        lastAttendedAt: isoDaysAgo(95),
        oneMonthFollowupSentAt: isoDaysAgo(60),
      },
      {
        id: 'm-already-inactive',
        branchId: 'knust',
        firstName: 'Nana',
        lastName: 'Sarpong',
        email: 'nana@example.com',
        status: 'inactive',
        lastAttendedAt: isoDaysAgo(120),
        oneMonthFollowupSentAt: null,
      },
    ],
    now
  );

  assert.deepEqual(
    result.oneMonthFollowupTargets.map((t) => t.member.id),
    ['m-35d', 'm-35d-reattended-reset']
  );
  assert.deepEqual(
    result.threeMonthInactiveTargets.map((t) => t.member.id),
    ['m-95d']
  );
});

test('filterCommunicationRecipients excludes inactive members by default and enforces branch/department scope', () => {
  const members: Member[] = [
    {
      id: 'm1',
      memberCode: 'GLC-1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      firstName: 'Ama',
      lastName: 'Active',
      gender: 'female',
      email: 'ama@example.com',
      status: 'active',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'm2',
      memberCode: 'GLC-2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      firstName: 'Kofi',
      lastName: 'Inactive',
      gender: 'male',
      email: 'kofi@example.com',
      status: 'inactive',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'm3',
      memberCode: 'GLC-3',
      churchId: 'gracelove-chapel',
      branchId: 'knust',
      firstName: 'Akosua',
      lastName: 'Knust',
      gender: 'female',
      email: 'akosua@example.com',
      status: 'active',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const memberships: DepartmentMembership[] = [
    {
      id: 'dm1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      departmentId: 'dept-choir',
      memberId: 'm1',
      memberName: 'Ama Active',
      createdBy: 'u1',
      createdAt: null,
    },
    {
      id: 'dm2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      departmentId: 'dept-choir',
      memberId: 'm2',
      memberName: 'Kofi Inactive',
      createdBy: 'u1',
      createdAt: null,
    },
  ];
  const users: UserProfile[] = [
    {
      uid: 'u-pastor',
      churchId: 'gracelove-chapel',
      displayName: 'Pastor Duase',
      email: 'pastor.duase@example.com',
      role: 'branch_pastor',
      accountStatus: 'active',
      branchIds: ['duase'],
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
      canExport: true,
      canArchive: false,
      createdAt: null,
      updatedAt: null,
    },
    {
      uid: 'u-pending',
      churchId: 'gracelove-chapel',
      displayName: 'Pending Person',
      email: 'pending@example.com',
      role: 'general_member',
      accountStatus: 'active',
      branchIds: ['duase'],
      canView: false,
      canCreate: false,
      canEdit: false,
      canApprove: false,
      canExport: false,
      canArchive: false,
      createdAt: null,
      updatedAt: null,
    },
  ];

  // Branch active members excludes inactive m2 and other-branch m3
  assert.deepEqual(
    filterCommunicationRecipients({
      audienceType: 'all_active',
      branchId: 'duase',
      members,
      memberships,
    }).map((r) => r.email),
    ['ama@example.com']
  );

  // Explicit opt-in includes inactive member m2
  assert.deepEqual(
    filterCommunicationRecipients({
      audienceType: 'all_active',
      branchId: 'duase',
      includeInactive: true,
      members,
      memberships,
    }).map((r) => r.email),
    ['ama@example.com', 'kofi@example.com']
  );

  // Department excludes inactive by default
  assert.deepEqual(
    filterCommunicationRecipients({
      audienceType: 'department',
      branchId: 'duase',
      departmentId: 'dept-choir',
      members,
      memberships,
    }).map((r) => r.email),
    ['ama@example.com']
  );

  // Leadership excludes general_member
  assert.deepEqual(
    filterCommunicationRecipients({
      audienceType: 'leadership',
      branchId: 'duase',
      members,
      memberships,
      users,
    }).map((r) => r.email),
    ['pastor.duase@example.com']
  );
});

test('renderFollowUpTemplate replaces dynamic variables and falls back to Friend when blank', () => {
  const rendered = renderFollowUpTemplate(
    {
      subject: DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
      body: DEFAULT_FOLLOWUP_TEMPLATE_BODY,
    },
    {
      firstName: 'Abena',
      fullName: 'Abena Mensah',
      branchName: 'KNUST Branch',
      churchName: 'GraceLove Chapel',
      daysAbsent: 34,
    }
  );
  assert.equal(rendered.subject, 'We’ve Missed You at KNUST Branch, Abena!');
  assert.equal(rendered.body.includes('Dear Abena,'), true);
  assert.equal(rendered.body.includes('The Pastoral & Care Team — KNUST Branch'), true);

  const blankName = renderFollowUpTemplate(
    {
      subject: 'Hello {{first_name}} from {{branch_name}} ({{days_absent}}d)',
      body: 'Dear {{first_name}} ({{full_name}}) at {{church_name}} — {{branch_name}}',
    },
    {
      firstName: '   ',
      fullName: '',
      branchName: 'Duase Branch',
      churchName: 'GraceLove Chapel',
      daysAbsent: 31,
    }
  );
  assert.equal(blankName.subject, 'Hello Friend from Duase Branch (31d)');
  assert.equal(blankName.body, 'Dear Friend (Friend) at GraceLove Chapel — Duase Branch');
});

test('email builders escape HTML safely and produce personalized pastoral subjects', () => {
  const missed = buildMissedYouFollowupEmailHtml({
    memberFirstName: '<script>Ama</script>',
    branchName: 'Duase Branch',
  });
  assert.equal(missed.subject, 'We’ve Missed You at Duase Branch, <script>Ama</script>!');
  assert.equal(missed.html.includes('<script>'), false);
  assert.equal(missed.html.includes('&lt;script&gt;Ama&lt;/script&gt;'), true);
  assert.equal(missed.renderedBody.includes('Warm greetings from your church family at Duase Branch!'), true);

  const comm = buildCommunicationEmailHtml({
    branchName: 'KNUST Branch',
    audienceLabel: 'Choir Department',
    subject: 'Sunday Rehearsal',
    message: 'Join <b>all</b> choir members at 4 PM.',
    recipientName: 'Kwame',
    meetingDate: '2026-12-31',
    meetingTime: '16:00',
    venue: 'Main Sanctuary',
  });
  assert.equal(comm.html.includes('<b>all</b>'), false);
  assert.equal(comm.html.includes('&lt;b&gt;all&lt;/b&gt;'), true);
});
