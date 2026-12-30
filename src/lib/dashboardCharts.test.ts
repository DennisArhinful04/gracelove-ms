import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttendanceTrend,
  buildBranchCategorySegments,
  buildBranchStatusSegments,
  computeDeltaPct,
  computeMonthlyGivingSummary,
  getBranchSetupProgress,
  selectUpcomingEvents,
} from './dashboardCharts';
import type { AttendanceSession, Branch, ChurchEvent, FinanceTransaction } from '../types/chms';

const sampleBranches: Branch[] = [
  {
    branchId: 'duase',
    churchId: 'gracelove-chapel',
    name: 'Duase Branch',
    code: 'GLC-DUS',
    status: 'active',
    isInitialBranch: true,
    location: 'Duase, Kumasi',
    address: 'Main St',
    contactNumber: '0201234567',
    email: 'duase@example.com',
    pastorName: 'Rev. Boateng',
    adminName: 'Admin One',
    openingDate: '2018-01-01',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  },
  {
    branchId: 'knust',
    churchId: 'gracelove-chapel',
    name: 'KNUST Branch',
    code: 'GLC-KNS',
    status: 'inactive',
    isInitialBranch: true,
    location: 'KNUST, Kumasi',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  },
  {
    branchId: 'patasi',
    churchId: 'gracelove-chapel',
    name: 'Patasi Branch',
    code: 'GLC-PTS',
    status: 'archived',
    isInitialBranch: false,
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  },
];

test('computeDeltaPct handles zero baselines and decimal rounding', () => {
  assert.equal(computeDeltaPct(0, 0), 0);
  assert.equal(computeDeltaPct(15, 0), 100);
  assert.equal(computeDeltaPct(125, 100), 25);
  assert.equal(computeDeltaPct(90, 100), -10);
});

test('getBranchSetupProgress computes configured ratio accurately', () => {
  assert.deepEqual(getBranchSetupProgress(sampleBranches[0]), {
    configured: 7,
    total: 7,
    pct: 100,
  });
  assert.deepEqual(getBranchSetupProgress(sampleBranches[1]), {
    configured: 1,
    total: 7,
    pct: 14,
  });
});

test('buildBranchStatusSegments and category segments count accurately', () => {
  const status = buildBranchStatusSegments(sampleBranches);
  assert.equal(status.active, 1);
  assert.equal(status.inactive, 1);
  assert.equal(status.archived, 1);
  assert.equal(status.total, 3);
  assert.equal(status.segments.length, 3);

  const cats = buildBranchCategorySegments(sampleBranches);
  assert.equal(cats.find((s) => s.name === 'Core Branches')?.value, 2);
  assert.equal(cats.find((s) => s.name === 'Added Branches')?.value, 1);
  assert.equal(cats.find((s) => s.name === 'Pending Setup')?.value, 2);
});

test('buildAttendanceTrend sorts chronologically using real AttendanceSession shape', () => {
  const sessions: AttendanceSession[] = [
    {
      id: '2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Sunday Service',
      serviceType: 'sunday_service',
      sessionDate: '2026-12-20',
      menCount: 50,
      womenCount: 70,
      childrenCount: 20,
      visitorsCount: 5,
      totalCount: 145,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: '1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Sunday Service',
      serviceType: 'sunday_service',
      sessionDate: '2026-12-13',
      menCount: 40,
      womenCount: 60,
      childrenCount: 15,
      visitorsCount: 3,
      totalCount: 118,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const trend = buildAttendanceTrend(sessions, 5);
  assert.equal(trend.length, 2);
  assert.equal(trend[0].total, 118);
  assert.equal(trend[1].total, 145);
  assert.equal(trend[1].adults, 120);
});

test('computeMonthlyGivingSummary separates current month approved income by fund', () => {
  const txns: FinanceTransaction[] = [
    {
      id: 't1',
      receiptNo: 'GLC-001',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'tithe',
      amountGHS: 1200,
      transactionDate: '2026-12-10',
      paymentMethod: 'cash',
      status: 'approved',
      description: 'Sunday tithe',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 't2',
      receiptNo: 'GLC-002',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'offering',
      amountGHS: 500,
      transactionDate: '2026-12-17',
      paymentMethod: 'mobile_money',
      status: 'approved',
      description: 'Sunday offering',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 't3',
      receiptNo: 'GLC-003',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'tithe',
      amountGHS: 1000,
      transactionDate: '2026-11-12',
      paymentMethod: 'bank_transfer',
      status: 'approved',
      description: 'Prev month tithe',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 't4',
      receiptNo: 'GLC-004',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      type: 'income',
      category: 'tithe',
      amountGHS: 9999,
      transactionDate: '2026-12-18',
      paymentMethod: 'cash',
      status: 'pending',
      description: 'Excluded until approved',
      createdBy: 'u1',
      createdByName: 'Treasurer',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const summary = computeMonthlyGivingSummary(txns, new Date('2026-12-30T10:00:00Z'));
  assert.equal(summary.totalThisMonth, 1700);
  assert.equal(summary.totalPreviousMonth, 1000);
  assert.equal(summary.tithes, 1200);
  assert.equal(summary.offerings, 500);
  assert.equal(summary.deltaPct, 70);
  assert.equal(summary.sparkline.length, 6);
});

test('selectUpcomingEvents filters drafts/cancelled and sorts chronologically', () => {
  const events: ChurchEvent[] = [
    {
      id: 'e3',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Later',
      category: 'Fellowship',
      startDate: '2027-02-01',
      status: 'upcoming',
      publicationStatus: 'published',
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'e1',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Draft hidden',
      category: 'Fellowship',
      startDate: '2027-01-01',
      status: 'upcoming',
      publicationStatus: 'draft',
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'e2',
      churchId: 'gracelove-chapel',
      branchId: 'duase',
      title: 'Soonest',
      category: 'Conference',
      startDate: '2027-01-10',
      status: 'upcoming',
      publicationStatus: 'scheduled',
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const result = selectUpcomingEvents(events, 3);
  assert.deepEqual(
    result.map((e) => e.title),
    ['Soonest', 'Later']
  );
});
