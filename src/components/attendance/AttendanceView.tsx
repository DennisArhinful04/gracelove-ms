import { useMemo, useState, type FormEvent } from 'react';
import { ClipboardCheck, Download, Plus, Search, UserCheck } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  computeAttendanceSummary,
  computeAttendanceTotal,
  SERVICE_TYPE_LABELS,
} from '../../lib/phase34Utils';
import { validateAttendanceForm } from '../../lib/phase34Validation';
import { canAccessDepartment, canExportData, canRecordAttendance } from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import { createAttendanceSession, recordServiceMemberCheckIn } from '../../services/phase3Service';
import type {
  AttendanceSession,
  AttendanceSessionFormValues,
  Branch,
  Department,
  Member,
  ServiceType,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

interface AttendanceViewProps {
  profile: UserProfile;
  branches: Branch[];
  departments?: Department[];
  members?: Member[];
  selectedBranchId: string;
  sessions: AttendanceSession[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]';

export function AttendanceView({
  profile,
  branches,
  departments = [],
  members = [],
  selectedBranchId,
  sessions,
  loading,
  onRefresh,
}: AttendanceViewProps) {
  const { isDark } = useInteractionPreferences();
  const canWrite = canRecordAttendance(profile);
  const allowExport = canExportData(profile);
  const [formOpen, setFormOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInBranchId, setCheckInBranchId] = useState('');
  const [checkInDate, setCheckInDate] = useState(new Date().toISOString().slice(0, 10));
  const [checkInTitle, setCheckInTitle] = useState('Sunday Worship Service');
  const [checkInSearch, setCheckInSearch] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [savingCheckIn, setSavingCheckIn] = useState(false);
  const [saving, setSaving] = useState(false);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [values, setValues] = useState<AttendanceSessionFormValues>({
    branchId: defaultBranchId,
    title: 'Sunday Worship Service',
    serviceType: 'sunday_service',
    sessionDate: new Date().toISOString().slice(0, 10),
    menCount: '0',
    womenCount: '0',
    childrenCount: '0',
    visitorsCount: '0',
    departmentId: '',
    departmentName: '',
    notes: '',
  });

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const filtered = useMemo(
    () =>
      sessions.filter((s) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : s.branchId === selectedBranchId
      ),
    [sessions, selectedBranchId]
  );

  const summary = computeAttendanceSummary(filtered);
  const chartData = [...filtered]
    .slice(0, 12)
    .reverse()
    .map((s) => ({
      date: s.sessionDate.slice(5),
      adults: s.menCount + s.womenCount,
      children: s.childrenCount,
      visitors: s.visitorsCount,
    }));

  const liveTotal = computeAttendanceTotal(
    Number(values.menCount || 0),
    Number(values.womenCount || 0),
    Number(values.childrenCount || 0),
    Number(values.visitorsCount || 0)
  );

  const checkInBranchCandidates = useMemo(() => {
    const q = checkInSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (checkInBranchId && m.branchId !== checkInBranchId) return false;
      if (m.status === 'archived' || m.status === 'transferred') return false;
      if (!q) return true;
      return [m.firstName, m.lastName, m.memberCode, m.phone || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [members, checkInBranchId, checkInSearch]);

  const toggleCheckInMember = (memberId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  };

  const handleSaveMemberCheckIn = async () => {
    if (!checkInBranchId || selectedMemberIds.length === 0) {
      toast.error('Select at least one member to check in.');
      return;
    }
    const targetBranch = branches.find((b) => b.branchId === checkInBranchId);
    const chosen = members
      .filter((m) => selectedMemberIds.includes(m.id))
      .map((m) => ({
        id: m.id,
        memberCode: m.memberCode,
        fullName: `${m.firstName} ${m.lastName}`.trim(),
      }));

    setSavingCheckIn(true);
    try {
      const res = await recordServiceMemberCheckIn({
        actor: profile,
        branchId: checkInBranchId,
        branchName: targetBranch?.name,
        branchCode: targetBranch?.code,
        sessionDate: checkInDate,
        serviceTitle: checkInTitle,
        members: chosen,
      });
      toast.success(
        `Checked in ${res.checkedInCount} member(s). Last Attended dates updated and returning members reactivated.`
      );
      setCheckInOpen(false);
      setSelectedMemberIds([]);
      await onRefresh();
    } catch {
      toast.error('Failed to record member check-in. Check branch permissions.');
    } finally {
      setSavingCheckIn(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAttendanceForm(values);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check form values.');
      return;
    }
    setSaving(true);
    try {
      await createAttendanceSession(profile, values);
      toast.success(`Recorded attendance (${liveTotal} total).`);
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Failed to record attendance session.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `gracelove-attendance-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date', 'Branch', 'Service', 'Type', 'Men', 'Women', 'Children', 'Visitors', 'Total'],
      filtered.map((s) => [
        s.sessionDate,
        branchName(s.branchId),
        s.title,
        SERVICE_TYPE_LABELS[s.serviceType] || s.serviceType,
        s.menCount,
        s.womenCount,
        s.childrenCount,
        s.visitorsCount,
        s.totalCount,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Attendance' },
        ]}
        title="Attendance"
        description="Record service headcounts by date and track congregation trends across branches."
        actions={
          <>
            {allowExport && filtered.length > 0 && (
              <Button variant="outline" onClick={handleExport}>
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
            )}
            {canWrite && branches.length > 0 && members.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  setCheckInBranchId(defaultBranchId);
                  setCheckInDate(new Date().toISOString().slice(0, 10));
                  setCheckInSearch('');
                  setSelectedMemberIds([]);
                  setCheckInOpen(true);
                }}
              >
                <UserCheck className="h-4 w-4" />
                Member Check-In
              </Button>
            )}
            {canWrite && branches.length > 0 && (
              <Button
                onClick={() => {
                  setValues((p) => ({ ...p, branchId: defaultBranchId }));
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Record Attendance
              </Button>
            )}
          </>
        }
      />

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Recorded Sessions', value: summary.totalSessions },
          { label: 'Total Attendance', value: summary.totalAttendance },
          { label: 'Average per Service', value: summary.averageAttendance },
          { label: 'Total Visitors Logged', value: summary.totalVisitors },
        ].map((kpi) => (
          <div key={kpi.label} className="glc-card p-5">
            <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">{kpi.label}</p>
            <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Attendance Trend Chart */}
      {chartData.length > 0 && (
        <div className="glc-card p-6">
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-4">
            Recent Service Attendance Trend
          </h2>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                <XAxis dataKey="date" tick={{ fill: isDark ? '#EFF6F1' : '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={{ stroke: isDark ? '#20372A' : '#E2E8E2' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    fontFamily: '"Plus Jakarta Sans"',
                    fontSize: 12,
                    borderRadius: 10,
                    border: isDark ? '1px solid #20372A' : '1px solid #E2E8E2',
                    backgroundColor: isDark ? '#101C15' : '#FFFFFF',
                    color: isDark ? '#EFF6F1' : '#172B18',
                  }}
                />
                <Bar dataKey="adults" name="Adults" stackId="a" fill={isDark ? '#22C55E' : '#06602B'} maxBarSize={42} />
                <Bar dataKey="children" name="Children" stackId="a" fill={isDark ? '#4ADE80' : '#3B875A'} maxBarSize={42} />
                <Bar dataKey="visitors" name="Visitors" stackId="a" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Sessions Table */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardCheck className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mx-auto mb-2" />
            <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No attendance records yet</h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
              Record Sunday or midweek service counts to track growth across every branch.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-4 py-3.5">Service</th>
                  <th className="px-4 py-3.5">Branch</th>
                  <th className="px-3 py-3.5 text-right">Men</th>
                  <th className="px-3 py-3.5 text-right">Women</th>
                  <th className="px-3 py-3.5 text-right">Children</th>
                  <th className="px-3 py-3.5 text-right">Visitors</th>
                  <th className="px-5 py-3.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F7F5]/75 dark:hover:bg-[#15241B]/70">
                    <td className="px-5 py-3.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums whitespace-nowrap">
                      {formatDateOnly(s.sessionDate)}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">{s.title}</p>
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                        {SERVICE_TYPE_LABELS[s.serviceType]}
                        {s.departmentName ? ` · ${s.departmentName}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                      {branchName(s.branchId)}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">{s.menCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">{s.womenCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">{s.childrenCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#8A6100] dark:text-[#FEBF29] font-medium">{s.visitorsCount}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-bold text-[#06602B] dark:text-[#5EE094]">{s.totalCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record Attendance Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Record Service Attendance"
        description="Totals are calculated automatically and logged to the branch audit trail."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-attendance-form" disabled={saving}>
              {saving ? 'Saving…' : `Save (${liveTotal} Total)`}
            </Button>
          </>
        }
      >
        <form id="glc-attendance-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
              <select
                value={values.branchId}
                onChange={(e) => setValues((p) => ({ ...p, branchId: e.target.value }))}
                className={inputClass}
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Date *</label>
              <input
                type="date"
                value={values.sessionDate}
                onChange={(e) => setValues((p) => ({ ...p, sessionDate: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Service Type</label>
              <select
                value={values.serviceType}
                onChange={(e) => setValues((p) => ({ ...p, serviceType: e.target.value as ServiceType }))}
                className={inputClass}
              >
                {Object.entries(SERVICE_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Title *</label>
              <input
                type="text"
                value={values.title}
                onChange={(e) => setValues((p) => ({ ...p, title: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>
          {departments.filter(
            (d) => d.branchId === values.branchId && canAccessDepartment(profile, d.id)
          ).length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Department (optional)
              </label>
              <select
                value={values.departmentId || ''}
                onChange={(e) => {
                  const deptId = e.target.value;
                  const match = departments.find((d) => d.id === deptId);
                  setValues((p) => ({
                    ...p,
                    departmentId: deptId,
                    departmentName: match?.name || '',
                  }));
                }}
                className={inputClass}
              >
                <option value="">General Branch Service</option>
                {departments
                  .filter(
                    (d) => d.branchId === values.branchId && canAccessDepartment(profile, d.id)
                  )
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { key: 'menCount' as const, label: 'Men' },
              { key: 'womenCount' as const, label: 'Women' },
              { key: 'childrenCount' as const, label: 'Children' },
              { key: 'visitorsCount' as const, label: 'Visitors' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">{field.label}</label>
                <input
                  type="number"
                  min={0}
                  value={values[field.key]}
                  onChange={(e) => setValues((p) => ({ ...p, [field.key]: e.target.value }))}
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-[#ECF4EF] dark:bg-[#172B1F] px-4 py-2.5 flex items-center justify-between text-sm">
            <span className="font-medium text-[#172B18] dark:text-[#EFF6F1]">Total Attendance</span>
            <span className="text-lg font-bold text-[#06602B] dark:text-[#5EE094] tabular-nums">{liveTotal}</span>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Notes</label>
            <textarea
              rows={2}
              value={values.notes}
              onChange={(e) => setValues((p) => ({ ...p, notes: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
            />
          </div>
        </form>
      </Modal>

      {/* Member Service Check-In Modal */}
      <Modal
        open={checkInOpen}
        onClose={() => setCheckInOpen(false)}
        title="Member Service Check-In"
        description="Mark individual members present to update Last Attended dates and automatically reactivate returning members."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setCheckInOpen(false)} disabled={savingCheckIn}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSaveMemberCheckIn()}
              disabled={savingCheckIn || selectedMemberIds.length === 0}
            >
              {savingCheckIn ? 'Checking in…' : `Check In (${selectedMemberIds.length})`}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Branch *</label>
              <select
                value={checkInBranchId}
                onChange={(e) => {
                  setCheckInBranchId(e.target.value);
                  setSelectedMemberIds([]);
                }}
                className={inputClass}
              >
                {branches.map((b) => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Service Date *</label>
              <input
                type="date"
                value={checkInDate}
                onChange={(e) => setCheckInDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Service Title *</label>
              <input
                type="text"
                value={checkInTitle}
                onChange={(e) => setCheckInTitle(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={checkInSearch}
                onChange={(e) => setCheckInSearch(e.target.value)}
                placeholder="Search member name, code, or phone…"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-[#F5F7F5] dark:bg-[#15241B] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:bg-white dark:focus:bg-[#101C15] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setSelectedMemberIds(checkInBranchCandidates.map((m) => m.id))
                }
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] text-[#06602B] dark:text-[#5EE094] font-medium hover:bg-[#ECF4EF] dark:hover:bg-[#172B1F] cursor-pointer"
              >
                Select Visible
              </button>
              <button
                type="button"
                onClick={() => setSelectedMemberIds([])}
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8E2] dark:border-[#264232] text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto border border-[#E2E8E2] dark:border-[#20372A] rounded-xl divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
            {checkInBranchCandidates.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
                No eligible members found for this branch.
              </p>
            ) : (
              checkInBranchCandidates.map((m) => {
                const checked = selectedMemberIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#ECF4EF] dark:bg-[#172B1F]'
                        : 'bg-white dark:bg-[#101C15] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCheckInMember(m.id)}
                        className="h-4 w-4 accent-[#06602B] shrink-0"
                      />
                      <UserAvatar
                        src={m.photoURL}
                        name={`${m.firstName} ${m.lastName}`}
                        seed={m.id}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">
                          {m.firstName} {m.lastName}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                          {m.memberCode}
                          {m.lastAttendedAt
                            ? ` · Last attended ${formatDateOnly(m.lastAttendedAt)}`
                            : ' · First check-in'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold capitalize shrink-0 ${
                        m.status === 'inactive'
                          ? 'text-[#8A6100] dark:text-[#FEBF29]'
                          : 'text-[#06602B] dark:text-[#5EE094]'
                      }`}
                    >
                      {m.status === 'inactive' ? 'Inactive (will reactivate)' : 'Active'}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
