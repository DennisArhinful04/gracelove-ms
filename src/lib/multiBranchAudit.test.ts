import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeBranchSummary,
  createUniqueBranchId,
  filterBranches,
  findDuplicateBranch,
  generateBranchCode,
  sortBranches,
} from './branchUtils';
import { INITIAL_BRANCH_SEEDS, CHURCH_ID } from './constants';
import {
  canChangeBranchStatus,
  canCreateBranch,
  canEditBranch,
  canViewAllBranches,
  getAccessibleBranches,
  getSelectableHeaderBranches,
} from './rbac';
import { validateBranchForm } from './validation';
import type { Branch, BranchFormValues, UserProfile } from '../types/chms';

function makeBranchFromSeed(seed: (typeof INITIAL_BRANCH_SEEDS)[number]): Branch {
  return {
    branchId: seed.branchId,
    churchId: CHURCH_ID,
    name: seed.name,
    code: seed.code,
    location: '',
    address: '',
    contactNumber: '',
    email: '',
    pastorName: '',
    adminName: '',
    openingDate: '',
    status: 'active',
    logoUrl: '',
    notes: '',
    isInitialBranch: true,
    createdBy: 'hq-super-admin',
    createdAt: null,
    updatedAt: null,
  };
}

const hqAdmin: UserProfile = {
  uid: 'hq-super-admin',
  churchId: CHURCH_ID,
  displayName: 'HQ Super Admin',
  email: 'dennisarhinful04@gmail.com',
  role: 'super_admin',
  accountStatus: 'active',
  branchIds: [],
  canView: true,
  canCreate: true,
  canEdit: true,
  canApprove: true,
  canExport: true,
  canArchive: true,
  createdAt: null,
  updatedAt: null,
};

const finSecretary: UserProfile = {
  ...hqAdmin,
  uid: 'duase-fin',
  email: 'duase.fin@example.org',
  role: 'financial_secretary',
  branchIds: ['duase'],
  canCreate: true,
  canEdit: true,
  canApprove: false,
  canArchive: false,
};

const duaseAdmin: UserProfile = {
  ...hqAdmin,
  uid: 'duase-pastor',
  email: 'duase.pastor@example.org',
  role: 'branch_pastor',
  branchIds: ['duase'],
  canCreate: true,
  canEdit: true,
  canApprove: false,
  canArchive: false,
};

test('Audit 1: Original seed branches are strictly Duase Branch and KNUST Branch with no invented data', () => {
  assert.equal(INITIAL_BRANCH_SEEDS.length, 2);
  assert.deepEqual(
    INITIAL_BRANCH_SEEDS.map((s) => ({ branchId: s.branchId, name: s.name, code: s.code })),
    [
      { branchId: 'duase', name: 'Duase Branch', code: 'GLC-DUS' },
      { branchId: 'knust', name: 'KNUST Branch', code: 'GLC-KNS' },
    ]
  );

  const initialBranches = INITIAL_BRANCH_SEEDS.map(makeBranchFromSeed);
  for (const b of initialBranches) {
    assert.equal(b.churchId, CHURCH_ID);
    assert.equal(b.status, 'active');
    assert.equal(b.location, '');
    assert.equal(b.address, '');
    assert.equal(b.contactNumber, '');
    assert.equal(b.pastorName, '');
  }
});

test('Audit 2: Creating a test third branch dynamically populates directory and header selector', () => {
  const initialBranches = INITIAL_BRANCH_SEEDS.map(makeBranchFromSeed);
  const candidateValues: BranchFormValues = {
    name: 'Audit Test Branch',
    code: generateBranchCode('Audit Test Branch', initialBranches.map((b) => b.code)),
    location: 'Kumasi South',
    address: '',
    contactNumber: '',
    email: '',
    pastorName: '',
    adminName: '',
    openingDate: '2026-12-29',
    status: 'active',
    logoUrl: '',
    notes: 'Temporary verification branch record.',
  };

  assert.deepEqual(validateBranchForm(candidateValues), {});
  assert.equal(findDuplicateBranch(initialBranches, candidateValues.name, candidateValues.code), null);

  const newBranchId = createUniqueBranchId(
    candidateValues.name,
    initialBranches.map((b) => b.branchId)
  );
  const thirdBranch: Branch = {
    branchId: newBranchId,
    churchId: CHURCH_ID,
    ...candidateValues,
    isInitialBranch: false,
    createdBy: hqAdmin.uid,
    createdAt: null,
    updatedAt: null,
  };

  const allBranches = sortBranches([...initialBranches, thirdBranch]);
  assert.equal(allBranches.length, 3);

  // Appears dynamically in HQ directory and header selector
  assert.equal(getAccessibleBranches(hqAdmin, allBranches).some((b) => b.branchId === newBranchId), true);
  assert.equal(getSelectableHeaderBranches(hqAdmin, allBranches).some((b) => b.branchId === newBranchId), true);
  assert.equal(filterBranches(allBranches, 'Audit Test', 'active').length, 1);

  // Consolidated HQ summary reflects all 3 branches
  const summary = computeBranchSummary(allBranches);
  assert.equal(summary.total, 3);
  assert.equal(summary.active, 3);
  assert.equal(summary.initialCount, 2);
  assert.equal(summary.addedCount, 1);
});

test('Audit 3: Branch-specific isolation keeps Duase admin out of KNUST and test third branch', () => {
  const branches: Branch[] = [
    ...INITIAL_BRANCH_SEEDS.map(makeBranchFromSeed),
    {
      branchId: 'audit-test',
      churchId: CHURCH_ID,
      name: 'Audit Test Branch',
      code: 'GLC-AUT',
      status: 'active',
      isInitialBranch: false,
      createdBy: hqAdmin.uid,
      createdAt: null,
      updatedAt: null,
    },
  ];

  // Duase admin only sees Duase
  const duaseVisible = getAccessibleBranches(duaseAdmin, branches);
  assert.deepEqual(duaseVisible.map((b) => b.branchId), ['duase']);
  assert.deepEqual(getSelectableHeaderBranches(duaseAdmin, branches).map((b) => b.branchId), ['duase']);
  assert.equal(canViewAllBranches(duaseAdmin), false);
  assert.equal(canCreateBranch(duaseAdmin), false);
  assert.equal(canChangeBranchStatus(duaseAdmin), false);
  assert.equal(canEditBranch(duaseAdmin, branches[0]), true); // duase
  assert.equal(canEditBranch(duaseAdmin, branches[1]), false); // knust
  assert.equal(canEditBranch(duaseAdmin, branches[2]), false); // audit-test

  // Duase financial secretary is also isolated to Duase without HQ powers
  assert.equal(canViewAllBranches(finSecretary), false);
  assert.equal(getAccessibleBranches(finSecretary, branches).length, 1);
  assert.equal(canCreateBranch(finSecretary), false);
});

test('Audit 4: Static verification of server-side firestore.rules (no reliance on frontend filtering)', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Default deny catch-all exists
  assert.match(rules, /match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);

  // Zero blanket signed-in reads
  assert.equal(/allow\s+(read|get|list)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rules), false);

  // Default branches (KNUST & Duase) cannot be deleted; only HQ Admin may delete custom branches; audit logs are immutable
  assert.match(rules, /match \/branches\/\{branchId\}[\s\S]*?allow delete: if isHQAdmin\(\)[\s\S]*?branchId != 'duase'[\s\S]*?branchId != 'knust'[\s\S]*?existing\(\)\.code != 'GLC-DUS'[\s\S]*?existing\(\)\.code != 'GLC-KNS'/);
  assert.match(rules, /match \/departments\/\{departmentId\}[\s\S]*?allow delete: if isEmailVerified\(\) && isValidId\(departmentId\) && isMemberWriterFor\(existing\(\)\.branchId\);/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/);

  // Server-side branch isolation on BOTH get and list for branches & auditLogs
  assert.match(rules, /function canReadBranch\(branchId\)[\s\S]*?isAssignedToBranch\(branchId\)/);
  assert.match(rules, /match \/branches\/\{branchId\}[\s\S]*?allow get:[\s\S]*?canReadBranch\(branchId\)/);
  assert.match(rules, /match \/branches\/\{branchId\}[\s\S]*?allow list:[\s\S]*?resource\.data\.branchId in currentUserData\(\)\.branchIds/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*?allow list:[\s\S]*?resource\.data\.branchId in currentUserData\(\)\.branchIds/);

  // Church ID lock enforced server-side on church, branch, user, and auditLog creates
  const churchLockMatches = rules.match(/incoming\(\)\.churchId == 'gracelove-chapel'/g) || [];
  assert.ok(churchLockMatches.length >= 4, `Expected >=4 churchId locks, found ${churchLockMatches.length}`);

  // Email verification enforced for privileged operations
  assert.match(rules, /function isEmailVerified\(\)[\s\S]*?request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function isBootstrappedSuperAdmin\(\)[\s\S]*?isEmailVerified\(\)/);

  // Audit log branch referential check prevents orphaned/cross-branch logs
  assert.match(rules, /function branchExists\(branchId\)[\s\S]*?existsAfter\(\/databases\/\$\(database\)\/documents\/branches\/\$\(branchId\)\)/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*?branchExists\(incoming\(\)\.branchId\)/);

  // Active Phase 3–5 collections disallow hard deletes and protect immutable history
  assert.match(rules, /match \/transactions\/\{transactionId\}[\s\S]*?allow delete: if false;/);
  assert.match(rules, /match \/members\/\{memberId\}[\s\S]*?allow delete: if false;/);
  assert.match(rules, /match \/announcements\/\{announcementId\}[\s\S]*?allow delete: if false;/);
  assert.match(rules, /match \/notifications\/\{notificationId\}[\s\S]*?allow update, delete: if false;/);

  // Server-side URL and email format guards (cannot bypass client validation)
  assert.match(rules, /function isSafeOptionalUrl\(/);
  assert.match(rules, /function isValidOptionalEmail\(/);
  assert.match(rules, /branchId != 'headquarters'/);

  // Branch Pastor audit logs restricted strictly to allowlisted actions on their own branch (no HQ/void/transfer actions)
  assert.match(rules, /isBranchPastorFor\(incoming\(\)\.branchId\)[\s\S]*?incoming\(\)\.action in \[[\s\S]*?'branch_updated'[\s\S]*?'transaction_created'/);
  assert.equal(/isBranchPastorFor\(incoming\(\)\.branchId\)[\s\S]{0,400}'transaction_voided'/.test(rules), false);
});

test('Audit 5: CSV export neutralizes spreadsheet formula injection', async () => {
  const { escapeCsvCell } = await import('./utils');
  assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('Duase Branch'), 'Duase Branch');
  assert.equal(escapeCsvCell('Kumasi, Ashanti'), '"Kumasi, Ashanti"');
});
