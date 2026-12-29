import type { Branch, UserProfile, UserRole } from '../types/chms';

const HQ_ADMIN_ROLES: ReadonlySet<UserRole> = new Set([
  'super_admin',
  'head_office_admin',
]);

const HQ_VIEWER_ROLES: ReadonlySet<UserRole> = new Set([
  'super_admin',
  'head_office_admin',
  'general_overseer',
]);

export function isActiveAccount(user: UserProfile | null | undefined): boolean {
  return Boolean(user && user.accountStatus === 'active');
}

export function isHQAdmin(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && HQ_ADMIN_ROLES.has(user.role));
}

export function isHQViewer(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && HQ_VIEWER_ROLES.has(user.role));
}

export function canCreateBranch(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canChangeBranchStatus(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canManageUsers(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canEditChurchSettings(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canEditBranch(user: UserProfile | null | undefined, branch: Branch): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  if (
    (user.role === 'branch_admin' || user.role === 'branch_pastor') &&
    user.canEdit &&
    branch.status !== 'archived' &&
    user.branchIds.includes(branch.branchId)
  ) {
    return true;
  }
  return false;
}

export function canViewAllBranches(user: UserProfile | null | undefined): boolean {
  return isHQViewer(user);
}

export function getAccessibleBranches(
  user: UserProfile | null | undefined,
  allBranches: Branch[]
): Branch[] {
  if (!user || !isActiveAccount(user)) return [];
  if (HQ_VIEWER_ROLES.has(user.role)) return allBranches;
  const assigned = new Set(user.branchIds);
  return allBranches.filter((b) => assigned.has(b.branchId));
}

export function getSelectableHeaderBranches(
  user: UserProfile | null | undefined,
  allBranches: Branch[]
): Branch[] {
  return getAccessibleBranches(user, allBranches).filter((b) => b.status !== 'archived');
}

export function canExportData(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  return isHQAdmin(user) || user.canExport;
}

// Phase 3 & Phase 4 operational permissions (mirroring firestore.rules)
export function canManageMembers(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_admin' || user.role === 'branch_pastor') &&
    (user.canCreate || user.canEdit)
  );
}

export function canRecordAttendance(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_admin' ||
      user.role === 'branch_pastor' ||
      user.role === 'attendance_officer' ||
      user.role === 'department_head') &&
    user.canCreate
  );
}

export function canViewFinance(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_VIEWER_ROLES.has(user.role)) return true;
  return (
    (user.role === 'treasurer' ||
      user.role === 'branch_admin' ||
      user.role === 'branch_pastor') &&
    user.canView
  );
}

export function canCreateFinanceEntry(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'treasurer' || user.role === 'branch_admin' || user.role === 'branch_pastor') &&
    user.canCreate
  );
}

export function canApproveFinanceEntry(
  user: UserProfile | null | undefined,
  createdByUid?: string
): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  // Segregation of duties for non-HQ roles: cannot approve own submitted transaction
  if (createdByUid && user.uid === createdByUid) return false;
  return (
    (user.role === 'branch_pastor' ||
      user.role === 'branch_admin' ||
      user.role === 'treasurer') &&
    user.canApprove
  );
}

export function canVoidFinanceEntry(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

// Phase 5 permissions (mirroring firestore.rules)
export function canManageAnnouncements(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_admin' || user.role === 'branch_pastor') &&
    (user.canCreate || user.canEdit)
  );
}

export function canPublishChurchWideAnnouncement(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canViewExecutiveReports(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_VIEWER_ROLES.has(user.role)) return true;
  return user.canView && user.role !== 'general_member';
}
