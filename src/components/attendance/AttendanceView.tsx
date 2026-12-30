import { useMemo, useState, type FormEvent } from 'react';
import { ClipboardCheck, Download, Plus } from 'lucide-react';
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
import { ALL_BRANCHES_ID } from '../../lib/constants';
import {
  computeAttendanceSummary,
  computeAttendanceTotal,
  SERVICE_TYPE_LABELS,
} from '../../lib/phase34Utils';
import { validateAttendanceForm } from '../../lib/phase34Validation';
import { canAccessDepartment, canExportData, canRecordAttendance } from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import { createAttendanceSession } from '../../services/phase3Service';
import type {
  AttendanceSession,
  AttendanceSessionFormValues,
  Branch,
  Department,
  ServiceType,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';

interface AttendanceViewProps {
  profile: UserProfile;
  branches: Branch[];
  departments?: Department[];
  selectedBranchId: string;
  sessions: AttendanceSession[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]';

export function AttendanceView({
  profile,
  branches,
  departments = [],
  selectedBranchId,
  sessions,
  loading,
  onRefresh,
}: AttendanceViewProps) {
  const canWrite = canRecordAttendance(profile);
  const allowExport = canExportData(profile);
  const [formOpen, setFormOpen] = useState(false);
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
            <p className="text-xs font-medium text-[#64748B]">{kpi.label}</p>
            <p className="mt-2 text-2xl font-bold text-[#172B18] tabular-nums">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Attendance Trend Chart */}
      {chartData.length > 0 && (
        <div className="glc-card p-6">
          <h2 className="text-base font-semibold text-[#172B18] mb-4">
            Recent Service Attendance Trend
          </h2>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E2" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={{ stroke: '#E2E8E2' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ fontFamily: '"Plus Jakarta Sans"', fontSize: 12, borderRadius: 10, border: '1px solid #E2E8E2' }} />
                <Bar dataKey="adults" name="Adults" stackId="a" fill="#06602B" maxBarSize={42} />
                <Bar dataKey="children" name="Children" stackId="a" fill="#3B875A" maxBarSize={42} />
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
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <ClipboardCheck className="h-6 w-6 text-[#06602B] mx-auto mb-2" />
            <h2 className="text-base font-semibold text-[#172B18]">No attendance records yet</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              Record Sunday or midweek service counts to track growth across every branch.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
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
              <tbody className="divide-y divide-[#E2E8E2]">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F7F5]/75">
                    <td className="px-5 py-3.5 text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                      {formatDateOnly(s.sessionDate)}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-[#172B18] whitespace-nowrap">{s.title}</p>
                      <p className="text-xs text-[#64748B]">
                        {SERVICE_TYPE_LABELS[s.serviceType]}
                        {s.departmentName ? ` · ${s.departmentName}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#172B18] whitespace-nowrap">
                      {branchName(s.branchId)}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B]">{s.menCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B]">{s.womenCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#64748B]">{s.childrenCount}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#8A6100] font-medium">{s.visitorsCount}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-bold text-[#06602B]">{s.totalCount}</td>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Branch *</label>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Date *</label>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Service Type</label>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Title *</label>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">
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
                <label className="block text-xs font-medium text-[#172B18] mb-1.5">{field.label}</label>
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
          <div className="rounded-lg bg-[#ECF4EF] px-4 py-2.5 flex items-center justify-between text-sm">
            <span className="font-medium text-[#172B18]">Total Attendance</span>
            <span className="text-lg font-bold text-[#06602B] tabular-nums">{liveTotal}</span>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Notes</label>
            <textarea
              rows={2}
              value={values.notes}
              onChange={(e) => setValues((p) => ({ ...p, notes: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] text-sm focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
