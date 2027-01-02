import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, Edit3, FileText, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  canEditMemberGrowthAccess,
  validateDepartmentReportInput,
} from '../../lib/growthPipelineUtils';
import { canAccessDepartment, canExportData } from '../../lib/rbac';
import { downloadCsv } from '../../lib/utils';
import { fetchDepartmentReports, saveDepartmentReport } from '../../services/growthService';
import type {
  Branch,
  Department,
  DepartmentReport,
  DepartmentReportStatus,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface DepartmentReportsPanelProps {
  profile: UserProfile;
  branches: Branch[];
  departments: Department[];
  selectedBranchId: string;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B]';
const textareaClass =
  'w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B]';

export function DepartmentReportsPanel({
  profile,
  branches,
  departments,
  selectedBranchId,
}: DepartmentReportsPanelProps) {
  const [reports, setReports] = useState<DepartmentReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DepartmentReportStatus>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');

  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const access = canEditMemberGrowthAccess(profile.role);
  const allowExport = canExportData(profile);

  const accessibleDepartments = useMemo(
    () =>
      departments.filter((d) => {
        if (selectedBranchId !== ALL_BRANCHES_ID && d.branchId !== selectedBranchId) return false;
        return canAccessDepartment(profile, d.id);
      }),
    [departments, selectedBranchId, profile]
  );

  const defaultDept = accessibleDepartments[0];
  const [formState, setFormState] = useState<{
    branchId: string;
    departmentId: string;
    monthYear: string;
    activitiesText: string;
    attendanceSummaryText: string;
    evangelismSummaryText: string;
    financialSummaryText: string;
    challengesText: string;
    nextMonthPlansText: string;
    status: DepartmentReportStatus;
    reviewRemarks: string;
  }>({
    branchId: defaultDept?.branchId || branches[0]?.branchId || '',
    departmentId: defaultDept?.id || '',
    monthYear: new Date().toISOString().slice(0, 7),
    activitiesText: '',
    attendanceSummaryText: '',
    evangelismSummaryText: '',
    financialSummaryText: '',
    challengesText: '',
    nextMonthPlansText: '',
    status: 'DRAFT',
    reviewRemarks: '',
  });

  const loadReports = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchDepartmentReports({
        branchId: selectedBranchId,
        monthYear: monthFilter || undefined,
      });
      setReports(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load departmental monthly reports.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId, monthFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;
  const deptName = (id: string) => departments.find((d) => d.id === id)?.name || id;

  const filteredReports = useMemo(
    () =>
      reports.filter((r) => {
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        if (departmentFilter !== 'ALL' && r.departmentId !== departmentFilter) return false;
        return true;
      }),
    [reports, statusFilter, departmentFilter]
  );

  const openCreateModal = () => {
    const first = accessibleDepartments[0];
    setFormState({
      branchId:
        first?.branchId ||
        (selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || ''),
      departmentId: first?.id || '',
      monthYear: monthFilter || new Date().toISOString().slice(0, 7),
      activitiesText: '',
      attendanceSummaryText: '',
      evangelismSummaryText: '',
      financialSummaryText: '',
      challengesText: '',
      nextMonthPlansText: '',
      status: 'DRAFT',
      reviewRemarks: '',
    });
    setEditorOpen(true);
  };

  const openEditModal = (r: DepartmentReport) => {
    setFormState({
      branchId: r.branchId,
      departmentId: r.departmentId,
      monthYear: r.monthYear,
      activitiesText: r.activitiesText || '',
      attendanceSummaryText: r.attendanceSummaryText || '',
      evangelismSummaryText: r.evangelismSummaryText || '',
      financialSummaryText: r.financialSummaryText || '',
      challengesText: r.challengesText || '',
      nextMonthPlansText: r.nextMonthPlansText || '',
      status: r.status || 'DRAFT',
      reviewRemarks: r.reviewRemarks || '',
    });
    setEditorOpen(true);
  };

  const handleSubmit = async (e: FormEvent, overrideStatus?: DepartmentReportStatus) => {
    e.preventDefault();
    const targetStatus = overrideStatus || formState.status;
    const validation = validateDepartmentReportInput({
      ...formState,
      status: targetStatus,
    });
    if (!validation.valid) {
      toast.error(validation.error || 'Please check the monthly report fields.');
      return;
    }

    setSaving(true);
    try {
      await saveDepartmentReport({
        ...formState,
        status: validation.normalizedStatus,
      });
      toast.success(
        validation.normalizedStatus === 'REVIEWED'
          ? 'Monthly report marked as Reviewed.'
          : validation.normalizedStatus === 'SUBMITTED'
            ? 'Departmental monthly report submitted for review.'
            : 'Monthly report saved as draft.'
      );
      setEditorOpen(false);
      await loadReports();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save departmental report.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `gracelove-department-reports-${monthFilter || 'all'}.csv`,
      [
        'Month',
        'Branch',
        'Department',
        'Status',
        'Activities',
        'Attendance Summary',
        'Evangelism Summary',
        'Financial Summary',
        'Challenges',
        'Next Month Plans',
        'Submitted By',
        'Review Remarks',
        'Reviewed By',
      ],
      filteredReports.map((r) => [
        r.monthYear,
        branchName(r.branchId),
        deptName(r.departmentId),
        r.status,
        r.activitiesText,
        r.attendanceSummaryText,
        r.evangelismSummaryText,
        r.financialSummaryText,
        r.challengesText,
        r.nextMonthPlansText,
        r.submittedByName || '',
        r.reviewRemarks || '',
        r.reviewedByName || '',
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="glc-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] max-w-full">
            {(['ALL', 'DRAFT', 'SUBMITTED', 'REVIEWED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] shadow-xs'
                    : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                }`}
              >
                {st === 'ALL' ? 'All Statuses' : st === 'DRAFT' ? 'Draft' : st === 'SUBMITTED' ? 'Submitted' : 'Reviewed'}
              </button>
            ))}
          </div>

          <input
            type="month"
            aria-label="Filter by month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25"
          />

          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25"
          >
            <option value="ALL">All Departments</option>
            {accessibleDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {allowExport && filteredReports.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          )}
          {accessibleDepartments.length > 0 && (
            <Button size="sm" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              New Monthly Report
            </Button>
          )}
        </div>
      </div>

      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-11 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : loadError ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]">{loadError}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void loadReports()}>
              Retry
            </Button>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
            <h3 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No departmental monthly reports yet</h3>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
              Department heads can submit monthly activities, attendance, evangelism, and next-month plans for pastoral review.
            </p>
            {accessibleDepartments.length > 0 && (
              <Button size="sm" className="mt-4" onClick={openCreateModal}>
                <Plus className="h-3.5 w-3.5" />
                Submit First Monthly Report
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5">Month</th>
                  <th className="px-4 py-3.5">Department</th>
                  <th className="px-4 py-3.5">Branch</th>
                  <th className="px-4 py-3.5">Submitted By</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {filteredReports.map((r) => (
                  <tr key={r.reportId} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums whitespace-nowrap">
                      {r.monthYear}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                      {deptName(r.departmentId)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                      {branchName(r.branchId)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                      {r.submittedByName || 'Department Desk'}
                      {r.reviewedByName ? ` · Reviewed by ${r.reviewedByName}` : ''}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          r.status === 'REVIEWED'
                            ? 'text-[#06602B] dark:text-[#5EE094]'
                            : r.status === 'SUBMITTED'
                              ? 'text-[#8A6100] dark:text-[#FEBF29]'
                              : 'text-[#64748B] dark:text-[#9BB0A3]'
                        }
                      >
                        {r.status === 'REVIEWED'
                          ? 'Reviewed'
                          : r.status === 'SUBMITTED'
                            ? 'Submitted'
                            : 'Draft'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <Button variant="ghost" size="sm" onClick={() => openEditModal(r)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        {access.canReviewDepartmentReport ? 'Open / Review' : 'Edit'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title="Departmental Monthly Report"
        description="Record ministry activities, attendance trends, soul-winning impact, and upcoming plans."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="outline"
              disabled={saving}
              onClick={(e) => void handleSubmit(e, 'DRAFT')}
            >
              Save Draft
            </Button>
            <Button
              disabled={saving}
              onClick={(e) => void handleSubmit(e, 'SUBMITTED')}
            >
              {saving ? 'Saving…' : 'Submit Report'}
            </Button>
            {access.canReviewDepartmentReport && (
              <Button
                disabled={saving}
                onClick={(e) => void handleSubmit(e, 'REVIEWED')}
              >
                <CheckCircle2 className="h-4 w-4" />
                Mark Reviewed
              </Button>
            )}
          </>
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Department *</label>
              <select
                value={formState.departmentId}
                onChange={(e) => {
                  const dept = accessibleDepartments.find((d) => d.id === e.target.value);
                  setFormState((p) => ({
                    ...p,
                    departmentId: e.target.value,
                    branchId: dept?.branchId || p.branchId,
                  }));
                }}
                className={inputClass}
              >
                {accessibleDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({branchName(d.branchId)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Reporting Month *</label>
              <input
                type="month"
                value={formState.monthYear}
                onChange={(e) => setFormState((p) => ({ ...p, monthYear: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch</label>
              <input
                type="text"
                readOnly
                value={branchName(formState.branchId)}
                className={`${inputClass} bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3]`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Ministry Activities & Services Held *
              </label>
              <textarea
                rows={3}
                value={formState.activitiesText}
                onChange={(e) => setFormState((p) => ({ ...p, activitiesText: e.target.value }))}
                placeholder="Rehearsals, outreach programs, mid-week trainings..."
                className={textareaClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Attendance & Punctuality Summary *
              </label>
              <textarea
                rows={3}
                value={formState.attendanceSummaryText}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, attendanceSummaryText: e.target.value }))
                }
                placeholder="Average turnout, active workers, excused absences..."
                className={textareaClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Evangelism & Soul-Winning Impact
              </label>
              <textarea
                rows={2}
                value={formState.evangelismSummaryText}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, evangelismSummaryText: e.target.value }))
                }
                placeholder="Souls won, visitors retained, new converts..."
                className={textareaClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Departmental Financial / Welfare Summary
              </label>
              <textarea
                rows={2}
                value={formState.financialSummaryText}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, financialSummaryText: e.target.value }))
                }
                placeholder="Dues, welfare support, equipment needs..."
                className={textareaClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Key Challenges / Prayer Requests
              </label>
              <textarea
                rows={2}
                value={formState.challengesText}
                onChange={(e) => setFormState((p) => ({ ...p, challengesText: e.target.value }))}
                className={textareaClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Plans for Next Month
              </label>
              <textarea
                rows={2}
                value={formState.nextMonthPlansText}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, nextMonthPlansText: e.target.value }))
                }
                className={textareaClass}
              />
            </div>
          </div>

          {(access.canReviewDepartmentReport || formState.reviewRemarks) && (
            <div className="pt-2 border-t border-[#E2E8E2] dark:border-[#20372A]">
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Pastoral / Secretariat Review Remarks
              </label>
              <textarea
                rows={2}
                disabled={!access.canReviewDepartmentReport}
                value={formState.reviewRemarks}
                onChange={(e) => setFormState((p) => ({ ...p, reviewRemarks: e.target.value }))}
                placeholder="Feedback from Branch Pastor, General Secretary, or Head Pastor..."
                className={textareaClass}
              />
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
