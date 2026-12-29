import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canChangeBranchStatus,
  canCreateBranch,
  canEditBranch,
  canManageUsers,
  canViewAllBranches,
  getAccessibleBranches,
  getSelectableHeaderBranches,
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

test('super_admin has full church-wide authority', () => {
  const admin: UserProfile = { ...baseUser, role: 'super_admin', accountStatus: 'active' };
  assert.equal(canCreateBranch(admin), true);
  assert.equal(canChangeBranchStatus(admin), true);
  assert.equal(canManageUsers(admin), true);
  assert.equal(canViewAllBranches(admin), true);
  assert.equal(getAccessibleBranches(admin, branches).length, 3);
  assert.equal(getSelectableHeaderBranches(admin, branches).length, 2);
});

test('general_overseer can view all branches but cannot create or mutate users', () => {
  const overseer: UserProfile = { ...baseUser, role: 'general_overseer', accountStatus: 'active' };
  assert.equal(canViewAllBranches(overseer), true);
  assert.equal(canCreateBranch(overseer), false);
  assert.equal(canManageUsers(overseer), false);
  assert.equal(canEditBranch(overseer, branches[0]), false);
});

test('branch_admin only sees and edits assigned non-archived branches', () => {
  const branchAdmin: UserProfile = {
    ...baseUser,
    role: 'branch_admin',
    accountStatus: 'active',
    branchIds: ['duase', 'tema'],
    canView: true,
    canEdit: true,
  };
  assert.equal(canViewAllBranches(branchAdmin), false);
  assert.equal(canCreateBranch(branchAdmin), false);
  assert.equal(canChangeBranchStatus(branchAdmin), false);
  assert.deepEqual(
    getAccessibleBranches(branchAdmin, branches).map((b) => b.branchId),
    ['duase', 'tema']
  );
  assert.equal(canEditBranch(branchAdmin, branches[0]), true); // duase active
  assert.equal(canEditBranch(branchAdmin, branches[1]), false); // knust unassigned
  assert.equal(canEditBranch(branchAdmin, branches[2]), false); // tema archived
});

test('pending or suspended accounts have zero branch access even with stale role', () => {
  const suspended: UserProfile = {
    ...baseUser,
    role: 'super_admin',
    accountStatus: 'suspended',
    branchIds: ['duase'],
    canEdit: true,
  };
  assert.equal(canCreateBranch(suspended), false);
  assert.equal(getAccessibleBranches(suspended, branches).length, 0);
  assert.equal(canEditBranch(suspended, branches[0]), false);
});
