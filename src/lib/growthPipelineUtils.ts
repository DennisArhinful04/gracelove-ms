import { SPIRITUAL_PIPELINE_STAGES } from '../types/chms';

export type EntryCategory = 'VISITOR' | 'NEW_CONVERT' | 'REGULAR_MEMBER';
export type MembershipStage = 'VISITOR' | 'NEW_CONVERT' | 'REGULAR_MEMBER' | 'WORKER' | 'LEADER';
export type TitheCommitmentStatus = 'CONSISTENT' | 'IRREGULAR' | 'NO_RECORD';
export type SpiritualStageStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
export type FollowUpLogChannel = 'CALL' | 'WHATSAPP' | 'VISIT' | 'EMAIL';
export type FollowUpLogOutcome =
  | 'REACHED_POSITIVE'
  | 'NEEDS_PRAYER'
  | 'PROMISED_TO_COME'
  | 'NO_ANSWER'
  | 'RELOCATED';

export interface SpiritualStageProgress {
  status: SpiritualStageStatus;
  completedDate?: string;
  notes?: string;
}

export type SpiritualPipelineMap = Record<string, SpiritualStageProgress>;

export interface MemberGrowthProfile {
  memberId: string;
  memberCode: string;
  branchId: string;
  entryCategory: EntryCategory;
  conversionDate: string;
  invitedByMemberId: string;
  invitedByName: string;
  assignedOfficerId: string;
  discipleshipCount: number;
  membershipStage: MembershipStage;
  titheCommitmentStatus?: TitheCommitmentStatus;
  workerEvaluationScore: number;
  workerEvaluationNotes: string;
  trainingSessionsCount: number;
  spiritualPipeline: SpiritualPipelineMap;
  updatedAt?: string;
}

export const ENTRY_CATEGORY_LABELS: Record<EntryCategory, string> = {
  VISITOR: 'Visitor',
  NEW_CONVERT: 'New Convert',
  REGULAR_MEMBER: 'Regular Member',
};

export const MEMBERSHIP_STAGE_LABELS: Record<MembershipStage, string> = {
  VISITOR: 'Visitor',
  NEW_CONVERT: 'New Convert',
  REGULAR_MEMBER: 'Regular Member',
  WORKER: 'Church Worker',
  LEADER: 'Department / Ministry Leader',
};

export const TITHE_COMMITMENT_LABELS: Record<TitheCommitmentStatus, string> = {
  CONSISTENT: 'Consistent Tithe',
  IRREGULAR: 'Irregular Tithe',
  NO_RECORD: 'No Record Yet',
};

export const FOLLOWUP_CHANNEL_LABELS: Record<FollowUpLogChannel, string> = {
  CALL: 'Phone Call',
  WHATSAPP: 'WhatsApp',
  VISIT: 'Home Visit',
  EMAIL: 'Email',
};

export const FOLLOWUP_OUTCOME_LABELS: Record<FollowUpLogOutcome, string> = {
  REACHED_POSITIVE: 'Reached — Positive Response',
  NEEDS_PRAYER: 'Needs Pastoral Prayer / Care',
  PROMISED_TO_COME: 'Promised to Attend Next Service',
  NO_ANSWER: 'No Answer / Follow Up Again',
  RELOCATED: 'Relocated / Travelling',
};

const VALID_STAGE_IDS = new Set<string>(SPIRITUAL_PIPELINE_STAGES.map((s) => s.id));
const VALID_STAGE_STATUSES = new Set<SpiritualStageStatus>([
  'NOT_STARTED',
  'IN_PROGRESS',
  'COMPLETED',
]);

export function createEmptySpiritualPipeline(): SpiritualPipelineMap {
  const map: SpiritualPipelineMap = {};
  for (const stage of SPIRITUAL_PIPELINE_STAGES) {
    map[stage.id] = { status: 'NOT_STARTED', completedDate: '', notes: '' };
  }
  return map;
}

export function normalizeSpiritualPipeline(raw: unknown): SpiritualPipelineMap {
  const base = createEmptySpiritualPipeline();
  if (!raw) return base;

  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return base;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return base;
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return base;
  }

  const record = parsed as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (!VALID_STAGE_IDS.has(key) || !value || typeof value !== 'object') continue;
    const item = value as Record<string, unknown>;
    const statusRaw = String(item.status || 'NOT_STARTED').toUpperCase() as SpiritualStageStatus;
    const status = VALID_STAGE_STATUSES.has(statusRaw) ? statusRaw : 'NOT_STARTED';
    const completedDate =
      typeof item.completedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.completedDate.trim())
        ? item.completedDate.trim()
        : '';
    const notes = typeof item.notes === 'string' ? item.notes.trim().slice(0, 300) : '';
    base[key] = {
      status,
      completedDate: status === 'COMPLETED' ? completedDate : '',
      notes,
    };
  }
  return base;
}

export function computePipelineProgress(pipeline: SpiritualPipelineMap): {
  completedCount: number;
  inProgressCount: number;
  totalStages: number;
  percentage: number;
} {
  const totalStages = SPIRITUAL_PIPELINE_STAGES.length;
  let completedCount = 0;
  let inProgressCount = 0;

  for (const stage of SPIRITUAL_PIPELINE_STAGES) {
    const st = pipeline[stage.id]?.status;
    if (st === 'COMPLETED') completedCount += 1;
    else if (st === 'IN_PROGRESS') inProgressCount += 1;
  }

  const percentage = totalStages > 0 ? Math.round((completedCount / totalStages) * 100) : 0;
  return {
    completedCount,
    inProgressCount,
    totalStages,
    percentage,
  };
}

export type PipelineStatusBucket =
  | 'IN_PROGRESS'
  | 'COMPLETED_ALL'
  | 'AWAITING_FOLLOW_UP'
  | 'NEEDS_ATTENTION';

export const PIPELINE_STATUS_BUCKET_LABELS: Record<PipelineStatusBucket, string> = {
  IN_PROGRESS: 'In Progress',
  COMPLETED_ALL: 'Completed All',
  AWAITING_FOLLOW_UP: 'Awaiting Follow-Up',
  NEEDS_ATTENTION: 'Needs Attention',
};

/**
 * Returns the first stage in order that is not yet COMPLETED (prioritizing IN_PROGRESS if present).
 */
export function getNextRequiredStage(pipeline: SpiritualPipelineMap): {
  id: string;
  label: string;
  index: number;
  status: SpiritualStageStatus;
} | null {
  let firstNotStarted: { id: string; label: string; index: number; status: SpiritualStageStatus } | null = null;
  for (let i = 0; i < SPIRITUAL_PIPELINE_STAGES.length; i++) {
    const stage = SPIRITUAL_PIPELINE_STAGES[i];
    const st = pipeline[stage.id]?.status || 'NOT_STARTED';
    if (st === 'IN_PROGRESS') {
      return { id: stage.id, label: stage.label, index: i, status: st };
    }
    if (st === 'NOT_STARTED' && !firstNotStarted) {
      firstNotStarted = { id: stage.id, label: stage.label, index: i, status: st };
    }
  }
  return firstNotStarted;
}

/**
 * Derives a high-level pastoral attention bucket for filtering the Spiritual Development Pipeline.
 */
export function getMemberPipelineCategory(
  pipeline: SpiritualPipelineMap,
  followUpCount: number,
  workerEvaluationScore?: number
): PipelineStatusBucket {
  const { completedCount, inProgressCount, totalStages } = computePipelineProgress(pipeline);
  if (completedCount >= totalStages && totalStages > 0) {
    return 'COMPLETED_ALL';
  }
  if (typeof workerEvaluationScore === 'number' && workerEvaluationScore <= 2) {
    return 'NEEDS_ATTENTION';
  }
  if (completedCount === 0 && inProgressCount === 0) {
    return followUpCount === 0 ? 'NEEDS_ATTENTION' : 'AWAITING_FOLLOW_UP';
  }
  if (inProgressCount > 0) {
    return 'IN_PROGRESS';
  }
  return followUpCount === 0 ? 'AWAITING_FOLLOW_UP' : 'IN_PROGRESS';
}

export function getNextActionLabel(
  pipeline: SpiritualPipelineMap,
  followUpCount: number
): string {
  const next = getNextRequiredStage(pipeline);
  if (!next) {
    return 'All 7 stages completed — affirm & mentor';
  }
  if (next.status === 'IN_PROGRESS') {
    return `Complete ${next.label}`;
  }
  if (followUpCount === 0 && next.index === 0) {
    return `Schedule outreach & enroll in ${next.label}`;
  }
  return `Start ${next.label}`;
}

export function clampWorkerEvaluationScore(score: unknown): number {
  const n = Number(score);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, Math.min(5, Math.round(n)));
}

export function sanitizeCountInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1000, Math.round(n));
}

export function normalizeEntryCategory(val: unknown): EntryCategory {
  const upper = String(val || '').trim().toUpperCase();
  if (upper === 'VISITOR' || upper === 'NEW_CONVERT' || upper === 'REGULAR_MEMBER') {
    return upper;
  }
  return 'REGULAR_MEMBER';
}

export function normalizeMembershipStage(val: unknown): MembershipStage {
  const upper = String(val || '').trim().toUpperCase();
  if (
    upper === 'VISITOR' ||
    upper === 'NEW_CONVERT' ||
    upper === 'REGULAR_MEMBER' ||
    upper === 'WORKER' ||
    upper === 'LEADER'
  ) {
    return upper;
  }
  return 'REGULAR_MEMBER';
}

export function normalizeTitheCommitmentStatus(val: unknown): TitheCommitmentStatus {
  const upper = String(val || '').trim().toUpperCase();
  if (upper === 'CONSISTENT' || upper === 'IRREGULAR' || upper === 'NO_RECORD') {
    return upper;
  }
  return 'NO_RECORD';
}

export function canViewMemberFinancialCommitment(role: string | null | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'head_pastor' ||
    role === 'branch_pastor' ||
    role === 'financial_secretary'
  );
}

export function canEditMemberGrowthAccess(role: string | null | undefined): {
  canEditGrowth: boolean;
  canEditTitheCommitment: boolean;
  canReviewDepartmentReport: boolean;
} {
  return {
    canEditGrowth:
      role === 'super_admin' ||
      role === 'head_pastor' ||
      role === 'branch_pastor' ||
      role === 'general_secretary' ||
      role === 'department_head',
    canEditTitheCommitment: role === 'super_admin' || role === 'branch_pastor',
    canReviewDepartmentReport:
      role === 'super_admin' ||
      role === 'head_pastor' ||
      role === 'branch_pastor' ||
      role === 'general_secretary',
  };
}

export function validateDepartmentReportInput(input: {
  branchId?: string;
  departmentId?: string;
  monthYear?: string;
  activitiesText?: string;
  attendanceSummaryText?: string;
  evangelismSummaryText?: string;
  financialSummaryText?: string;
  challengesText?: string;
  nextMonthPlansText?: string;
  status?: string;
}): { valid: boolean; error?: string; normalizedStatus: 'DRAFT' | 'SUBMITTED' | 'REVIEWED' } {
  const branchId = String(input.branchId || '').trim();
  const departmentId = String(input.departmentId || '').trim();
  const monthYear = String(input.monthYear || '').trim();
  const rawStatus = String(input.status || 'DRAFT').trim().toUpperCase();

  if (!branchId || !departmentId) {
    return { valid: false, error: 'Branch and department are required.', normalizedStatus: 'DRAFT' };
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthYear)) {
    return {
      valid: false,
      error: 'Reporting month must follow YYYY-MM format (e.g. 2026-12).',
      normalizedStatus: 'DRAFT',
    };
  }
  if (!['DRAFT', 'SUBMITTED', 'REVIEWED'].includes(rawStatus)) {
    return { valid: false, error: 'Invalid report status.', normalizedStatus: 'DRAFT' };
  }

  const normalizedStatus = rawStatus as 'DRAFT' | 'SUBMITTED' | 'REVIEWED';
  const activities = String(input.activitiesText || '').trim();
  const attendance = String(input.attendanceSummaryText || '').trim();

  if (normalizedStatus !== 'DRAFT' && !activities && !attendance) {
    return {
      valid: false,
      error: 'Provide at least Ministry Activities or Attendance Summary before submitting.',
      normalizedStatus,
    };
  }

  return { valid: true, normalizedStatus };
}
