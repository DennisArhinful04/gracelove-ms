import { auth } from '../lib/firebase';
import type { MemberGrowthProfile } from '../lib/growthPipelineUtils';
import type { DepartmentReport, FollowUpLog } from '../types/chms';

async function authedJsonFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    throw new Error('Authentication session expired. Please sign in again.');
  }

  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(url, { ...options, headers });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed with status ${resp.status}`);
  }
  return data;
}

export async function fetchDepartmentReports(filters?: {
  branchId?: string;
  departmentId?: string;
  monthYear?: string;
}): Promise<DepartmentReport[]> {
  const sp = new URLSearchParams();
  if (filters?.branchId) sp.set('branchId', filters.branchId);
  if (filters?.departmentId) sp.set('departmentId', filters.departmentId);
  if (filters?.monthYear) sp.set('monthYear', filters.monthYear);
  const qs = sp.toString();
  const res = await authedJsonFetch<{ ok: boolean; reports?: DepartmentReport[] }>(
    `/api/departments/reports${qs ? `?${qs}` : ''}`
  );
  return Array.isArray(res.reports) ? res.reports : [];
}

export async function saveDepartmentReport(payload: {
  branchId: string;
  departmentId: string;
  monthYear: string;
  activitiesText: string;
  attendanceSummaryText: string;
  evangelismSummaryText: string;
  financialSummaryText: string;
  challengesText: string;
  nextMonthPlansText: string;
  status: 'DRAFT' | 'SUBMITTED' | 'REVIEWED';
  reviewRemarks?: string;
}): Promise<DepartmentReport> {
  const res = await authedJsonFetch<{ ok: boolean; report: DepartmentReport }>(
    '/api/departments/reports',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.report;
}

export async function fetchMembersGrowthProfiles(branchId?: string): Promise<MemberGrowthProfile[]> {
  const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const res = await authedJsonFetch<{ ok: boolean; profiles?: MemberGrowthProfile[] }>(
    `/api/members/growth${qs}`
  );
  return Array.isArray(res.profiles) ? res.profiles : [];
}

export async function saveMemberGrowthProfile(
  memberId: string,
  payload: Partial<MemberGrowthProfile> & {
    branchId: string;
    memberCode?: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    email?: string;
  }
): Promise<MemberGrowthProfile> {
  const res = await authedJsonFetch<{ ok: boolean; profile: MemberGrowthProfile }>(
    `/api/members/${encodeURIComponent(memberId)}/growth`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  return res.profile;
}

export async function fetchMemberFollowUpLogs(filters?: {
  branchId?: string;
  memberId?: string;
}): Promise<FollowUpLog[]> {
  const sp = new URLSearchParams();
  if (filters?.branchId) sp.set('branchId', filters.branchId);
  if (filters?.memberId) sp.set('memberId', filters.memberId);
  const qs = sp.toString();
  const res = await authedJsonFetch<{ ok: boolean; logs?: FollowUpLog[] }>(
    `/api/members/followup-logs${qs ? `?${qs}` : ''}`
  );
  return Array.isArray(res.logs) ? res.logs : [];
}

export async function createMemberFollowUpLog(
  memberId: string,
  payload: {
    branchId: string;
    contactDate: string;
    channel: 'CALL' | 'WHATSAPP' | 'VISIT' | 'EMAIL';
    outcome: 'REACHED_POSITIVE' | 'NEEDS_PRAYER' | 'PROMISED_TO_COME' | 'NO_ANSWER' | 'RELOCATED';
    notes: string;
    nextActionDate?: string;
  }
): Promise<FollowUpLog> {
  const res = await authedJsonFetch<{ ok: boolean; log: FollowUpLog }>(
    `/api/members/${encodeURIComponent(memberId)}/followup-logs`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.log;
}
