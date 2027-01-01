import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canEditMemberGrowthAccess,
  canViewMemberFinancialCommitment,
  clampWorkerEvaluationScore,
  computePipelineProgress,
  createEmptySpiritualPipeline,
  getMemberPipelineCategory,
  getNextActionLabel,
  getNextRequiredStage,
  normalizeSpiritualPipeline,
  validateDepartmentReportInput,
} from './growthPipelineUtils';

test('normalizeSpiritualPipeline validates stage keys, status values, and clears date unless completed', () => {
  const normalized = normalizeSpiritualPipeline({
    new_converts_classes: {
      status: 'COMPLETED',
      completedDate: '2026-11-12',
      notes: 'Completed foundational lessons',
    },
    water_baptism: {
      status: 'IN_PROGRESS',
      completedDate: '2026-11-15',
      notes: 'Scheduled for next baptism service',
    },
    unknown_injected_stage: {
      status: 'COMPLETED',
      completedDate: '2026-01-01',
    },
  });

  assert.equal(normalized.new_converts_classes.status, 'COMPLETED');
  assert.equal(normalized.new_converts_classes.completedDate, '2026-11-12');
  assert.equal(normalized.water_baptism.status, 'IN_PROGRESS');
  assert.equal(normalized.water_baptism.completedDate, '');
  assert.equal('unknown_injected_stage' in normalized, false);

  const progress = computePipelineProgress(normalized);
  assert.equal(progress.completedCount, 1);
  assert.equal(progress.inProgressCount, 1);
  assert.equal(progress.totalStages, 7);
  assert.equal(progress.percentage, 14);
});

test('clampWorkerEvaluationScore enforces integer 1..5 bounds', () => {
  assert.equal(clampWorkerEvaluationScore(0), 1);
  assert.equal(clampWorkerEvaluationScore(-3), 1);
  assert.equal(clampWorkerEvaluationScore(3.6), 4);
  assert.equal(clampWorkerEvaluationScore(99), 5);
  assert.equal(clampWorkerEvaluationScore('invalid'), 5);
});

test('role guards restrict tithe commitment visibility and report review cleanly', () => {
  assert.equal(canViewMemberFinancialCommitment('super_admin'), true);
  assert.equal(canViewMemberFinancialCommitment('branch_pastor'), true);
  assert.equal(canViewMemberFinancialCommitment('financial_secretary'), true);
  assert.equal(canViewMemberFinancialCommitment('general_secretary'), false);
  assert.equal(canViewMemberFinancialCommitment('department_head'), false);

  const deptHeadAccess = canEditMemberGrowthAccess('department_head');
  assert.equal(deptHeadAccess.canEditGrowth, true);
  assert.equal(deptHeadAccess.canEditTitheCommitment, false);
  assert.equal(deptHeadAccess.canReviewDepartmentReport, false);

  const pastorAccess = canEditMemberGrowthAccess('branch_pastor');
  assert.equal(pastorAccess.canEditGrowth, true);
  assert.equal(pastorAccess.canEditTitheCommitment, true);
  assert.equal(pastorAccess.canReviewDepartmentReport, true);
});

test('validateDepartmentReportInput enforces YYYY-MM and narrative requirements on submission', () => {
  assert.equal(
    validateDepartmentReportInput({
      branchId: 'duase',
      departmentId: 'dept-1',
      monthYear: '2026-13',
      status: 'DRAFT',
    }).valid,
    false
  );

  assert.equal(
    validateDepartmentReportInput({
      branchId: 'duase',
      departmentId: 'dept-1',
      monthYear: '2026-12',
      activitiesText: '',
      attendanceSummaryText: '',
      status: 'SUBMITTED',
    }).valid,
    false
  );

  assert.equal(
    validateDepartmentReportInput({
      branchId: 'duase',
      departmentId: 'dept-1',
      monthYear: '2026-12',
      activitiesText: '',
      attendanceSummaryText: '',
      status: 'DRAFT',
    }).valid,
    true
  );

  assert.equal(
    validateDepartmentReportInput({
      branchId: 'duase',
      departmentId: 'dept-1',
      monthYear: '2026-12',
      activitiesText: 'Youth evangelism outreach across Duase.',
      status: 'SUBMITTED',
    }).valid,
    true
  );
});

test('getNextRequiredStage, getMemberPipelineCategory, and getNextActionLabel derive clear guidance', () => {
  const empty = createEmptySpiritualPipeline();
  assert.equal(getNextRequiredStage(empty)?.id, 'new_converts_classes');
  assert.equal(getMemberPipelineCategory(empty, 0, 5), 'NEEDS_ATTENTION');
  assert.equal(getMemberPipelineCategory(empty, 2, 5), 'AWAITING_FOLLOW_UP');
  assert.match(getNextActionLabel(empty, 0), /Schedule outreach/);

  const active = normalizeSpiritualPipeline({
    new_converts_classes: { status: 'COMPLETED', completedDate: '2026-01-10' },
    water_baptism: { status: 'IN_PROGRESS' },
  });
  assert.equal(getNextRequiredStage(active)?.id, 'water_baptism');
  assert.equal(getMemberPipelineCategory(active, 1, 4), 'IN_PROGRESS');
  assert.equal(getMemberPipelineCategory(active, 1, 2), 'NEEDS_ATTENTION');
  assert.equal(getNextActionLabel(active, 1), 'Complete Water Baptism');

  const completedAll = normalizeSpiritualPipeline({
    new_converts_classes: { status: 'COMPLETED', completedDate: '2026-01-01' },
    membership_orientation: { status: 'COMPLETED', completedDate: '2026-01-02' },
    water_baptism: { status: 'COMPLETED', completedDate: '2026-01-03' },
    discipleship: { status: 'COMPLETED', completedDate: '2026-01-04' },
    workers_training: { status: 'COMPLETED', completedDate: '2026-01-05' },
    leadership_development: { status: 'COMPLETED', completedDate: '2026-01-06' },
    ministry_placement: { status: 'COMPLETED', completedDate: '2026-01-07' },
  });
  assert.equal(getNextRequiredStage(completedAll), null);
  assert.equal(getMemberPipelineCategory(completedAll, 0, 5), 'COMPLETED_ALL');
  assert.match(getNextActionLabel(completedAll, 0), /All 7 stages completed/);
});
