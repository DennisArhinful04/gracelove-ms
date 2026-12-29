import { useMemo, useState, type FormEvent } from 'react';
import { Building2, Edit3, Plus, UserMinus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { DEPARTMENT_CATEGORIES } from '../../lib/phase34Utils';
import { validateDepartmentForm } from '../../lib/phase34Validation';
import { canManageMembers } from '../../lib/rbac';
import {
  assignMemberToDepartment,
  createDepartment,
  removeDepartmentMembership,
  updateDepartment,
} from '../../services/phase3Service';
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

interface DepartmentsViewProps {
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  departments: Department[];
  memberships: DepartmentMembership[];
  members: Member[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

const inputClass =
  'w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] disabled:bg-[#F5F7F5]';

export function DepartmentsView({
  profile,
  branches,
  selectedBranchId,
  departments,
  memberships,
  members,
  loading,
  onRefresh,
}: DepartmentsViewProps) {
  const canWrite = canManageMembers(profile);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [assignDept, setAssignDept] = useState<Department | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [roleLabel, setRoleLabel] = useState('');
  const [saving, setSaving] = useState(false);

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
      departments.filter((d) =>
        selectedBranchId === ALL_BRANCHES_ID ? true : d.branchId === selectedBranchId
      ),
    [departments, selectedBranchId]
  );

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

  const handleRemoveMembership = async (id: string) => {
    try {
      await removeDepartmentMembership(id);
      toast.success('Removed member from department.');
      await onRefresh();
    } catch {
      toast.error('Could not remove member.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18]">
            Departments & Ministries
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Organize choir, ushering, media, prayer, youth, welfare, and outreach teams across branches.
          </p>
        </div>

        {canWrite && branches.length > 0 && (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            New Department
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-xl bg-white border border-[#E2E8E2] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glc-card p-12 text-center">
          <div className="mx-auto mb-3 h-11 w-11 rounded-xl bg-[#ECF4EF] text-[#06602B] flex items-center justify-center">
            <Building2 className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18]">No departments configured yet</h2>
          <p className="mt-1 text-sm text-[#64748B]">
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
                      <p className="text-xs text-[#64748B] truncate">
                        {dept.category} · {branchName(dept.branchId)}
                      </p>
                      <h2 className="mt-0.5 text-base font-semibold text-[#172B18] truncate">
                        {dept.name}
                      </h2>
                    </div>
                    <span
                      className={`text-xs font-semibold capitalize shrink-0 ${
                        dept.status === 'active' ? 'text-[#06602B]' : 'text-[#64748B]'
                      }`}
                    >
                      {dept.status}
                    </span>
                  </div>

                  <dl className="mt-3 pt-3 border-t border-[#E2E8E2] space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">Leader</dt>
                      <dd className="text-[#172B18] font-medium truncate">{dept.leaderName || 'Unassigned'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">Schedule</dt>
                      <dd className="text-[#172B18] font-medium truncate">{dept.meetingSchedule || 'Not set'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">Assigned Members</dt>
                      <dd className="text-[#06602B] font-semibold tabular-nums">{deptMembers.length}</dd>
                    </div>
                  </dl>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-[#E2E8E2]">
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
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Branch *</label>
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
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Department Name *</label>
            <input
              type="text"
              value={values.name}
              onChange={(e) => setValues((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Choir, Media Team, Ushering"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Category</label>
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
              <label className="block text-xs font-medium text-[#172B18] mb-1.5">Status</label>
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
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Leader Name</label>
            <input
              type="text"
              value={values.leaderName}
              onChange={(e) => setValues((p) => ({ ...p, leaderName: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Meeting Schedule</label>
            <input
              type="text"
              value={values.meetingSchedule}
              onChange={(e) => setValues((p) => ({ ...p, meetingSchedule: e.target.value }))}
              placeholder="e.g. Saturdays at 4:00 PM"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B18] mb-1.5">Description</label>
            <textarea
              rows={2}
              value={values.description}
              onChange={(e) => setValues((p) => ({ ...p, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] text-sm focus:outline-none focus:ring-2 focus:ring-[#06602B]/25"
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

            <div className="border-t border-[#E2E8E2] pt-4">
              <p className="text-xs font-semibold text-[#64748B] mb-2">Current Roster</p>
              {memberships.filter((mm) => mm.departmentId === assignDept.id).length === 0 ? (
                <p className="text-xs text-[#64748B]">No members assigned yet.</p>
              ) : (
                <ul className="divide-y divide-[#E2E8E2]">
                  {memberships
                    .filter((mm) => mm.departmentId === assignDept.id)
                    .map((mm) => (
                      <li key={mm.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                        <div>
                          <p className="font-medium text-[#172B18]">{mm.memberName}</p>
                          {mm.roleLabel && <p className="text-xs text-[#64748B]">{mm.roleLabel}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveMembership(mm.id)}
                          aria-label={`Remove ${mm.memberName}`}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <UserMinus className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
