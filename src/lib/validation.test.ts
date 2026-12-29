import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeOptionalUrl, isValidId, validateBranchForm, validateChurchForm } from './validation';
import type { BranchFormValues } from '../types/chms';

const validBranch: BranchFormValues = {
  name: 'Accra Central Branch',
  code: 'GLC-ACC',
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
};

test('isValidId guards against ID poisoning attacks', () => {
  assert.equal(isValidId('duase'), true);
  assert.equal(isValidId('accra_central-2'), true);
  assert.equal(isValidId(''), false);
  assert.equal(isValidId('bad/id$name'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
});

test('isSafeOptionalUrl rejects javascript: and base64 data URIs', () => {
  assert.equal(isSafeOptionalUrl(''), true);
  assert.equal(isSafeOptionalUrl('https://gracelovechapel.org/logo.png'), true);
  assert.equal(isSafeOptionalUrl('/assets/aistudio/glc_logo_with_stroke_fbdd524a.png'), true);
  assert.equal(isSafeOptionalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeOptionalUrl('data:image/png;base64,iVBORw0KGgo='), false);
});

test('validateBranchForm accepts minimal valid branch without invented contact data', () => {
  const errors = validateBranchForm(validBranch);
  assert.deepEqual(errors, {});
});

test('validateBranchForm catches invalid code, email, phone, and oversized fields', () => {
  const errors = validateBranchForm({
    ...validBranch,
    name: 'A',
    code: 'glc bad!',
    email: 'not-an-email',
    contactNumber: 'abc',
    logoUrl: 'data:image/png;base64,AAAA',
    notes: 'x'.repeat(501),
  });
  assert.ok(errors.name);
  assert.ok(errors.code);
  assert.ok(errors.email);
  assert.ok(errors.contactNumber);
  assert.ok(errors.logoUrl);
  assert.ok(errors.notes);
});

test('validateChurchForm enforces valid URLs and contact details', () => {
  assert.deepEqual(
    validateChurchForm({
      name: 'GraceLove Chapel',
      tagline: 'Reaping Souls for Christ',
      headquartersLocation: '',
      contactEmail: '',
      contactPhone: '',
      website: '',
      logoUrl: '/assets/aistudio/glc_logo_with_stroke_fbdd524a.png',
    }),
    {}
  );
  const bad = validateChurchForm({
    name: 'G',
    tagline: 'x'.repeat(161),
    headquartersLocation: '',
    contactEmail: 'bad',
    contactPhone: '12',
    website: 'ftp://bad.site',
    logoUrl: '',
  });
  assert.ok(bad.name);
  assert.ok(bad.tagline);
  assert.ok(bad.contactEmail);
  assert.ok(bad.contactPhone);
  assert.ok(bad.website);
});
