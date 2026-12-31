import type { Branch, UserProfile, UserRole } from '../types/chms';

const HQ_ADMIN_ROLES: ReadonlySet<UserRole> = new Set(['super_admin']);

const FINANCE_ROLES: ReadonlySet<UserRole> = new Set([
  'financial_secretary',
  'branch_pastor',
]);

const LOCAL_ASSIGNABLE_ROLES: UserRole[] = [
  'financial_secretary',
  'general_secretary',
  'department_head',
  'general_member',
];

const HQ_ASSIGNABLE_ROLES: UserRole[] = [
  'super_admin',
  'branch_pastor',
  'financial_secretary',
  'general_secretary',
  'department_head',
  'general_member',
];

export function isApprovedStatus(status?: string | null): boolean {
  return status === 'active' || status === 'approved';
}

export function isActiveAccount(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isApprovedStatus(user.accountStatus));
}

export function isHQAdmin(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && HQ_ADMIN_ROLES.has(user.role));
}

export function isHQViewer(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function isBranchPastor(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && user.role === 'branch_pastor');
}

export function isFinancialSecretary(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && user.role === 'financial_secretary');
}

export function isGeneralSecretary(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && user.role === 'general_secretary');
}

export function isDepartmentLeader(user: UserProfile | null | undefined): boolean {
  return Boolean(user && isActiveAccount(user) && user.role === 'department_head');
}

export function canCreateBranch(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canChangeBranchStatus(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canManageUsers(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user) || isBranchPastor(user);
}

export function canAssignLocalRoles(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user) || isBranchPastor(user);
}

export function canApproveUser(
  actor: UserProfile | null | undefined,
  target: UserProfile | null | undefined
): boolean {
  if (!actor || !target || !isActiveAccount(actor)) return false;
  // Never allow self-approval or self-rejection
  if (actor.uid === target.uid) return false;
  if (HQ_ADMIN_ROLES.has(actor.role)) return true;
  if (actor.role === 'branch_pastor') {
    return !['super_admin', 'branch_pastor'].includes(target.role);
  }
  return false;
}

export function getAssignableRoles(actor: UserProfile | null | undefined): UserRole[] {
  if (!actor || !isActiveAccount(actor)) return [];
  if (HQ_ADMIN_ROLES.has(actor.role)) {
    return HQ_ASSIGNABLE_ROLES;
  }
  if (actor.role === 'branch_pastor') {
    return LOCAL_ASSIGNABLE_ROLES;
  }
  return [];
}

export function canEditChurchSettings(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canEditBranch(user: UserProfile | null | undefined, branch: Branch): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  if (
    user.role === 'branch_pastor' &&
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
  if (HQ_ADMIN_ROLES.has(user.role)) return allBranches;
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

export function canManageMembers(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_pastor' || user.role === 'general_secretary') &&
    (user.canCreate || user.canEdit)
  );
}

export function canManageRegistrationBatches(user: UserProfile | null | undefined): boolean {
  return canManageMembers(user);
}

export function canViewDepartments(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return user.role !== 'general_member';
}

export function canAccessDepartment(
  user: UserProfile | null | undefined,
  departmentId: string
): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  if (user.role === 'branch_pastor' || user.role === 'general_secretary') {
    return true;
  }
  if (user.role === 'department_head') {
    const assigned = user.departmentIds || [];
    return assigned.length === 0 || assigned.includes(departmentId);
  }
  return false;
}

export function canViewPastoralNotes(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  return (
    HQ_ADMIN_ROLES.has(user.role) ||
    user.role === 'branch_pastor' ||
    user.role === 'general_secretary'
  );
}

export function canManageDepartmentEmails(
  user: UserProfile | null | undefined,
  departmentId?: string
): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  if (user.role === 'branch_pastor' || user.role === 'general_secretary') {
    return user.canCreate || user.canEdit;
  }
  if (user.role === 'department_head' && (user.canCreate || user.canEdit)) {
    if (!departmentId) return true;
    return canAccessDepartment(user, departmentId);
  }
  return false;
}

export function canManageCommunications(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_pastor' ||
      user.role === 'general_secretary' ||
      user.role === 'department_head') &&
    (user.canCreate || user.canEdit)
  );
}

export function canRecordAttendance(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_pastor' ||
      user.role === 'general_secretary' ||
      user.role === 'department_head') &&
    user.canCreate
  );
}

export function canViewFinance(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (user.role === 'general_secretary' || user.role === 'department_head') {
    return false;
  }
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return FINANCE_ROLES.has(user.role) && user.canView;
}

export function canCreateFinanceEntry(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return FINANCE_ROLES.has(user.role) && user.canCreate;
}

export function canApproveFinanceEntry(
  user: UserProfile | null | undefined,
  createdByUid?: string
): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  if (createdByUid && user.uid === createdByUid) return false;
  return FINANCE_ROLES.has(user.role) && user.canApprove;
}

export function canVoidFinanceEntry(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canManageAnnouncements(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (isFinancialSecretary(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_pastor' ||
      user.role === 'general_secretary' ||
      user.role === 'department_head') &&
    (user.canCreate || user.canEdit)
  );
}

export function canPublishChurchWideAnnouncement(user: UserProfile | null | undefined): boolean {
  return isHQAdmin(user);
}

export function canViewExecutiveReports(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return user.canView && user.role !== 'general_member';
}

export function canManageFollowUpTemplates(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return (
    (user.role === 'branch_pastor' || user.role === 'general_secretary') &&
    (user.canCreate || user.canEdit)
  );
}

export function canViewInactivityAlerts(user: UserProfile | null | undefined): boolean {
  if (!user || !isActiveAccount(user)) return false;
  if (HQ_ADMIN_ROLES.has(user.role)) return true;
  return user.role === 'branch_pastor' || user.role === 'general_secretary';
}

