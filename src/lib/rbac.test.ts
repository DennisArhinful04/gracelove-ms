import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canApproveUser,
  canBypassAdminAccessPassword,
  canChangeBranchStatus,
  canConfigureAdminAccess,
  canCreateBranch,
  canEditBranch,
  canEditChurchSettings,
  canManageAnnouncements,
  canManageCommunications,
  canManageDepartmentEmails,
  canManageUsers,
  canRecordAttendance,
  canViewAdminAccessAuditLogs,
  canViewAllBranches,
  canViewDepartments,
  canViewExecutiveReports,
  canViewFinance,
  canVoidFinanceEntry,
  getAccessibleBranches,
  getAssignableRoles,
  getSelectableHeaderBranches,
  isActiveAccount,
  isApprovedStatus,
  isHeadPastor,
  isSuperAdmin,
} from './rbac';
import type { Branch, UserProfile } from '../types/chms';

const branches: Branch[] = [
  { branchId: 'duase', churchId: 'gracelove-chapel', name: 'Duase Branch', code: 'GLC-DUS', status: 'active', createdBy: 'a', createdAt: null, updatedAt: null },
  { branchId: 'knust', churchId: 'gracelove-chapel', name: 'KNUST Branch', code: 'GLC-KNS', status: 'active', createdBy: 'a', createdAt: null, updatedAt: null },
  { branchId: 'tema', churchId: 'gracelove-chapel', name: 'Tema Branch', code: 'GLC-TEM', status: 'archived', createdBy: 'a', createdAt: null, updatedAt: null },
];

const baseUser: UserProfile = {
  uid: 'u1',
  churchId: 'gracelove-chapel',
  displayName: 'Test User',
  email: 'user@example.com',
  role: 'general_member',
  accountStatus: 'pending',
  branchIds: [],
  canView: false,
  canCreate: false,
  canEdit: false,
  canApprove: false,
  canExport: false,
  canArchive: false,
  createdAt: null,
  updatedAt: null,
};

test('Super Administrator (super_admin) has full church-wide authority across all branches', () => {
  const admin: UserProfile = { ...baseUser, role: 'super_admin', accountStatus: 'active' };
  assert.equal(isSuperAdmin(admin), true);
  assert.equal(isHeadPastor(admin), false);
  assert.equal(canBypassAdminAccessPassword(admin), true);
  assert.equal(canConfigureAdminAccess(admin), true);
  assert.equal(canViewAdminAccessAuditLogs(admin), true);
  assert.equal(canCreateBranch(admin), true);
  assert.equal(canChangeBranchStatus(admin), true);
  assert.equal(canManageUsers(admin), true);
  assert.equal(canViewAllBranches(admin), true);
  assert.equal(getAccessibleBranches(admin, branches).length, 3);
  assert.equal(getSelectableHeaderBranches(admin, branches).length, 2);
  assert.deepEqual(getAssignableRoles(admin), [
    'super_admin',
    'head_pastor',
    'branch_pastor',
    'financial_secretary',
    'general_secretary',
    'department_head',
    'general_member',
  ]);
});

test('Head Pastor (head_pastor) has church-wide oversight without Super Administrator system privileges', () => {
  const headPastor: UserProfile = {
    ...baseUser,
    uid: 'hp-1',
    role: 'head_pastor',
    accountStatus: 'active',
    canView: true,
    canCreate: true,
    canEdit: true,
    canApprove: true,
    canExport: true,
  };
  assert.equal(isHeadPastor(headPastor), true);
  assert.equal(isSuperAdmin(headPastor), false);
  assert.equal(canBypassAdminAccessPassword(headPastor), true);
  assert.equal(canViewAllBranches(headPastor), true);
  assert.equal(getAccessibleBranches(headPastor, branches).length, 3);
  assert.equal(canViewDepartments(headPastor), true);
  assert.equal(canViewFinance(headPastor), true);
  assert.equal(canViewExecutiveReports(headPastor), true);
  assert.equal(canManageAnnouncements(headPastor), true);

  // Strictly blocked from Super Administrator-only authority
  assert.equal(canConfigureAdminAccess(headPastor), false);
  assert.equal(canViewAdminAccessAuditLogs(headPastor), false);
  assert.equal(canEditChurchSettings(headPastor), false);
  assert.equal(canCreateBranch(headPastor), false);
  assert.equal(canChangeBranchStatus(headPastor), false);
  assert.equal(canManageUsers(headPastor), false);
  assert.equal(canVoidFinanceEntry(headPastor), false);
  assert.deepEqual(getAssignableRoles(headPastor), []);

  // Branch Pastor cannot approve or modify Head Pastor accounts
  const branchPastor: UserProfile = { ...baseUser, uid: 'bp-1', role: 'branch_pastor', accountStatus: 'active', branchIds: ['duase'] };
  assert.equal(canApproveUser(branchPastor, headPastor), false);
});

test('Branch Pastor only sees and edits assigned non-archived branches and assigns local roles', () => {
  const branchPastor: UserProfile = {
    ...baseUser,
    role: 'branch_pastor',
    accountStatus: 'active',
    branchIds: ['duase', 'tema'],
    canView: true,
    canCreate: true,
    canEdit: true,
    canApprove: true,
  };
  assert.equal(canViewAllBranches(branchPastor), false);
  assert.equal(canCreateBranch(branchPastor), false);
  assert.equal(canChangeBranchStatus(branchPastor), false);
  assert.equal(canManageUsers(branchPastor), true);
  assert.deepEqual(getAssignableRoles(branchPastor), [
    'financial_secretary',
    'general_secretary',
    'department_head',
    'general_member',
  ]);
  assert.deepEqual(
    getAccessibleBranches(branchPastor, branches).map((b) => b.branchId),
    ['duase', 'tema']
  );
  assert.equal(canEditBranch(branchPastor, branches[0]), true); // duase active
  assert.equal(canEditBranch(branchPastor, branches[1]), false); // knust unassigned
  assert.equal(canEditBranch(branchPastor, branches[2]), false); // tema archived
});

test('Financial Secretary, General Secretary, and Department Leader enforce clean separation of duties', () => {
  const finSec: UserProfile = {
    ...baseUser,
    role: 'financial_secretary',
    accountStatus: 'active',
    branchIds: ['duase'],
    canView: true,
    canCreate: true,
    canEdit: true,
  };
  assert.equal(canViewFinance(finSec), true);
  assert.equal(canViewDepartments(finSec), false);
  assert.equal(canManageAnnouncements(finSec), false);
  assert.equal(canManageDepartmentEmails(finSec), false);

  const genSec: UserProfile = {
    ...finSec,
    role: 'general_secretary',
  };
  assert.equal(canViewFinance(genSec), false);
  assert.equal(canViewDepartments(genSec), true);
  assert.equal(canRecordAttendance(genSec), true);
  assert.equal(canManageAnnouncements(genSec), true);

  const deptHead: UserProfile = {
    ...finSec,
    role: 'department_head',
    departmentIds: ['dept-choir'],
  };
  assert.equal(canViewFinance(deptHead), false);
  assert.equal(canRecordAttendance(deptHead), true);
  assert.equal(canManageDepartmentEmails(deptHead, 'dept-choir'), true);
  assert.equal(canManageDepartmentEmails(deptHead, 'dept-ushers'), false);
});

test('pending, rejected, or suspended accounts have zero branch access even with stale role', () => {
  for (const status of ['pending', 'rejected', 'suspended'] as const) {
    const blocked: UserProfile = {
      ...baseUser,
      role: 'super_admin',
      accountStatus: status,
      branchIds: ['duase'],
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
    };
    assert.equal(isApprovedStatus(status), false);
    assert.equal(isActiveAccount(blocked), false);
    assert.equal(canCreateBranch(blocked), false);
    assert.equal(canManageUsers(blocked), false);
    assert.equal(canViewAllBranches(blocked), false);
    assert.equal(getAccessibleBranches(blocked, branches).length, 0);
    assert.equal(canEditBranch(blocked, branches[0]), false);
    assert.equal(canViewFinance(blocked), false);
    assert.equal(canManageCommunications(blocked), false);
  }
});

test('approved accounts share full active access and canApproveUser prevents self-approval and privilege escalation', () => {
  const approvedAdmin: UserProfile = { ...baseUser, uid: 'admin-1', role: 'super_admin', accountStatus: 'approved' };
  const branchPastor: UserProfile = { ...baseUser, uid: 'bp-1', role: 'branch_pastor', accountStatus: 'approved', branchIds: ['duase'] };
  const otherPastor: UserProfile = { ...baseUser, uid: 'bp-2', role: 'branch_pastor', accountStatus: 'active', branchIds: ['knust'] };
  const pendingUser: UserProfile = { ...baseUser, uid: 'pending-1', role: 'general_member', accountStatus: 'pending' };
  const genSec: UserProfile = { ...baseUser, uid: 'gs-1', role: 'general_secretary', accountStatus: 'active', branchIds: ['duase'] };

  assert.equal(isApprovedStatus('active'), true);
  assert.equal(isApprovedStatus('approved'), true);
  assert.equal(isActiveAccount(approvedAdmin), true);
  assert.equal(canCreateBranch(approvedAdmin), true);
  assert.equal(canManageUsers(branchPastor), true);

  // Self-approval/self-rejection is strictly blocked for everyone
  assert.equal(canApproveUser(approvedAdmin, approvedAdmin), false);
  assert.equal(canApproveUser(branchPastor, branchPastor), false);

  // Head Pastor can approve/manage anyone else
  assert.equal(canApproveUser(approvedAdmin, pendingUser), true);
  assert.equal(canApproveUser(approvedAdmin, otherPastor), true);

  // Branch Pastor cannot approve/manage super_admin or branch_pastor
  assert.equal(canApproveUser(branchPastor, approvedAdmin), false);
  assert.equal(canApproveUser(branchPastor, otherPastor), false);
  assert.equal(canApproveUser(branchPastor, pendingUser), true);
  assert.equal(canApproveUser(branchPastor, genSec), true);

  // Non-admin roles cannot approve anyone
  assert.equal(canApproveUser(genSec, pendingUser), false);
});
