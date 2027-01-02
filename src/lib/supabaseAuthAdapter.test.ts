import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSafeAppRedirectUrl,
  isSupabaseUserEmailVerified,
  mapSupabaseAuthError,
  mapSupabaseProfileRowToUserProfile,
  normalizeSupabaseAccountStatus,
  normalizeSupabaseRole,
} from './supabaseAuthAdapter';

test('normalizeSupabaseRole keeps super_admin and head_pastor distinct and defaults unknown to general_member', () => {
  assert.equal(normalizeSupabaseRole('super_admin'), 'super_admin');
  assert.equal(normalizeSupabaseRole('head_pastor'), 'head_pastor');
  assert.notEqual(normalizeSupabaseRole('head_pastor'), normalizeSupabaseRole('super_admin'));
  assert.equal(normalizeSupabaseRole('branch_pastor'), 'branch_pastor');
  assert.equal(normalizeSupabaseRole('unknown_role'), 'general_member');
});

test('normalizeSupabaseAccountStatus defaults unknown values to pending', () => {
  assert.equal(normalizeSupabaseAccountStatus('active'), 'active');
  assert.equal(normalizeSupabaseAccountStatus('approved'), 'approved');
  assert.equal(normalizeSupabaseAccountStatus('suspended'), 'suspended');
  assert.equal(normalizeSupabaseAccountStatus('something_else'), 'pending');
});

test('isSupabaseUserEmailVerified detects confirmed emails accurately', () => {
  assert.equal(isSupabaseUserEmailVerified(null), false);
  assert.equal(isSupabaseUserEmailVerified({ email_confirmed_at: undefined, confirmed_at: undefined }), false);
  assert.equal(isSupabaseUserEmailVerified({ email_confirmed_at: '2027-01-01T00:00:00Z' }), true);
});

test('getSafeAppRedirectUrl normalizes origins and respects allowlist', () => {
  assert.equal(
    getSafeAppRedirectUrl('https://app.gracelove.org/', ['https://app.gracelove.org']),
    'https://app.gracelove.org'
  );
  assert.equal(
    getSafeAppRedirectUrl('https://evil.example.com', ['https://app.gracelove.org']),
    'https://app.gracelove.org'
  );
});

test('mapSupabaseAuthError translates common Supabase messages safely', () => {
  assert.match(mapSupabaseAuthError({ message: 'Invalid login credentials' }), /Incorrect email or password/);
  assert.match(mapSupabaseAuthError({ message: 'Email not confirmed' }), /verify your email/);
  assert.match(mapSupabaseAuthError({ message: 'User already registered' }), /already exists/);
  assert.match(mapSupabaseAuthError({ message: 'Unsupported provider: provider is not enabled' }), /Google sign-in is not enabled/);
  assert.match(mapSupabaseAuthError({ message: 'Invalid API key' }), /public key was rejected/);
  assert.match(mapSupabaseAuthError({ message: 'Database error saving new user' }), /database profile trigger/);
  assert.match(mapSupabaseAuthError({ message: 'Redirect URL is not allowed' }), /Supabase Redirect URLs/);
});

test('mapSupabaseProfileRowToUserProfile preserves role, status, branches, and permissions cleanly', () => {
  const mapped = mapSupabaseProfileRowToUserProfile({
    id: '00000000-0000-0000-0000-000000000001',
    email: 'pastor@gracelove.org',
    display_name: 'Head Pastor',
    role: 'head_pastor',
    account_status: 'active',
    branch_ids: ['duase', 'knust'],
    department_ids: [],
    can_view: true,
    can_create: true,
    can_edit: true,
    can_approve: true,
    can_export: true,
    can_archive: false,
  });
  assert.equal(mapped.role, 'head_pastor');
  assert.equal(mapped.accountStatus, 'active');
  assert.deepEqual(mapped.branchIds, ['duase', 'knust']);
  assert.equal(mapped.canArchive, false);
});
