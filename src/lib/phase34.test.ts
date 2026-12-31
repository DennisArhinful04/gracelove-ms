import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAttendanceSummary,
  computeAttendanceTotal,
  computeBudgetVariance,
  computeFinanceSummary,
  computeNextPledgeState,
  computePledgeSummary,
  formatGHS,
  generateMemberCode,
  generateReceiptNo,
} from './phase34Utils';
import {
  validateAttendanceForm,
  validateMemberForm,
  validateTransactionForm,
} from './phase34Validation';
import { canApproveFinanceEntry, canViewFinance } from './rbac';
import type { AttendanceSession, Budget, FinanceTransaction, Pledge, UserProfile } from '../types/chms';

test('formatGHS formats positive and zero Ghana Cedi amounts consistently', () => {
  assert.equal(formatGHS(1250.5), 'GH₵ 1,250.50');
  assert.equal(formatGHS(0), 'GH₵ 0.00');
});

test('code generators produce uppercase GLC identifiers', () => {
  assert.equal(generateMemberCode(2026, 'ab12cd'), 'GLC-M-2026-AB12');
  assert.equal(generateReceiptNo(2026, 'xy9z12'), 'GLC-TXN-2026-XY9Z1');
});

test('computeAttendanceTotal and computeAttendanceSummary sum counts safely', () => {
  assert.equal(computeAttendanceTotal(20, 35, 12, 4), 71);
  assert.equal(computeAttendanceTotal(-5, 10, 0, 2), 12);

  const sessions = [
    { totalCount: 100, visitorsCount: 8 },
    { totalCount: 120, visitorsCount: 12 },
  ] as AttendanceSession[];

  const summary = computeAttendanceSummary(sessions);
  assert.equal(summary.totalSessions, 2);
  assert.equal(summary.totalAttendance, 220);
  assert.equal(summary.totalVisitors, 20);
  assert.equal(summary.averageAttendance, 110);
});

test('computeFinanceSummary isolates approved vs pending and ignores rejected/voided', () => {
  const txns = [
    { type: 'income', category: 'tithe', amountGHS: 500, status: 'approved' },
    { type: 'income', category: 'offering', amountGHS: 250.25, status: 'approved' },
    { type: 'income', category: 'donation', amountGHS: 300, status: 'pending' },
    { type: 'expenditure', category: 'utilities', amountGHS: 150.25, status: 'approved' },
    { type: 'expenditure', category: 'welfare', amountGHS: 999, status: 'voided' },
    { type: 'income', category: 'offering', amountGHS: 400, status: 'rejected' },
  ] as FinanceTransaction[];

  const summary = computeFinanceSummary(txns);
  assert.equal(summary.approvedIncome, 750.25);
  assert.equal(summary.approvedExpenditure, 150.25);
  assert.equal(summary.netBalance, 600);
  assert.equal(summary.approvedTithes, 500);
  assert.equal(summary.approvedOfferings, 250.25);
  assert.equal(summary.titheCount, 1);
  assert.equal(summary.offeringCount, 1);
  assert.equal(summary.tithesAndOfferings, 750.25);
  assert.equal(summary.pendingIncome, 300);
  assert.equal(summary.pendingCount, 1);
});

test('computeNextPledgeState transitions active -> partially_paid -> fulfilled', () => {
  const partial = computeNextPledgeState(1000, 0, 400);
  assert.equal(partial.paidAmountGHS, 400);
  assert.equal(partial.remainingGHS, 600);
  assert.equal(partial.status, 'partially_paid');

  const fulfilled = computeNextPledgeState(1000, 400, 600);
  assert.equal(fulfilled.paidAmountGHS, 1000);
  assert.equal(fulfilled.remainingGHS, 0);
  assert.equal(fulfilled.status, 'fulfilled');
});

test('computeBudgetVariance and computePledgeSummary compute accurate GH₵ metrics', () => {
  const budgets = [
    { category: 'utilities', allocatedAmountGHS: 1000 },
  ] as Budget[];
  const txns = [
    { type: 'expenditure', category: 'utilities', amountGHS: 350, status: 'approved' },
    { type: 'expenditure', category: 'utilities', amountGHS: 200, status: 'pending' },
  ] as FinanceTransaction[];

  const variance = computeBudgetVariance(budgets, txns);
  assert.equal(variance.length, 1);
  assert.equal(variance[0].actual, 350);
  assert.equal(variance[0].remaining, 650);
  assert.equal(variance[0].pct, 35);

  const pledges = [
    { pledgedAmountGHS: 500, paidAmountGHS: 500, status: 'fulfilled' },
    { pledgedAmountGHS: 1000, paidAmountGHS: 250, status: 'partially_paid' },
    { pledgedAmountGHS: 300, paidAmountGHS: 0, status: 'cancelled' },
  ] as Pledge[];

  const pSum = computePledgeSummary(pledges);
  assert.equal(pSum.totalPledged, 1500);
  assert.equal(pSum.totalPaid, 750);
  assert.equal(pSum.outstanding, 750);
  assert.equal(pSum.fulfilledCount, 1);
});

test('RBAC enforces segregation of duties for non-HQ finance approvers', () => {
  const finSec = {
    uid: 'u-treas',
    role: 'financial_secretary',
    accountStatus: 'active',
    branchIds: ['duase'],
    canView: true,
    canCreate: true,
    canEdit: true,
    canApprove: true,
    canExport: true,
    canArchive: false,
  } as UserProfile;

  assert.equal(canViewFinance(finSec), true);
  assert.equal(canApproveFinanceEntry(finSec, 'u-treas'), false);
  assert.equal(canApproveFinanceEntry(finSec, 'u-other'), true);

  const member: UserProfile = {
    ...finSec,
    uid: 'u-mem',
    role: 'general_member',
    canView: false,
    canApprove: false,
  };
  assert.equal(canViewFinance(member), false);
});

test('validators catch invalid member, attendance, and transaction entries', () => {
  assert.ok(
    validateMemberForm({
      branchId: 'duase',
      firstName: 'A',
      lastName: 'Mensah',
      gender: 'male',
      phone: 'bad',
      email: 'not-an-email',
      dateOfBirth: '',
      address: '',
      occupation: '',
      familyGroup: '',
      emergencyContact: '',
      joinDate: '',
      status: 'active',
      notes: '',
    }).firstName
  );

  assert.ok(
    validateAttendanceForm({
      branchId: 'knust',
      title: 'Sunday Service',
      serviceType: 'sunday_service',
      sessionDate: '2026-12-29',
      menCount: '-3',
      womenCount: '10',
      childrenCount: '4',
      visitorsCount: '2',
      notes: '',
    }).menCount
  );

  assert.ok(
    validateTransactionForm({
      branchId: 'duase',
      type: 'income',
      category: 'tithe',
      amountGHS: '0',
      paymentMethod: 'cash',
      transactionDate: '2026-12-29',
      donorOrPayee: '',
      reference: '',
      description: 'Sunday tithe',
    }).amountGHS
  );
});
