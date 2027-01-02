import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  Edit3,
  FileText,
  Mail,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { DEPARTMENT_CATEGORIES } from '../../lib/phase34Utils';
import { validateDepartmentForm } from '../../lib/phase34Validation';
import {
  canAccessDepartment,
  canManageDepartmentEmails,
  canManageMembers,
  canRecordAttendance,
  canViewDepartments,
} from '../../lib/rbac';
import {
  assignMemberToDepartment,
  createDepartment,
  deleteDepartment,
  removeDepartmentMembership,
  updateDepartment,
} from '../../services/phase3Service';
import {
  recordDepartmentAttendanceBatch,
  seedStandardDepartmentsForBranch,
  syncDepartmentMembershipToSql,
} from '../../services/registrationService';
import type {
  Branch,
  Department,
  DepartmentFormValues,
  DepartmentMembership,
  DepartmentStatus,
  Member,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';
import { DepartmentReportsPanel } from './DepartmentReportsPanel';

interface DepartmentsViewProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  departments: Department[];
  memberships: DepartmentMembership[];
  members: Member[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenScheduler?: () => void;
  onNavigatePipeline?: () => void;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25 focus:border-[#06602B] dark:focus:border-[#5EE094] disabled:bg-[#F5F7F5] dark:disabled:bg-[#15241B]';

export function DepartmentsView({
  profile,
  branches,
  selectedBranchId,
  departments,
  memberships,
  members,
  loading,
  onRefresh,
  onOpenScheduler,
  onNavigatePipeline,
}: DepartmentsViewProps) {
  const allowed = canViewDepartments(profile);
  const canWrite = canManageMembers(profile);
  const canEmail = canManageDepartmentEmails(profile);
  const canRollCall = canRecordAttendance(profile);
  const [activeTab, setActiveTab] = useState<'roster' | 'reports'>('roster');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [assignDept, setAssignDept] = useState<Department | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [roleLabel, setRoleLabel] = useState('');
  const [rollCallDept, setRollCallDept] = useState<Department | null>(null);
  const [rollCallDate, setRollCallDate] = useState(new Date().toISOString().slice(0, 10));
  const [rollCallTitle, setRollCallTitle] = useState('Weekly Department Meeting');
  const [rollCallMarks, setRollCallMarks] = useState<Record<string, 'present' | 'absent' | 'excused'>>({});
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [deletingDept, setDeletingDept] = useState(false);

  const defaultBranchId =
    selectedBranchId !== ALL_BRANCHES_ID ? selectedBranchId : branches[0]?.branchId || '';

  const [values, setValues] = useState<DepartmentFormValues>({
    branchId: defaultBranchId,
    name: '',
    category: DEPARTMENT_CATEGORIES[0],
    leaderName: '',
    meetingSchedule: '',
    description: '',
    status: 'active',
  });

  const branchName = (id: string) => branches.find((b) => b.branchId === id)?.name || id;

  const filtered = useMemo(
    () =>
      departments.filter((d) => {
        if (selectedBranchId !== ALL_BRANCHES_ID && d.branchId !== selectedBranchId) return false;
        return canAccessDepartment(profile, d.id);
      }),
    [departments, selectedBranchId, profile]
  );

  const handleSeedStandard = async () => {
    const targets =
      selectedBranchId !== ALL_BRANCHES_ID
        ? branches.filter((b) => b.branchId === selectedBranchId)
        : branches;
    if (targets.length === 0) return;
    setSeeding(true);
    try {
      let totalCreated = 0;
      for (const b of targets) {
        const createdCount = await seedStandardDepartmentsForBranch(profile, b, departments);
        totalCreated += createdCount;
      }
      if (totalCreated === 0) {
        toast.info('Standard departments (Choir, Ushers, Youth, Media, Protocol) are already set up.');
      } else {
        toast.success(`Added ${totalCreated} standard department${totalCreated === 1 ? '' : 's'}.`);
      }
      await onRefresh();
    } catch {
      toast.error('Could not seed standard departments. Check branch permissions.');
    } finally {
      setSeeding(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setValues({
      branchId: defaultBranchId,
      name: '',
      category: DEPARTMENT_CATEGORIES[0],
      leaderName: '',
      meetingSchedule: '',
      description: '',
      status: 'active',
    });
    setFormOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    setValues({
      branchId: d.branchId,
      name: d.name,
      category: d.category,
      leaderName: d.leaderName || '',
      meetingSchedule: d.meetingSchedule || '',
      description: d.description || '',
      status: d.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateDepartmentForm(values);
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0] || 'Check form fields.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateDepartment(profile, editing, values);
        toast.success(`Updated ${values.name}.`);
      } else {
        await createDepartment(profile, values);
        toast.success(`Created department ${values.name}.`);
      }
      setFormOpen(false);
      await onRefresh();
    } catch {
      toast.error('Failed to save department.');
    } finally {
      setSaving(false);
    }
  };

  const handleAssign = async () => {
    if (!assignDept || !selectedMemberId) return;
    const member = members.find((m) => m.id === selectedMemberId);
    if (!member) return;
    setSaving(true);
    try {
      await assignMemberToDepartment(profile, assignDept, member, roleLabel);
      const branch = branches.find((b) => b.branchId === assignDept.branchId);
      void syncDepartmentMembershipToSql({
        membershipId: `${assignDept.id}_${member.id}`,
        branchId: assignDept.branchId,
        branchName: branch?.name,
        branchCode: branch?.code,
        departmentId: assignDept.id,
        departmentName: assignDept.name,
        memberId: member.id,
        memberName: `${member.firstName} ${member.lastName}`.trim(),
        memberEmail: member.email || '',
        roleLabel: roleLabel.trim(),
      });
      toast.success(`Assigned ${member.firstName} to ${assignDept.name}.`);
      setSelectedMemberId('');
      setRoleLabel('');
      await onRefresh();
    } catch {
      toast.error('Could not assign member.');
    } finally {
      setSaving(false);
    }
  };

  const openRollCall = (dept: Department) => {
    const deptMembers = memberships.filter((mm) => mm.departmentId === dept.id);
    const initial: Record<string, 'present' | 'absent' | 'excused'> = {};
    for (const mm of deptMembers) initial[mm.memberId] = 'present';
    setRollCallDept(dept);
    setRollCallDate(new Date().toISOString().slice(0, 10));
    setRollCallTitle(`${dept.name} Meeting`);
    setRollCallMarks(initial);
  };

  const handleSaveRollCall = async () => {
    if (!rollCallDept) return;
    const branch = branches.find((b) => b.branchId === rollCallDept.branchId);
    const deptMembers = memberships.filter((mm) => mm.departmentId === rollCallDept.id);
    if (!branch || deptMembers.length === 0) {
      toast.info('Assign members to this department before taking roll call.');
      return;
    }
    setSaving(true);
    try {
      const entries = deptMembers.map((mm) => ({
        memberId: mm.memberId,
        memberName: mm.memberName,
        status: rollCallMarks[mm.memberId] || 'present',
      }));
      await recordDepartmentAttendanceBatch({
        actor: profile,
        branch,
        department: rollCallDept,
        sessionDate: rollCallDate,
        serviceTitle: rollCallTitle,
        entries,
      });
      const presentCount = entries.filter((e) => e.status === 'present').length;
      toast.success(
        `Roll call saved for ${rollCallDept.name}: ${presentCount}/${entries.length} present.`
      );
      setRollCallDept(null);
      await onRefresh();
    } catch {
      toast.error('Could not save roll call.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMembership = async (id: string) => {
    try {
      await removeDepartmentMembership(id);
      toast.success('Removed member from department.');
      await onRefresh();
    } catch {
      toast.error('Could not remove member.');
    }
  };

  const handleConfirmDeleteDept = async () => {
    if (!deleteTarget) return;
    setDeletingDept(true);
    try {
      await deleteDepartment(profile, deleteTarget, memberships);
      toast.success(`Deleted department: ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete department.');
    } finally {
      setDeletingDept(false);
    }
  };

  if (!allowed) {
    return (
      <div className="space-y-5">
        <SaasPageHeader
          breadcrumbs={[
            { label: 'Dashboard' },
            { label: 'Groups & Departments' },
          ]}
          title="Groups & Departments"
          description="Department coordination and ministry rosters."
        />
        <div className="glc-card p-10 text-center max-w-2xl">
          <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
            <Shield className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
            Restricted Module
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            Department coordination is not available for Financial Secretary accounts in accordance with role separation controls.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Groups & Departments' },
        ]}
        title="Groups & Departments"
        description="Coordinate leaders, members, and meeting schedules for ministries across every branch."
        actions={
          activeTab === 'roster' ? (
            <div className="flex flex-wrap items-center gap-2">
              {canEmail && onOpenScheduler && (
                <Button variant="outline" onClick={onOpenScheduler}>
                  <Mail className="h-4 w-4" />
                  Email Scheduler
                </Button>
              )}
              {canWrite && branches.length > 0 && (
                <Button variant="outline" onClick={() => void handleSeedStandard()} disabled={seeding}>
                  <Sparkles className="h-4 w-4" />
                  {seeding ? 'Seeding…' : 'Seed Standard Departments'}
                </Button>
              )}
              {canWrite && branches.length > 0 && (
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  New Department
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] max-w-full">
        <button
          type="button"
          onClick={() => setActiveTab('roster')}
          className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
            activeTab === 'roster'
              ? 'bg-white dark:bg-[#101C15] text-[#06602B] dark:text-[#5EE094] shadow-xs'
              : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          Departments &amp; Roster
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reports')}
          className={`inline-flex items-center gap-1.5 px-3.5 h-8 rounded-md text-xs font-medium cursor-pointer transition-colors ${
            activeTab === 'reports'
              ? 'bg-white dark:bg-[#101C15] text-[#06602B] dark:text-[#5EE094] shadow-xs'
              : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          Monthly Reports
        </button>
      </div>

      {activeTab === 'reports' ? (
        <DepartmentReportsPanel
          profile={profile}
          branches={branches}
          departments={departments}
          selectedBranchId={selectedBranchId}
        />
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-xl bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glc-card p-12 text-center">
          <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
            <Building2 className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">No departments configured yet</h2>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            Create departments per branch and assign registered members to ministries.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((dept) => {
            const deptMembers = memberships.filter((mm) => mm.departmentId === dept.id);
            return (
              <article key={dept.id} className="glc-card-interactive p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate">
                        {dept.category} · {branchName(dept.branchId)}
                      </p>
                      <h2 className="mt-0.5 text-base font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                        {dept.name}
                      </h2>
                    </div>
                    <span
                      className={`text-xs font-semibold capitalize shrink-0 ${
                        dept.status === 'active'
                          ? 'text-[#06602B] dark:text-[#5EE094]'
                          : 'text-[#64748B] dark:text-[#9BB0A3]'
                      }`}
                    >
                      {dept.status}
                    </span>
                  </div>

                  <dl className="mt-3 pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B] dark:text-[#9BB0A3]">Leader</dt>
                      <dd className="text-[#172B18] dark:text-[#EFF6F1] font-medium truncate">{dept.leaderName || 'Unassigned'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B] dark:text-[#9BB0A3]">Schedule</dt>
                      <dd className="text-[#172B18] dark:text-[#EFF6F1] font-medium truncate">{dept.meetingSchedule || 'Not set'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B] dark:text-[#9BB0A3]">Assigned Members</dt>
                      <dd className="text-[#06602B] dark:text-[#5EE094] font-semibold tabular-nums">{deptMembers.length}</dd>
                    </div>
                  </dl>

                  {dept.name.toLowerCase().includes('new convert') && (
                    <div className="mt-3 p-2.5 rounded-lg bg-[#ECF4EF] dark:bg-[#172B1F] border border-[#06602B]/20 dark:border-[#264232] text-xs space-y-1.5">
                      <p className="font-semibold text-[#06602B] dark:text-[#5EE094] flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5" />
                        Spiritual Growth &amp; Pipeline Hub
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
                        Universal pipeline tracking for new convert intake, water baptism, foundation class, and mentorship.
                      </p>
                      {onNavigatePipeline && (
                        <Button variant="outline" size="sm" className="w-full mt-1 bg-white dark:bg-[#101C15]" onClick={onNavigatePipeline}>
                          Open Spiritual Pipeline View
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E8E2] dark:border-[#20372A]">
                  {canRollCall && (
                    <Button variant="outline" size="sm" onClick={() => openRollCall(dept)}>
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Roll Call
                    </Button>
                  )}
                  {canWrite && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => setAssignDept(dept)}>
                        <UserPlus className="h-3.5 w-3.5" />
                        Members ({deptMembers.length})
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openEdit(dept)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(dept)}
                        aria-label={`Delete ${dept.name}`}
                        className="text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] hover:text-[#991B1B] dark:hover:text-[#FECACA]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Department Form Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Create Department'}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="glc-dept-form" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Department'}
            </Button>
          </>
        }
      >
        <form id="glc-dept-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Branch *</label>
            <select
              disabled={Boolean(editing)}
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
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Department Name *</label>
            <input
              type="text"
              value={values.name}
              onChange={(e) => setValues((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Choir, Media Team, Ushering"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Category</label>
              <select
                value={values.category}
                onChange={(e) => setValues((p) => ({ ...p, category: e.target.value }))}
                className={inputClass}
              >
                {DEPARTMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Status</label>
              <select
                value={values.status}
                onChange={(e) => setValues((p) => ({ ...p, status: e.target.value as DepartmentStatus }))}
                className={inputClass}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Leader Name</label>
            <input
              type="text"
              value={values.leaderName}
              onChange={(e) => setValues((p) => ({ ...p, leaderName: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Meeting Schedule</label>
            <input
              type="text"
              value={values.meetingSchedule}
              onChange={(e) => setValues((p) => ({ ...p, meetingSchedule: e.target.value }))}
              placeholder="e.g. Saturdays at 4:00 PM"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">Description</label>
            <textarea
              rows={2}
              value={values.description}
              onChange={(e) => setValues((p) => ({ ...p, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 dark:focus:ring-[#5EE094]/25"
            />
          </div>
        </form>
      </Modal>

      {/* Assign Members Modal */}
      <Modal
        open={Boolean(assignDept)}
        onClose={() => setAssignDept(null)}
        title={assignDept ? `${assignDept.name} — Members` : 'Assign Members'}
        size="md"
        footer={<Button variant="outline" onClick={() => setAssignDept(null)}>Done</Button>}
      >
        {assignDept && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className={inputClass}
              >
                <option value="">Select branch member…</option>
                {members
                  .filter((m) => m.branchId === assignDept.branchId && m.status === 'active')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.firstName} {m.lastName} ({m.memberCode})
                    </option>
                  ))}
              </select>
              <input
                type="text"
                value={roleLabel}
                onChange={(e) => setRoleLabel(e.target.value)}
                placeholder="Role (e.g. Member, Secretary)"
                className={inputClass}
              />
            </div>
            <Button onClick={() => void handleAssign()} disabled={saving || !selectedMemberId} size="sm">
              <UserPlus className="h-3.5 w-3.5" />
              Assign Member
            </Button>

            <div className="border-t border-[#E2E8E2] dark:border-[#20372A] pt-4">
              <p className="text-xs font-semibold text-[#64748B] dark:text-[#9BB0A3] mb-2">Current Roster</p>
              {memberships.filter((mm) => mm.departmentId === assignDept.id).length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">No members assigned yet.</p>
              ) : (
                <ul className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                  {memberships
                    .filter((mm) => mm.departmentId === assignDept.id)
                    .map((mm) => {
                      const memberRecord = members.find((m) => m.id === mm.memberId);
                      return (
                        <li key={mm.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={memberRecord?.photoURL}
                              name={mm.memberName}
                              seed={mm.memberId}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">{mm.memberName}</p>
                              {mm.roleLabel && <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate">{mm.roleLabel}</p>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveMembership(mm.id)}
                            aria-label={`Remove ${mm.memberName}`}
                            className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1415] hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer shrink-0"
                          >
                            <UserMinus className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Department Attendance Roll Call Modal */}
      <Modal
        open={Boolean(rollCallDept)}
        onClose={() => setRollCallDept(null)}
        title={rollCallDept ? `${rollCallDept.name} — Attendance Roll Call` : 'Attendance Roll Call'}
        description="Mark each member Present, Absent, or Excused for this meeting."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setRollCallDept(null)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSaveRollCall()}
              disabled={saving || !rollCallDept || memberships.filter((m) => m.departmentId === rollCallDept?.id).length === 0}
            >
              {saving ? 'Saving…' : 'Save Roll Call'}
            </Button>
          </>
        }
      >
        {rollCallDept && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Meeting Date</label>
                <input
                  type="date"
                  value={rollCallDate}
                  onChange={(e) => setRollCallDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1">Service / Meeting</label>
                <input
                  type="text"
                  value={rollCallTitle}
                  onChange={(e) => setRollCallTitle(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            {memberships.filter((mm) => mm.departmentId === rollCallDept.id).length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] py-6 text-center">
                No members are assigned to this department yet. Add members to take roll call.
              </p>
            ) : (
              <ul className="divide-y divide-[#E2E8E2] dark:divide-[#20372A] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl overflow-hidden">
                {memberships
                  .filter((mm) => mm.departmentId === rollCallDept.id)
                  .map((mm) => {
                    const current = rollCallMarks[mm.memberId] || 'present';
                    const memberRecord = members.find((m) => m.id === mm.memberId);
                    return (
                      <li
                        key={mm.id}
                        className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#101C15]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar
                            src={memberRecord?.photoURL}
                            name={mm.memberName}
                            seed={mm.memberId}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">{mm.memberName}</p>
                            {mm.roleLabel && <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">{mm.roleLabel}</p>}
                          </div>
                        </div>
                        <div className="inline-flex rounded-full border border-[#E2E8E2] dark:border-[#20372A] p-0.5 bg-[#F5F7F5] dark:bg-[#15241B] shrink-0">
                          {(['present', 'absent', 'excused'] as const).map((st) => {
                            const active = current === st;
                            const activeStyle =
                              st === 'present'
                                ? 'bg-[#06602B] text-white'
                                : st === 'absent'
                                ? 'bg-[#B91C1C] text-white'
                                : 'bg-[#FEBF29] text-[#172B18]';
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() =>
                                  setRollCallMarks((prev) => ({ ...prev, [mm.memberId]: st }))
                                }
                                className={`px-3 py-1 rounded-full text-xs font-semibold capitalize transition-colors cursor-pointer ${
                                  active ? activeStyle : 'text-[#475569] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                                }`}
                              >
                                {st}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
          </div>
        )}
      </Modal>

      {/* Delete Department Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingDept) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete Department'}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deletingDept}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmDeleteDept()}
              disabled={deletingDept}
            >
              <Trash2 className="h-4 w-4" />
              {deletingDept ? 'Deleting…' : 'Delete Department'}
            </Button>
          </>
        }
      >
        {deleteTarget && (() => {
          const assignedCount = memberships.filter((mm) => mm.departmentId === deleteTarget.id).length;
          return (
            <div className="space-y-3">
              <div className="flex items-start gap-3 rounded-xl border border-[#FECACA] dark:border-[#5C2022] bg-[#FEF2F2] dark:bg-[#2A1415] p-3.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">This action permanently removes the department.</p>
                  <p className="text-xs leading-relaxed text-[#7F1D1D] dark:text-[#FECACA]/90">
                    <strong>{deleteTarget.name}</strong> ({branchName(deleteTarget.branchId)}) has{' '}
                    <strong>{assignedCount}</strong> assigned member{assignedCount === 1 ? '' : 's'}.
                    Its roster assignments, department reports, and scheduled department emails will be deleted.
                  </p>
                </div>
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Member profiles themselves remain safely intact in the branch directory.
              </p>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
