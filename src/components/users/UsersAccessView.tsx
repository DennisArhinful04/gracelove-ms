import { useState } from 'react';
import { RefreshCw, Shield, Users } from 'lucide-react';
import { ROLE_DEFINITIONS, ROLE_MAP } from '../../lib/constants';
import { canManageUsers, getAssignableRoles, isHQAdmin } from '../../lib/rbac';
import type {
  AccountStatus,
  Branch,
  Department,
  PermissionKey,
  UserProfile,
  UserRole,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SaasPageHeader } from '../ui/SaasPrimitives';

interface UsersAccessViewProps {
  profile: UserProfile;
  users: UserProfile[];
  branches: Branch[];
  departments?: Department[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveUserAccess: (
    targetUser: UserProfile,
    updates: {
      role: UserRole;
      accountStatus: AccountStatus;
      branchIds: string[];
      departmentIds?: string[];
    } & Record<PermissionKey, boolean>
  ) => Promise<void>;
}

const PERMISSION_LABELS: Array<{ key: PermissionKey; label: string }> = [
  { key: 'canView', label: 'View' },
  { key: 'canCreate', label: 'Create' },
  { key: 'canEdit', label: 'Edit' },
  { key: 'canApprove', label: 'Approve' },
  { key: 'canExport', label: 'Export' },
  { key: 'canArchive', label: 'Archive' },
];

export function UsersAccessView({
  profile,
  users,
  branches,
  departments = [],
  loading,
  onRefresh,
  onSaveUserAccess,
}: UsersAccessViewProps) {
  const allowed = canManageUsers(profile);
  const hq = isHQAdmin(profile);
  const assignableRoleIds = getAssignableRoles(profile);
  const assignableRoleDefs = ROLE_DEFINITIONS.filter((r) => assignableRoleIds.includes(r.id));
  const manageableBranches = hq
    ? branches
    : branches.filter((b) => profile.branchIds.includes(b.branchId));

  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole>('general_member');
  const [accountStatus, setAccountStatus] = useState<AccountStatus>('pending');
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [perms, setPerms] = useState<Record<PermissionKey, boolean>>({
    canView: false,
    canCreate: false,
    canEdit: false,
    canApprove: false,
    canExport: false,
    canArchive: false,
  });
  const [saving, setSaving] = useState(false);

  const openEditor = (user: UserProfile) => {
    setEditingUser(user);
    setRole(user.role);
    setAccountStatus(user.accountStatus);
    setBranchIds(
      hq
        ? user.branchIds || []
        : (user.branchIds || []).filter((id) => profile.branchIds.includes(id)).slice(0, 1)
    );
    setDepartmentIds(user.departmentIds || []);
    setPerms({
      canView: user.canView,
      canCreate: user.canCreate,
      canEdit: user.canEdit,
      canApprove: user.canApprove,
      canExport: user.canExport,
      canArchive: user.canArchive,
    });
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    const defaults = ROLE_MAP[nextRole]?.defaultPermissions;
    if (defaults) setPerms({ ...defaults });
    if (nextRole !== 'department_head') {
      setDepartmentIds([]);
    }
  };

  const toggleBranch = (branchId: string) => {
    if (!hq) {
      setBranchIds((prev) => (prev.includes(branchId) ? [] : [branchId]));
      return;
    }
    setBranchIds((prev) =>
      prev.includes(branchId) ? prev.filter((id) => id !== branchId) : [...prev, branchId]
    );
  };

  const toggleDepartment = (departmentId: string) => {
    setDepartmentIds((prev) =>
      prev.includes(departmentId)
        ? prev.filter((id) => id !== departmentId)
        : [...prev, departmentId]
    );
  };

  const handleSave = async () => {
    if (!editingUser) return;
    setSaving(true);
    try {
      await onSaveUserAccess(editingUser, {
        role,
        accountStatus,
        branchIds,
        departmentIds: role === 'department_head' ? departmentIds : [],
        ...perms,
      });
      setEditingUser(null);
    } finally {
      setSaving(false);
    }
  };

  if (!allowed) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172B18]">
            Users & Access
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Role-based access control and multi-branch permissions.
          </p>
        </div>

        <div className="bg-white border border-[#E2E8E2] rounded-xl p-10 text-center max-w-2xl">
          <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-[#ECF4EF] text-[#06602B] flex items-center justify-center">
            <Shield className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18]">
            Restricted to Head Pastors &amp; Branch Pastors
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B] leading-relaxed">
            In accordance with branch isolation and Ghana’s Data Protection Act, 2012 (Act 843),
            user directory records and permission assignments are restricted to Head Pastors
            (Global Admins) and Branch Pastors managing local roles within their assigned branch.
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
          { label: 'Users & Roles' },
        ]}
        title="Users & Roles"
        description={
          hq
            ? 'Assign official GraceLove Chapel roles, multiple authorized branches, department scopes, and granular permissions.'
            : 'Assign or revoke local roles (Financial Secretary, General Secretary, Department Leader) strictly within your assigned branch.'
        }
        actions={
          <Button variant="outline" size="md" onClick={() => void onRefresh()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Users
          </Button>
        }
      />

      {/* Users Table */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="h-6 w-6 text-[#64748B] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#172B18]">No user accounts found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-4 py-3.5">Role</th>
                  <th className="px-4 py-3.5">Assigned Branches</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2]">
                {users.map((u) => {
                  const roleDef = ROLE_MAP[u.role];
                  const isHqRole = roleDef?.scope === 'Headquarters';
                  const assignedLabels = isHqRole
                    ? 'All branches (HQ scope)'
                    : u.branchIds.length === 0
                    ? 'None assigned'
                    : u.branchIds
                        .map(
                          (id) => branches.find((b) => b.branchId === id)?.name || id
                        )
                        .join(', ');

                  return (
                    <tr key={u.uid} className="hover:bg-[#F5F7F5]/65">
                      <td className="px-5 py-4">
                        <div className="min-w-[180px]">
                          <p className="font-semibold text-[#172B18]">
                            {u.displayName}
                            {u.uid === profile.uid ? ' (You)' : ''}
                          </p>
                          <p className="text-xs text-[#64748B]">{u.email}</p>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-[#172B18] whitespace-nowrap">
                        {roleDef?.label || u.role}
                      </td>
                      <td className="px-4 py-4 text-xs text-[#64748B] max-w-xs truncate">
                        {assignedLabels}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold capitalize ${
                            u.accountStatus === 'active'
                              ? 'text-[#06602B]'
                              : u.accountStatus === 'pending'
                              ? 'text-[#8A6100]'
                              : 'text-[#B91C1C]'
                          }`}
                        >
                          {u.accountStatus}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        {hq ||
                        !['super_admin', 'head_office_admin', 'general_overseer', 'branch_pastor'].includes(
                          u.role
                        ) ? (
                          <Button variant="outline" size="sm" onClick={() => openEditor(u)}>
                            Manage Access
                          </Button>
                        ) : (
                          <span className="text-[11px] font-medium text-[#64748B]">HQ Managed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Role Reference Directory */}
      <section className="glc-card p-6">
        <h2 className="text-base font-semibold text-[#172B18]">
          Default Role Matrix
        </h2>
        <p className="mt-1 text-xs text-[#64748B]">
          Role permissions are enforced by Cloud Firestore Security Rules—not merely hidden in the interface.
        </p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-4">
          {ROLE_DEFINITIONS.map((r) => (
            <div key={r.id} className="pb-3 border-b border-[#E2E8E2]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#172B18]">{r.label}</p>
                <span className="text-[11px] font-medium text-[#06602B]">
                  {r.scope}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                {r.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Edit User Access Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `Manage Access — ${editingUser.displayName}` : 'Manage Access'}
        description={editingUser?.email}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingUser(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Saving…' : 'Save Access Changes'}
            </Button>
          </>
        }
      >
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="user-role-select" className="block text-xs font-medium text-[#172B18] mb-1.5">
                Assigned Role
              </label>
              <select
                id="user-role-select"
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
              >
                {assignableRoleDefs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} ({r.scope})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="user-status-select" className="block text-xs font-medium text-[#172B18] mb-1.5">
                Account Status
              </label>
              <select
                id="user-status-select"
                value={accountStatus}
                onChange={(e) => setAccountStatus(e.target.value as AccountStatus)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B]"
              >
                <option value="active">Active</option>
                <option value="pending">Pending approval</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#172B18] mb-2">
              Authorized Branches (populated dynamically from Firestore)
            </p>
            {ROLE_MAP[role]?.scope === 'Headquarters' ? (
              <p className="text-xs text-[#64748B] bg-[#F5F7F5] border border-[#E2E8E2] rounded-lg px-3.5 py-2.5">
                Headquarters roles automatically have oversight across all existing and newly created branches.
              </p>
            ) : manageableBranches.length === 0 ? (
              <p className="text-xs text-[#64748B]">No branches available in your scope.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {manageableBranches.map((branch) => {
                  const checked = branchIds.includes(branch.branchId);
                  return (
                    <label
                      key={branch.branchId}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#06602B] bg-[#ECF4EF] text-[#172B18]'
                          : 'border-[#E2E8E2] bg-white text-[#172B18] hover:bg-[#F5F7F5]'
                      }`}
                    >
                      <input
                        type={hq ? 'checkbox' : 'radio'}
                        name={hq ? undefined : 'branch-pastor-target-branch'}
                        checked={checked}
                        onChange={() => toggleBranch(branch.branchId)}
                        className="h-4 w-4 accent-[#06602B]"
                      />
                      <span className="truncate font-medium">{branch.name}</span>
                      <span className="ml-auto text-xs text-[#64748B] tabular-nums shrink-0">
                        {branch.code}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {ROLE_MAP[role]?.scope === 'Branch' &&
              accountStatus === 'active' &&
              branchIds.length === 0 && (
                <p className="mt-2 text-xs text-[#8A6100]">
                  Warning: This active branch-scoped role has no assigned branches and will see an empty workspace until at least one branch is selected.
                </p>
              )}
          </div>

          {role === 'department_head' && (
            <div>
              <p className="text-xs font-medium text-[#172B18] mb-2">
                Assigned Departments (Department Leader scope)
              </p>
              {departments.filter((d) => branchIds.length === 0 || branchIds.includes(d.branchId)).length === 0 ? (
                <p className="text-xs text-[#64748B] bg-[#F5F7F5] border border-[#E2E8E2] rounded-lg px-3.5 py-2.5">
                  No departments created in the selected branch yet. Create or seed departments first to scope this leader.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {departments
                    .filter((d) => branchIds.length === 0 || branchIds.includes(d.branchId))
                    .map((dept) => {
                      const checked = departmentIds.includes(dept.id);
                      const deptBranch = branches.find((b) => b.branchId === dept.branchId)?.name;
                      return (
                        <label
                          key={dept.id}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#06602B] bg-[#ECF4EF] text-[#172B18]'
                              : 'border-[#E2E8E2] bg-white text-[#172B18] hover:bg-[#F5F7F5]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDepartment(dept.id)}
                            className="h-4 w-4 accent-[#06602B]"
                          />
                          <span className="truncate font-medium">{dept.name}</span>
                          {deptBranch && (
                            <span className="ml-auto text-[11px] text-[#64748B] shrink-0">
                              {deptBranch}
                            </span>
                          )}
                        </label>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-[#172B18] mb-2">
              Granular Permissions
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {PERMISSION_LABELS.filter((item) => hq || item.key !== 'canArchive').map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#E2E8E2] bg-white text-sm text-[#172B18] cursor-pointer hover:bg-[#F5F7F5]"
                >
                  <input
                    type="checkbox"
                    checked={perms[item.key]}
                    onChange={(e) =>
                      setPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#06602B]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
