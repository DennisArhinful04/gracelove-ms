import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_ROLES,
  authorizeCommunicationDispatch,
  authorizeDepartmentAccess,
  authorizeProfilePhotoMutation,
  authorizeRoleAndBranch,
  isBypassAdminAccessRole,
  isHeadPastorRole,
  isSuperAdminRole,
  STAFF_COMM_ROLES,
  STAFF_LEADERSHIP_ROLES,
} from './serverRbac';

test('unapproved accounts (pending, rejected, suspended) are denied across all backend guards', () => {
  for (const status of ['pending', 'rejected', 'suspended', '']) {
    const caller = {
      role: 'super_admin',
      accountStatus: status,
      branchIds: ['duase'],
    };
    assert.equal(authorizeRoleAndBranch(caller, ADMIN_ROLES, 'duase').allowed, false);
    assert.equal(authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, 'duase').allowed, false);
    assert.equal(authorizeDepartmentAccess(caller, 'dept-1').allowed, false);
    assert.equal(
      authorizeCommunicationDispatch(caller, { branchId: 'duase', audienceType: 'all_active' }).allowed,
      false
    );
    assert.equal(
      authorizeProfilePhotoMutation(caller, 'uid-1', { ownerType: 'user', ownerId: 'uid-1' }).allowed,
      false
    );
  }
});

test('general_member and financial_secretary cannot invoke staff leadership or communication endpoints', () => {
  for (const role of ['general_member', 'financial_secretary']) {
    const caller = {
      role,
      accountStatus: 'active',
      branchIds: ['duase'],
    };
    assert.equal(authorizeRoleAndBranch(caller, STAFF_COMM_ROLES, 'duase').allowed, false);
    assert.equal(authorizeRoleAndBranch(caller, STAFF_LEADERSHIP_ROLES, 'duase').allowed, false);
    assert.equal(
      authorizeCommunicationDispatch(caller, {
        branchId: 'duase',
        audienceType: 'department',
        departmentId: 'dept-choir',
      }).allowed,
      false
    );
    assert.equal(
      authorizeProfilePhotoMutation(caller, 'uid-1', {
        ownerType: 'member',
        ownerId: 'mem-1',
        branchId: 'duase',
      }).allowed,
      false
    );
    // Own user photo upload still allowed when approved
    assert.equal(
      authorizeProfilePhotoMutation(caller, 'uid-1', {
        ownerType: 'user',
        ownerId: 'uid-1',
      }).allowed,
      true
    );
  }
});

test('branch_pastor and general_secretary are strictly isolated to assigned branches', () => {
  const duaseSecretary = {
    role: 'general_secretary',
    accountStatus: 'approved',
    branchIds: ['duase'],
  };

  assert.equal(authorizeRoleAndBranch(duaseSecretary, STAFF_LEADERSHIP_ROLES, 'duase').allowed, true);
  assert.equal(authorizeRoleAndBranch(duaseSecretary, STAFF_LEADERSHIP_ROLES, 'knust').allowed, false);
  assert.equal(authorizeRoleAndBranch(duaseSecretary, STAFF_LEADERSHIP_ROLES, 'all').allowed, false);
  assert.equal(authorizeRoleAndBranch(duaseSecretary, STAFF_LEADERSHIP_ROLES, '').allowed, false);
  assert.equal(
    authorizeRoleAndBranch(duaseSecretary, STAFF_COMM_ROLES, 'all', { allowAllForNonHq: true }).allowed,
    true
  );
});

test('department_head is restricted to assigned department and department-level broadcasts only', () => {
  const choirHead = {
    role: 'department_head',
    accountStatus: 'active',
    branchIds: ['knust'],
    departmentIds: ['dept-knust-choir'],
  };

  assert.equal(
    authorizeCommunicationDispatch(choirHead, {
      branchId: 'knust',
      audienceType: 'all_active',
    }).allowed,
    false
  );
  assert.equal(
    authorizeCommunicationDispatch(choirHead, {
      branchId: 'knust',
      audienceType: 'leadership',
    }).allowed,
    false
  );
  assert.equal(
    authorizeCommunicationDispatch(choirHead, {
      branchId: 'knust',
      audienceType: 'department',
      departmentId: 'dept-knust-ushers',
    }).allowed,
    false
  );
  assert.equal(
    authorizeCommunicationDispatch(choirHead, {
      branchId: 'duase',
      audienceType: 'department',
      departmentId: 'dept-knust-choir',
    }).allowed,
    false
  );
  assert.equal(
    authorizeCommunicationDispatch(choirHead, {
      branchId: 'knust',
      audienceType: 'department',
      departmentId: 'dept-knust-choir',
    }).allowed,
    true
  );
});

test('super_admin can operate across all branches and church-wide scopes when active', () => {
  const hqAdmin = {
    role: 'super_admin',
    accountStatus: 'active',
    branchIds: [],
  };

  assert.equal(isSuperAdminRole(hqAdmin.role), true);
  assert.equal(isHeadPastorRole(hqAdmin.role), false);
  assert.equal(isBypassAdminAccessRole(hqAdmin.role), true);
  assert.equal(authorizeRoleAndBranch(hqAdmin, ADMIN_ROLES, 'all').allowed, true);
  assert.equal(authorizeRoleAndBranch(hqAdmin, STAFF_LEADERSHIP_ROLES, 'knust').allowed, true);
  assert.equal(
    authorizeCommunicationDispatch(hqAdmin, { branchId: 'all', audienceType: 'all_active' }).allowed,
    true
  );
  assert.equal(
    authorizeProfilePhotoMutation(hqAdmin, 'hq-uid', { ownerType: 'user', ownerId: 'other-uid' }).allowed,
    true
  );
});

test('head_pastor has church-wide leadership oversight without ADMIN_ROLES exclusivity', () => {
  const headPastor = {
    role: 'head_pastor',
    accountStatus: 'active',
    branchIds: [],
  };

  assert.equal(isHeadPastorRole(headPastor.role), true);
  assert.equal(isSuperAdminRole(headPastor.role), false);
  assert.equal(isBypassAdminAccessRole(headPastor.role), true);
  assert.equal(isBypassAdminAccessRole('general_secretary'), false);
  assert.equal(authorizeRoleAndBranch(headPastor, ADMIN_ROLES, 'all').allowed, false);
  assert.equal(authorizeRoleAndBranch(headPastor, STAFF_LEADERSHIP_ROLES, 'all').allowed, true);
  assert.equal(authorizeDepartmentAccess(headPastor, 'dept-any').allowed, true);
  assert.equal(
    authorizeProfilePhotoMutation(headPastor, 'hp-uid', { ownerType: 'user', ownerId: 'other-uid' }).allowed,
    false
  );
});
