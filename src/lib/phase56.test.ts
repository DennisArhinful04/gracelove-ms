import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeConsolidatedReport,
  countUnreadNotifications,
  filterVisibleAnnouncements,
  isWithinDateRange,
} from './phase56Utils';
import { validateAnnouncementForm } from './phase56Validation';
import { canManageAnnouncements, canPublishChurchWideAnnouncement } from './rbac';
import type {
  Announcement,
  AppNotification,
  AttendanceSession,
  Branch,
  ChurchEvent,
  Department,
  DepartmentMembership,
  FinanceTransaction,
  Member,
  Pledge,
  UserProfile,
  Visitor,
} from '../types/chms';

test('validateAnnouncementForm enforces required fields, date order, and safe URLs', () => {
  assert.ok(
    validateAnnouncementForm({
      branchId: 'all',
      departmentName: '',
      title: 'Hi',
      body: 'Short',
      category: 'General Notice',
      priority: 'normal',
      status: 'published',
      publishDate: '2026-12-20',
      expiresAt: '2026-12-10',
      attachmentUrl: 'javascript:alert(1)',
      pinned: false,
    }).title
  );

  const invalid = validateAnnouncementForm({
    branchId: 'all',
    departmentName: '',
    title: 'Annual Thanksgiving Service',
    body: 'Join us across both Duase Branch and KNUST Branch for thanksgiving.',
    category: 'Service Update',
    priority: 'important',
    status: 'published',
    publishDate: '2026-12-20',
    expiresAt: '2026-12-10',
    attachmentUrl: 'javascript:alert(1)',
    pinned: true,
  });
  assert.ok(invalid.expiresAt);
  assert.ok(invalid.attachmentUrl);

  const valid = validateAnnouncementForm({
    branchId: 'duase',
    departmentName: 'Youth Ministry',
    title: 'Friday Youth Prayer',
    body: 'All youth leaders are invited to Friday evening prayer at Duase Branch.',
    category: 'Youth & Campus',
    priority: 'normal',
    status: 'published',
    publishDate: '2026-12-20',
    expiresAt: '2026-12-27',
    attachmentUrl: 'https://gracelovechapel.org/flyer.pdf',
    pinned: false,
  });
  assert.deepEqual(valid, {});
});

test('filterVisibleAnnouncements respects branch isolation, expiry, pinning, and archive state', () => {
  const list: Announcement[] = [
    {
      id: 'a1',
      churchId: 'gracelove-chapel',
      branchId: 'all',
      title: 'Global Notice',
      body: 'Church-wide notice',
      category: 'General Notice',
      priority: 'normal',
      status: 'published',
      publishDate: '2026-12-15',
      pinned: false,
      createdBy: 'u1',
      createdByName: 'Admin',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'a2',
      churchId: 'gracelove-chapel',
      branchId: 'knust',
      title: 'KNUST Campus Only',
      body: 'Campus fellowship notice',
      category: 'Youth & Campus',
      priority: 'important',
      status: 'published',
      publishDate: '2026-12-16',
      pinned: true,
      createdBy: 'u1',
      createdByName: 'Admin',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'a3',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Expired Duase Notice',
      body: 'Old notice',
      category: 'General Notice',
      priority: 'normal',
      status: 'published',
      publishDate: '2026-12-01',
      expiresAt: '2026-12-05',
      pinned: false,
      createdBy: 'u1',
      createdByName: 'Admin',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'a4',
      churchId: 'gracelove-chapel',
      branchId: 'all',
      title: 'Archived Notice',
      body: 'Archived notice',
      category: 'General Notice',
      priority: 'normal',
      status: 'archived',
      publishDate: '2026-12-18',
      pinned: true,
      createdBy: 'u1',
      createdByName: 'Admin',
      createdAt: null,
      updatedAt: null,
    },
  ];

  const duaseVisible = filterVisibleAnnouncements(list, 'duase', false, '2026-12-20');
  assert.deepEqual(duaseVisible.map((x) => x.id), ['a1']);

  const allVisible = filterVisibleAnnouncements(list, 'all', false, '2026-12-20');
  assert.deepEqual(allVisible.map((x) => x.id), ['a2', 'a1']);

  const withArchived = filterVisibleAnnouncements(list, 'all', true, '2026-12-20');
  assert.equal(withArchived.length, 4);
});

test('countUnreadNotifications counts strictly unread items', () => {
  const notifications: AppNotification[] = [
    {
      id: 'n1',
      churchId: 'gracelove-chapel',
      branchId: 'all',
      title: 'Notice 1',
      message: 'Body 1',
      category: 'announcement',
      targetModule: 'announcements',
      createdBy: 'u1',
      createdAt: null,
    },
    {
      id: 'n2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Notice 2',
      message: 'Body 2',
      category: 'event',
      targetModule: 'events',
      createdBy: 'u1',
      createdAt: null,
    },
  ];
  assert.equal(countUnreadNotifications(notifications, new Set()), 2);
  assert.equal(countUnreadNotifications(notifications, new Set(['n1'])), 1);
  assert.equal(countUnreadNotifications(notifications, new Set(['n1', 'n2'])), 0);
});

test('computeConsolidatedReport aggregates branch metrics and enforces finance privacy gating', () => {
  const branches: Branch[] = [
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
  ];
  const members: Member[] = [
    {
      id: 'm1',
      memberCode: 'GLC-M-1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      firstName: 'Kwame',
      lastName: 'Boateng',
      gender: 'male',
      status: 'active',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'm2',
      memberCode: 'GLC-M-2',
      churchId: 'gracelove-chapel',
      branchId: 'knust',
      firstName: 'Abena',
      lastName: 'Mensah',
      gender: 'female',
      status: 'active',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const departments: Department[] = [];
  const memberships: DepartmentMembership[] = [];
  const attendanceSessions: AttendanceSession[] = [
    {
      id: 's1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Sunday Service',
      serviceType: 'sunday_service',
      sessionDate: '2026-12-14',
      menCount: 40,
      womenCount: 55,
      childrenCount: 25,
      visitorsCount: 10,
      totalCount: 130,
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const visitors: Visitor[] = [
    {
      id: 'v1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      fullName: 'Kofi Owusu',
      visitDate: '2026-12-14',
      serviceType: 'sunday_service',
      visitCount: 1,
      status: 'converted',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const events: ChurchEvent[] = [
    {
      id: 'e1',
      churchId: 'gracelove-chapel',
      branchId: 'all',
      title: 'Watchnight Service',
      category: 'Special Programme',
      startDate: '2026-12-31',
      status: 'upcoming',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const transactions: FinanceTransaction[] = [
    {
      id: 't1',
      receiptNo: 'GLC-R-1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'tithe',
      amountGHS: 500,
      paymentMethod: 'cash',
      transactionDate: '2026-12-14',
      description: 'Sunday tithes',
      status: 'approved',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 't2',
      receiptNo: 'GLC-R-2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'offering',
      amountGHS: 200,
      paymentMethod: 'cash',
      transactionDate: '2026-12-14',
      description: 'Pending offering',
      status: 'pending',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: null,
      updatedAt: null,
    },
  ];
  const pledges: Pledge[] = [
    {
      id: 'p1',
      churchId: 'gracelove-chapel',
      branchId: 'knust',
      donorName: 'Elder Kojo',
      campaign: 'Building Fund',
      pledgedAmountGHS: 1000,
      paidAmountGHS: 400,
      status: 'partially_paid',
      createdBy: 'u1',
      createdAt: null,
      updatedAt: null,
    },
  ];

  const withFinance = computeConsolidatedReport({
    branches,
    members,
    departments,
    memberships,
    attendanceSessions,
    visitors,
    events,
    transactions,
    pledges,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    includeFinance: true,
  });
  assert.equal(withFinance.totalMembers, 2);
  assert.equal(withFinance.totalAttendance, 130);
  assert.equal(withFinance.visitorConversionRatePct, 100);
  assert.equal(withFinance.approvedIncomeGHS, 500);
  assert.equal(withFinance.pendingTransactions, 1);
  assert.equal(withFinance.pledgedGHS, 1000);
  assert.equal(withFinance.pledgePaidGHS, 400);
  assert.equal(withFinance.branchBreakdown.find((b) => b.branchId === 'duase')?.upcomingEvents, 1);

  const withoutFinance = computeConsolidatedReport({
    branches,
    members,
    departments,
    memberships,
    attendanceSessions,
    visitors,
    events,
    transactions,
    pledges,
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    includeFinance: false,
  });
  assert.equal(withoutFinance.approvedIncomeGHS, 0);
  assert.equal(withoutFinance.pledgedGHS, 0);
  assert.equal(withoutFinance.pendingTransactions, 0);
});

test('announcement RBAC isolates church-wide publishing to HQ admins', () => {
  const branchPastor = {
    uid: 'b1',
    role: 'branch_pastor',
    accountStatus: 'active',
    branchIds: ['duase'],
    canView: true,
    canCreate: true,
    canEdit: true,
    canApprove: false,
    canExport: true,
    canArchive: false,
  } as UserProfile;
  assert.equal(canManageAnnouncements(branchPastor), true);
  assert.equal(canPublishChurchWideAnnouncement(branchPastor), false);

  const hqAdmin = { ...branchPastor, uid: 'hq1', role: 'super_admin' } as UserProfile;
  assert.equal(canPublishChurchWideAnnouncement(hqAdmin), true);
});

test('isWithinDateRange handles open and bounded windows safely', () => {
  assert.equal(isWithinDateRange('2026-12-15', '', ''), true);
  assert.equal(isWithinDateRange('2026-12-15', '2026-12-01', '2026-12-31'), true);
  assert.equal(isWithinDateRange('2026-11-30', '2026-12-01', '2026-12-31'), false);
  assert.equal(isWithinDateRange(undefined, '2026-12-01', ''), false);
});

test('Phase 5 & 6 static security verification of firestore.rules', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /function isValidAnnouncement\(/);
  assert.match(rules, /function isValidNotification\(/);
  assert.match(rules, /match \/announcements\/\{announcementId\}[\s\S]*?allow delete: if false;/);
  assert.match(rules, /match \/notifications\/\{notificationId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /'report_exported'/);
  assert.match(rules, /'announcement_created'/);
});
