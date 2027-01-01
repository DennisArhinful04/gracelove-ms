import { useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, Shield, ShieldBan, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PENDING_MEMBER_ROLE_DEFINITION, ROLE_DEFINITIONS, ROLE_MAP } from '../../lib/constants';
import {
  canApproveUser,
  canManageUsers,
  getAssignableRoles,
  isApprovedStatus,
  isHQAdmin,
} from '../../lib/rbac';
import { formatTimestamp } from '../../lib/utils';
import {
  removeUserProfilePhoto,
  saveUserProfilePhoto,
} from '../../services/profilePhotoService';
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
import { ProfilePhotoUploader } from '../ui/ProfilePhotoUploader';
import { SaasPageHeader } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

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
      reason?: string;
      branchNames?: string[];
    } & Record<PermissionKey, boolean>
  ) => Promise<void>;
}

type StatusTab = 'pending' | 'approved' | 'rejected' | 'suspended';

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
  const assignableRoleDefs = [
    ...ROLE_DEFINITIONS,
    PENDING_MEMBER_ROLE_DEFINITION,
  ].filter((r) => assignableRoleIds.includes(r.id));
  const manageableBranches = hq
    ? branches
    : branches.filter((b) => profile.branchIds.includes(b.branchId));

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let suspended = 0;
    for (const u of users) {
      if (u.accountStatus === 'pending') pending += 1;
      else if (isApprovedStatus(u.accountStatus)) approved += 1;
      else if (u.accountStatus === 'rejected') rejected += 1;
      else if (u.accountStatus === 'suspended') suspended += 1;
    }
    return { pending, approved, rejected, suspended };
  }, [users]);

  const [statusTab, setStatusTab] = useState<StatusTab>(
    counts.pending > 0 ? 'pending' : 'approved'
  );

  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [modalIntent, setModalIntent] = useState<'manage' | 'approve'>('manage');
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

  // Separate quick Reject / Suspend modal state with optional reason
  const [decisionUser, setDecisionUser] = useState<UserProfile | null>(null);
  const [decisionType, setDecisionType] = useState<'reject' | 'suspend'>('reject');
  const [decisionReason, setDecisionReason] = useState('');

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (statusTab === 'approved') return isApprovedStatus(u.accountStatus);
      return u.accountStatus === statusTab;
    });
  }, [users, statusTab]);

  const openEditor = (user: UserProfile, intent: 'manage' | 'approve' = 'manage') => {
    setEditingUser(user);
    setModalIntent(intent);
    const initialRole =
      intent === 'approve' && user.role === 'general_member' ? 'general_secretary' : user.role;
    setRole(initialRole);
    setAccountStatus(intent === 'approve' ? 'approved' : user.accountStatus);
    setBranchIds(
      hq
        ? user.branchIds?.length
          ? user.branchIds
          : intent === 'approve' && branches.length > 0 && ROLE_MAP[initialRole]?.scope === 'Branch'
          ? [branches[0].branchId]
          : []
        : (user.branchIds?.length
            ? user.branchIds.filter((id) => profile.branchIds.includes(id))
            : profile.branchIds
          ).slice(0, 1)
    );
    setDepartmentIds(user.departmentIds || []);
    if (intent === 'approve') {
      const defaults = ROLE_MAP[initialRole]?.defaultPermissions;
      setPerms(
        defaults
          ? { ...defaults }
          : {
              canView: true,
              canCreate: false,
              canEdit: false,
              canApprove: false,
              canExport: false,
              canArchive: false,
            }
      );
    } else {
      setPerms({
        canView: user.canView,
        canCreate: user.canCreate,
        canEdit: user.canEdit,
        canApprove: user.canApprove,
        canExport: user.canExport,
        canArchive: user.canArchive,
      });
    }
  };

  const openDecisionModal = (user: UserProfile, type: 'reject' | 'suspend') => {
    setDecisionUser(user);
    setDecisionType(type);
    setDecisionReason('');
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

  const resolveBranchNames = (ids: string[]) =>
    ids.map((id) => branches.find((b) => b.branchId === id)?.name || id);

  const handleSave = async () => {
    if (!editingUser) return;
    setSaving(true);
    try {
      await onSaveUserAccess(editingUser, {
        role,
        accountStatus,
        branchIds,
        departmentIds: role === 'department_head' ? departmentIds : [],
        branchNames: resolveBranchNames(branchIds),
        ...perms,
      });
      setEditingUser(null);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDecision = async () => {
    if (!decisionUser) return;
    setSaving(true);
    try {
      await onSaveUserAccess(decisionUser, {
        role: decisionUser.role,
        accountStatus: decisionType === 'reject' ? 'rejected' : 'suspended',
        branchIds: decisionUser.branchIds || [],
        departmentIds: decisionUser.departmentIds || [],
        reason: decisionReason.trim(),
        branchNames: resolveBranchNames(decisionUser.branchIds || []),
        canView: false,
        canCreate: false,
        canEdit: false,
        canApprove: false,
        canExport: false,
        canArchive: false,
      });
      setDecisionUser(null);
      setDecisionReason('');
    } finally {
      setSaving(false);
    }
  };

  if (!allowed) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172B18] dark:text-[#EFF6F1]">
            Users & Access
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            Role-based access control and multi-branch permissions.
          </p>
        </div>

        <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-10 text-center max-w-2xl">
          <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] flex items-center justify-center">
            <Shield className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
            Restricted to Super Administrators &amp; Branch Pastors
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            In accordance with branch isolation and Ghana’s Data Protection Act, 2012 (Act 843),
            user directory records and permission assignments are restricted to Super Administrators
            and Branch Pastors managing local roles within their assigned branch.
          </p>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: StatusTab; label: string; count: number; highlight?: boolean }> = [
    { id: 'pending', label: 'Pending', count: counts.pending, highlight: counts.pending > 0 },
    { id: 'approved', label: 'Approved / Active', count: counts.approved },
    { id: 'rejected', label: 'Rejected', count: counts.rejected },
    { id: 'suspended', label: 'Suspended', count: counts.suspended },
  ];

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[
          { label: 'Dashboard' },
          { label: 'Account Access & Roles' },
        ]}
        title="Account Access & Roles"
        description={
          hq
            ? 'Review pending registrations, deliberately approve accounts with roles and branches, or suspend/reject unauthorized access.'
            : 'Review pending users and assign or revoke local roles strictly within your assigned branch.'
        }
        actions={
          <Button variant="outline" size="md" onClick={() => void onRefresh()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh Users
          </Button>
        }
      />

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8E2] dark:border-[#20372A] pb-2">
        {tabs.map((t) => {
          const active = statusTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#06602B] text-white'
                  : 'bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#264232] text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`tabular-nums px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : t.highlight
                    ? 'bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29]'
                    : 'bg-[#F5F7F5] dark:bg-[#15241B] text-[#64748B] dark:text-[#9BB0A3]'
                }`}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Users Table */}
      <div className="glc-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="h-6 w-6 text-[#64748B] dark:text-[#9BB0A3] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">
              No {statusTab} accounts found
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              {statusTab === 'pending'
                ? 'New users who sign in will appear here awaiting your approval.'
                : 'Accounts moved to this status will be listed here.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5">User</th>
                  <th className="px-4 py-3.5">Role</th>
                  <th className="px-4 py-3.5">Assigned Branches</th>
                  <th className="px-4 py-3.5">Details / Registered</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {filteredUsers.map((u) => {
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
                  const canAct = canApproveUser(profile, u);
                  const isSelf = u.uid === profile.uid;

                  const detailText =
                    u.accountStatus === 'rejected' && u.rejectionReason
                      ? `Reason: ${u.rejectionReason}`
                      : u.accountStatus === 'suspended' && u.suspendedReason
                      ? `Reason: ${u.suspendedReason}`
                      : u.approvedByName && isApprovedStatus(u.accountStatus)
                      ? `Approved by ${u.approvedByName}`
                      : formatTimestamp(u.createdAt) || '—';

                  return (
                    <tr key={u.uid} className="hover:bg-[#F5F7F5]/65 dark:hover:bg-[#15241B]/70">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <UserAvatar
                            src={u.photoURL}
                            name={u.displayName}
                            seed={u.uid}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                              {u.displayName}
                              {isSelf ? ' (You)' : ''}
                            </p>
                            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                        {roleDef?.label || u.role}
                      </td>
                      <td className="px-4 py-4 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-xs truncate">
                        {assignedLabels}
                      </td>
                      <td className="px-4 py-4 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-[220px] truncate" title={detailText}>
                        {detailText}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        {!canAct ? (
                          <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">
                            {isSelf ? 'Your account' : 'HQ Managed'}
                          </span>
                        ) : u.accountStatus === 'pending' ? (
                          <div className="inline-flex items-center gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => openEditor(u, 'approve')}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openDecisionModal(u, 'reject')}
                            >
                              <XCircle className="h-3.5 w-3.5 text-[#B91C1C] dark:text-[#FCA5A5]" />
                              Reject
                            </Button>
                          </div>
                        ) : isApprovedStatus(u.accountStatus) ? (
                          <div className="inline-flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => openEditor(u, 'manage')}>
                              Manage
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openDecisionModal(u, 'suspend')}
                            >
                              <ShieldBan className="h-3.5 w-3.5 text-[#B91C1C] dark:text-[#FCA5A5]" />
                              Suspend
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => openEditor(u, 'approve')}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve / Restore
                            </Button>
                          </div>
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
        <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
          Default Role Matrix
        </h2>
        <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
          Role permissions and pending-user locks are enforced by Cloud Firestore Security Rules and backend verification—not merely hidden in the interface.
        </p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-4">
          {ROLE_DEFINITIONS.map((r) => (
            <div key={r.id} className="pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">{r.label}</p>
                <span className="text-[11px] font-medium text-[#06602B] dark:text-[#5EE094]">
                  {r.scope}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                {r.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Approve / Manage User Access Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={
          editingUser
            ? modalIntent === 'approve'
              ? `Approve Account — ${editingUser.displayName}`
              : `Manage Access — ${editingUser.displayName}`
            : 'Manage Access'
        }
        description={editingUser?.email}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingUser(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving
                ? 'Saving…'
                : modalIntent === 'approve'
                ? 'Confirm Approval'
                : 'Save Access Changes'}
            </Button>
          </>
        }
      >
        <div className="space-y-6">
          {editingUser && (hq || editingUser.uid === profile.uid) && (
            <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-4">
              <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-3">
                Account Photograph
              </p>
              <ProfilePhotoUploader
                name={editingUser.displayName}
                currentPhotoURL={editingUser.photoURL}
                currentStoragePath={editingUser.photoStoragePath}
                size="lg"
                ownerType="user"
                ownerId={editingUser.uid}
                compact
                onUploaded={async ({ photoURL, photoStoragePath }) => {
                  await saveUserProfilePhoto({
                    actor: profile,
                    targetUser: editingUser,
                    photoURL,
                    photoStoragePath,
                  });
                  setEditingUser((prev) =>
                    prev ? { ...prev, photoURL, photoStoragePath } : prev
                  );
                  await onRefresh();
                  toast.success(`Updated photograph for ${editingUser.displayName}.`);
                }}
                onRemoved={async () => {
                  await removeUserProfilePhoto({
                    actor: profile,
                    targetUser: editingUser,
                  });
                  setEditingUser((prev) =>
                    prev ? { ...prev, photoURL: '', photoStoragePath: '' } : prev
                  );
                  await onRefresh();
                  toast.success(`Removed photograph for ${editingUser.displayName}.`);
                }}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="user-role-select" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Assigned Role
              </label>
              <select
                id="user-role-select"
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              >
                {assignableRoleDefs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} ({r.scope})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="user-status-select" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
                Account Status
              </label>
              <select
                id="user-status-select"
                value={accountStatus}
                onChange={(e) => setAccountStatus(e.target.value as AccountStatus)}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
              >
                <option value="approved">Approved</option>
                <option value="active">Active (Legacy Approved)</option>
                <option value="pending">Pending approval</option>
                <option value="rejected">Rejected</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">
              Authorized Branches
            </p>
            {ROLE_MAP[role]?.scope === 'Headquarters' ? (
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-lg px-3.5 py-2.5">
                Headquarters roles automatically have oversight across all existing and newly created branches.
              </p>
            ) : manageableBranches.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">No branches available in your scope.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {manageableBranches.map((branch) => {
                  const checked = branchIds.includes(branch.branchId);
                  return (
                    <label
                      key={branch.branchId}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#06602B] dark:border-[#5EE094] bg-[#ECF4EF] dark:bg-[#172B1F] text-[#172B18] dark:text-[#EFF6F1]'
                          : 'border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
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
                      <span className="ml-auto text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums shrink-0">
                        {branch.code}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {ROLE_MAP[role]?.scope === 'Branch' &&
              isApprovedStatus(accountStatus) &&
              branchIds.length === 0 && (
                <p className="mt-2 text-xs text-[#8A6100] dark:text-[#FEBF29]">
                  Warning: This approved branch-scoped role has no assigned branches and will see an empty workspace until at least one branch is selected.
                </p>
              )}
          </div>

          {role === 'department_head' && (
            <div>
              <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">
                Assigned Departments (Department Leader scope)
              </p>
              {departments.filter((d) => branchIds.length === 0 || branchIds.includes(d.branchId)).length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-lg px-3.5 py-2.5">
                  No departments created in the selected branch yet.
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
                              ? 'border-[#06602B] dark:border-[#5EE094] bg-[#ECF4EF] dark:bg-[#172B1F] text-[#172B18] dark:text-[#EFF6F1]'
                              : 'border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]'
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
                            <span className="ml-auto text-[11px] text-[#64748B] dark:text-[#9BB0A3] shrink-0">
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
            <p className="text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-2">
              Granular Permissions
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {PERMISSION_LABELS.filter((item) => hq || item.key !== 'canArchive').map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-sm text-[#172B18] dark:text-[#EFF6F1] cursor-pointer hover:bg-[#F5F7F5] dark:hover:bg-[#15241B]"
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

      {/* Reject / Suspend Confirmation Modal with Optional Reason */}
      <Modal
        open={Boolean(decisionUser)}
        onClose={() => setDecisionUser(null)}
        title={
          decisionType === 'reject'
            ? `Reject Access Request — ${decisionUser?.displayName || ''}`
            : `Suspend Account — ${decisionUser?.displayName || ''}`
        }
        description={decisionUser?.email}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setDecisionUser(null)} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmDecision()}
              disabled={saving}
            >
              {saving
                ? 'Saving…'
                : decisionType === 'reject'
                ? 'Confirm Reject'
                : 'Confirm Suspend'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            {decisionType === 'reject'
              ? 'This user will remain blocked from accessing any church records or modules and will see the rejection notice below when signed in.'
              : 'This user will immediately lose access to all church records and modules until restored by an administrator.'}
          </p>
          <div>
            <label htmlFor="decision-reason-input" className="block text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] mb-1.5">
              Reason (optional, shown to user)
            </label>
            <textarea
              id="decision-reason-input"
              rows={3}
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
              placeholder={
                decisionType === 'reject'
                  ? 'e.g., Unrecognized email — please register with your church contact email.'
                  : 'e.g., Role transition — contact your Branch Pastor for updated access.'
              }
              maxLength={260}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
