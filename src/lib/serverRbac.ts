export interface CallerContext {
  role: string;
  accountStatus: string;
  branchIds: string[];
  departmentIds?: string[];
}

export const HQ_OVERSIGHT_ROLES = ['super_admin', 'head_pastor'] as const;

export const STAFF_COMM_ROLES = [
  'super_admin',
  'head_pastor',
  'branch_pastor',
  'general_secretary',
  'department_head',
] as const;

export const STAFF_LEADERSHIP_ROLES = [
  'super_admin',
  'head_pastor',
  'branch_pastor',
  'general_secretary',
] as const;

export const ADMIN_ROLES = ['super_admin', 'branch_pastor'] as const;

export const ALL_ACTIVE_ROLES = [
  'super_admin',
  'head_pastor',
  'branch_pastor',
  'financial_secretary',
  'general_secretary',
  'department_head',
  'general_member',
] as const;

export function isCallerApprovedStatus(accountStatus: string | null | undefined): boolean {
  return accountStatus === 'active' || accountStatus === 'approved';
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return role === 'super_admin';
}

export function isHeadPastorRole(role: string | null | undefined): boolean {
  return role === 'head_pastor';
}

export function isBypassAdminAccessRole(role: string | null | undefined): boolean {
  return role === 'super_admin' || role === 'head_pastor';
}

export function authorizeRoleAndBranch(
  caller: CallerContext,
  allowedRoles: readonly string[],
  targetBranchId?: string | null,
  options?: { allowAllForNonHq?: boolean }
): { allowed: boolean; reason?: string } {
  if (!isCallerApprovedStatus(caller.accountStatus)) {
    return {
      allowed: false,
      reason: 'Your account must be approved by an administrator before performing this action.',
    };
  }
  if (!allowedRoles.includes(caller.role)) {
    return {
      allowed: false,
      reason: 'Your role does not have permission to perform this action.',
    };
  }
  if (caller.role === 'super_admin' || caller.role === 'head_pastor') {
    return { allowed: true };
  }

  const branch = (targetBranchId || '').trim();
  if (!branch) {
    return {
      allowed: false,
      reason: 'A specific assigned branchId is required for non-HQ accounts.',
    };
  }
  if (branch === 'all') {
    if (options?.allowAllForNonHq && caller.branchIds.length > 0) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Church-wide (all branches) actions are restricted to the Super Administrator and Head Pastor.',
    };
  }
  if (!caller.branchIds.includes(branch)) {
    return {
      allowed: false,
      reason: 'You are not authorized to access or modify records for this branch.',
    };
  }
  return { allowed: true };
}

export function authorizeDepartmentAccess(
  caller: CallerContext,
  departmentId?: string | null
): { allowed: boolean; reason?: string } {
  if (!isCallerApprovedStatus(caller.accountStatus)) {
    return { allowed: false, reason: 'Account approval required.' };
  }
  const dept = (departmentId || '').trim();
  if (/^dept-[a-z0-9_-]+-new-converts$/i.test(dept)) {
    return { allowed: true };
  }
  if (
    caller.role === 'super_admin' ||
    caller.role === 'head_pastor' ||
    caller.role === 'branch_pastor' ||
    caller.role === 'general_secretary'
  ) {
    return { allowed: true };
  }
  if (caller.role === 'department_head') {
    const assigned = (caller.departmentIds || []).filter(Boolean);
    if (assigned.length === 0) {
      return { allowed: true };
    }
    if (!dept || !assigned.includes(dept)) {
      return {
        allowed: false,
        reason: 'Department Leaders may only manage their assigned department(s).',
      };
    }
    return { allowed: true };
  }
  return { allowed: false, reason: 'Role is not authorized for department operations.' };
}

export function authorizeCommunicationDispatch(
  caller: CallerContext,
  args: { branchId?: string | null; audienceType?: string | null; departmentId?: string | null }
): { allowed: boolean; reason?: string } {
  const base = authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, args.branchId);
  if (!base.allowed) return base;

  if (caller.role === 'department_head') {
    if (args.audienceType !== 'department') {
      return {
        allowed: false,
        reason: 'Department Leaders may only send communications to a specific department.',
      };
    }
    const deptPerm = authorizeDepartmentAccess(caller, args.departmentId);
    if (!deptPerm.allowed) return deptPerm;
  }

  return { allowed: true };
}

export function authorizeProfilePhotoMutation(
  caller: CallerContext,
  callerUid: string,
  target: { ownerType: string; ownerId: string; branchId?: string }
): { allowed: boolean; reason?: string } {
  if (!isCallerApprovedStatus(caller.accountStatus)) {
    return {
      allowed: false,
      reason: 'Your account must be approved by an administrator before uploading profile photos.',
    };
  }
  if (target.ownerType === 'user') {
    if (target.ownerId === callerUid || caller.role === 'super_admin') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Only the account owner or the Super Administrator can manage this user photograph.',
    };
  }
  if (target.ownerType === 'member') {
    return authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, target.branchId);
  }
  return { allowed: false, reason: 'Invalid profile photo target type.' };
}
