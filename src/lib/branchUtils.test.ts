import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDeleteBranch,
  computeBranchSummary,
  createUniqueBranchId,
  filterBranches,
  findDuplicateBranch,
  formatWhatsAppUrl,
  generateBranchCode,
  isDefaultBranch,
  normalizePhoneForWhatsApp,
  slugifyBranchId,
  sortBranches,
} from './branchUtils';
import type { Branch } from '../types/chms';

const sampleBranches: Branch[] = [
  {
    branchId: 'duase',
    churchId: 'gracelove-chapel',
    name: 'Duase Branch',
    code: 'GLC-DUS',
    location: '',
    status: 'active',
    isInitialBranch: true,
    createdBy: 'admin1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'knust',
    churchId: 'gracelove-chapel',
    name: 'KNUST Branch',
    code: 'GLC-KNS',
    location: 'Kumasi',
    pastorName: 'Rev. Example',
    contactNumber: '+233 24 000 0000',
    status: 'active',
    isInitialBranch: true,
    createdBy: 'admin1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'accra-central',
    churchId: 'gracelove-chapel',
    name: 'Accra Central Branch',
    code: 'GLC-ACC',
    status: 'inactive',
    isInitialBranch: false,
    createdBy: 'admin1',
    createdAt: null,
    updatedAt: null,
  },
  {
    branchId: 'old-annex',
    churchId: 'gracelove-chapel',
    name: 'Old Annex Branch',
    code: 'GLC-OLD',
    status: 'archived',
    isInitialBranch: false,
    createdBy: 'admin1',
    createdAt: null,
    updatedAt: null,
  },
];

test('slugifyBranchId normalizes branch names into safe Firestore IDs', () => {
  assert.equal(slugifyBranchId('Duase Branch'), 'duase');
  assert.equal(slugifyBranchId('Accra Central Branch'), 'accra-central');
  assert.equal(slugifyBranchId('KNUST / Campus #2!'), 'knust-campus-2');
});

test('createUniqueBranchId resolves collisions deterministically', () => {
  assert.equal(createUniqueBranchId('Duase Branch', ['duase', 'knust']), 'duase-2');
  assert.equal(createUniqueBranchId('Duase Branch', ['duase', 'duase-2']), 'duase-3');
  assert.equal(createUniqueBranchId('Tema Branch', ['duase', 'knust']), 'tema');
});

test('generateBranchCode builds uppercase GLC codes and handles collisions', () => {
  assert.equal(generateBranchCode('Duase Branch', []), 'GLC-DUA');
  assert.equal(generateBranchCode('KNUST Branch', ['GLC-DUS']), 'GLC-KNS');
  assert.equal(generateBranchCode('Tema Branch', []), 'GLC-TEMA');
  assert.equal(generateBranchCode('Tema West Branch', ['GLC-TEW']), 'GLC-TEW-2');
});

test('filterBranches filters by status and search query', () => {
  assert.equal(filterBranches(sampleBranches, '', 'active').length, 2);
  assert.equal(filterBranches(sampleBranches, '', 'inactive').length, 1);
  assert.equal(filterBranches(sampleBranches, 'kumasi', 'all').length, 1);
  assert.equal(filterBranches(sampleBranches, 'glc-acc', 'all')[0].branchId, 'accra-central');
});

test('findDuplicateBranch prevents duplicate names and codes', () => {
  const dupName = findDuplicateBranch(sampleBranches, 'duase branch', 'GLC-NEW');
  assert.deepEqual(dupName, { field: 'name', existingName: 'Duase Branch' });
  const dupCode = findDuplicateBranch(sampleBranches, 'New Branch', 'glc-kns');
  assert.deepEqual(dupCode, { field: 'code', existingName: 'KNUST Branch' });
  assert.equal(findDuplicateBranch(sampleBranches, 'Duase Branch', 'GLC-DUS', 'duase'), null);
});

test('computeBranchSummary and sortBranches compute accurate counts and ordering', () => {
  const summary = computeBranchSummary(sampleBranches);
  assert.equal(summary.total, 4);
  assert.equal(summary.active, 2);
  assert.equal(summary.inactive, 1);
  assert.equal(summary.archived, 1);
  assert.equal(summary.initialCount, 2);
  assert.equal(summary.addedCount, 2);
  assert.equal(summary.withPastorAssigned, 1);
  assert.equal(summary.withContactConfigured, 1);

  const sorted = sortBranches(sampleBranches);
  assert.equal(sorted[0].status, 'active');
  assert.equal(sorted[sorted.length - 1].status, 'archived');
});

test('isDefaultBranch permanently protects Duase and KNUST core branches', () => {
  assert.equal(isDefaultBranch(sampleBranches[0]), true); // Duase
  assert.equal(isDefaultBranch(sampleBranches[1]), true); // KNUST
  assert.equal(isDefaultBranch({ name: 'KNUST Campus Church' }), true);
  assert.equal(isDefaultBranch({ code: 'GLC-DUS' }), true);
  assert.equal(isDefaultBranch({ branchId: 'duase' }), true);
  assert.equal(isDefaultBranch({ isDefault: true }), true);

  assert.equal(isDefaultBranch(sampleBranches[2]), false); // Accra Central
  assert.equal(isDefaultBranch(sampleBranches[3]), false); // Old Annex
  assert.equal(isDefaultBranch({ name: 'Accra Branch', code: 'GLC-ACC' }), false);

  const headPastor = { role: 'super_admin', accountStatus: 'active' };
  const branchPastor = { role: 'branch_pastor', accountStatus: 'active' };

  // Core default branches cannot be deleted even by Head Pastor
  assert.equal(canDeleteBranch(headPastor, sampleBranches[0]), false);
  assert.equal(canDeleteBranch(headPastor, sampleBranches[1]), false);

  // Custom branch can be deleted by Head Pastor only
  assert.equal(canDeleteBranch(headPastor, sampleBranches[2]), true);
  assert.equal(canDeleteBranch(branchPastor, sampleBranches[2]), false);
});

test('formatWhatsAppUrl formats Ghana local numbers and builds wa.me links', () => {

  assert.equal(normalizePhoneForWhatsApp('0241234567'), '233241234567');
  assert.equal(normalizePhoneForWhatsApp('055 123 4567'), '233551234567');
  assert.equal(normalizePhoneForWhatsApp('+233 24 123 4567'), '233241234567');
  assert.equal(normalizePhoneForWhatsApp('233241234567'), '233241234567');
  assert.equal(normalizePhoneForWhatsApp('+1 (555) 123-4567'), '15551234567');
  assert.equal(normalizePhoneForWhatsApp(''), '');
  assert.equal(normalizePhoneForWhatsApp('123'), ''); // too short

  assert.equal(formatWhatsAppUrl('0241234567'), 'https://wa.me/233241234567');
  assert.equal(
    formatWhatsAppUrl('0241234567', 'Hello Dennis!'),
    'https://wa.me/233241234567?text=Hello%20Dennis!'
  );
  assert.equal(formatWhatsAppUrl('invalid'), '');
});

