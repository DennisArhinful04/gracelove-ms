import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBranchSummary,
  createUniqueBranchId,
  filterBranches,
  findDuplicateBranch,
  generateBranchCode,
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
