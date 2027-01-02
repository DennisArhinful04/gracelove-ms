import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractOAuthCallbackError,
  getSafeAppRedirectUrl,
  isSupabaseUserEmailVerified,
  mapSupabaseAuthError,
  mapSupabaseProfileRowToUserProfile,
  normalizeSupabaseAccountStatus,
  normalizeSupabaseRole,
} from './supabaseAuthAdapter';
import {
  cleanEnvValue,
  normalizeSupabaseProjectUrl,
  resolveActiveAuthProvider,
  resolveSupabasePublicConfig,
} from './supabase';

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
  assert.match(mapSupabaseAuthError({ message: 'Error sending confirmation email' }), /confirmation email/);
  assert.match(mapSupabaseAuthError({ message: 'both auth code and code verifier should be non-empty' }), /same browser tab and domain/);
  assert.match(mapSupabaseAuthError({ message: 'Unable to exchange external code' }), /callback failed/);
  assert.match(mapSupabaseAuthError({ message: 'Some weird error eyJabc.def.ghi' }), /Some weird error \[token\]/);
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

test('cleanEnvValue strips accidental surrounding quotes and whitespace', () => {
  assert.equal(cleanEnvValue('  "https://example.supabase.co"  '), 'https://example.supabase.co');
  assert.equal(cleanEnvValue(" 'sb_publishable_123' "), 'sb_publishable_123');
});

test('resolveSupabasePublicConfig reads both VITE_* and Vercel NEXT_PUBLIC_* Supabase keys', () => {
  const fromVite = resolveSupabasePublicConfig({
    viteSupabaseUrl: 'https://demo.supabase.co/',
    viteSupabaseAnonKey: 'anon-key',
    nextPublicSupabaseUrl: 'https://other.supabase.co',
    nextPublicSupabaseAnonKey: 'other-key',
  });
  assert.equal(fromVite.url, 'https://demo.supabase.co');
  assert.equal(fromVite.anonKey, 'anon-key');

  const fromVercel = resolveSupabasePublicConfig({
    nextPublicSupabaseUrl: 'https://vercel-int.supabase.co/',
    nextPublicSupabasePublishableKey: 'sb_publishable_abc',
  });
  assert.equal(fromVercel.url, 'https://vercel-int.supabase.co');
  assert.equal(fromVercel.anonKey, 'sb_publishable_abc');
});

test('resolveActiveAuthProvider honors explicit firebase rollback and auto-enables supabase when keys exist', () => {
  assert.equal(
    resolveActiveAuthProvider({
      authProvider: 'firebase',
      nextPublicSupabaseUrl: 'https://demo.supabase.co',
      nextPublicSupabaseAnonKey: 'anon-key',
    }),
    'firebase'
  );
  assert.equal(
    resolveActiveAuthProvider({
      authProvider: 'supabase',
    }),
    'supabase'
  );
  assert.equal(
    resolveActiveAuthProvider({
      nextPublicSupabaseUrl: 'https://demo.supabase.co',
      nextPublicSupabasePublishableKey: 'sb_publishable_abc',
    }),
    'supabase'
  );
  assert.equal(resolveActiveAuthProvider({}), 'firebase');
});

test('normalizeSupabaseProjectUrl strips accidental /auth/v1/callback and API suffixes', () => {
  assert.equal(
    normalizeSupabaseProjectUrl('https://bhhxeereugstifjmfzry.supabase.co/auth/v1/callback'),
    'https://bhhxeereugstifjmfzry.supabase.co'
  );
  assert.equal(
    normalizeSupabaseProjectUrl('  "https://bhhxeereugstifjmfzry.supabase.co/auth/v1/callback/"  '),
    'https://bhhxeereugstifjmfzry.supabase.co'
  );
  assert.equal(
    normalizeSupabaseProjectUrl('https://bhhxeereugstifjmfzry.supabase.co/auth/v1'),
    'https://bhhxeereugstifjmfzry.supabase.co'
  );
  assert.equal(
    normalizeSupabaseProjectUrl('https://bhhxeereugstifjmfzry.supabase.co/rest/v1?foo=bar'),
    'https://bhhxeereugstifjmfzry.supabase.co'
  );
  assert.equal(
    normalizeSupabaseProjectUrl('https://proxy.example.org/supabase/auth/v1/callback'),
    'https://proxy.example.org/supabase'
  );
  assert.equal(normalizeSupabaseProjectUrl('javascript:alert(1)'), '');

  const resolved = resolveSupabasePublicConfig({
    nextPublicSupabaseUrl: 'https://bhhxeereugstifjmfzry.supabase.co/auth/v1/callback',
    nextPublicSupabasePublishableKey: 'sb_publishable_abc',
  });
  assert.equal(resolved.url, 'https://bhhxeereugstifjmfzry.supabase.co');
});

test('mapSupabaseAuthError explains missing OAuth state and bad_oauth_callback clearly', () => {
  assert.match(
    mapSupabaseAuthError({
      code: 'bad_oauth_callback',
      message: 'OAuth state parameter missing',
    }),
    /without the required OAuth state parameter/i
  );
  assert.match(
    mapSupabaseAuthError({
      code: 'bad_oauth_state',
      message: 'OAuth state parameter is invalid',
    }),
    /callback failed/i
  );
});

test('extractOAuthCallbackError strips only error params and preserves PKCE/state/app params', () => {
  const queryErr = extractOAuthCallbackError({
    pathname: '/',
    search:
      '?error=invalid_request&error_code=bad_oauth_callback&error_description=OAuth+state+parameter+missing&next=dashboard',
    hash: '',
  });
  assert.ok(queryErr);
  assert.equal(queryErr.code, 'bad_oauth_callback');
  assert.equal(queryErr.message, 'OAuth state parameter missing');
  assert.equal(queryErr.cleanUrl, '/?next=dashboard');

  const noErr = extractOAuthCallbackError({
    pathname: '/',
    search: '?code=pkce-code&state=abc-123&sb_flow_id=flow-9',
    hash: '',
  });
  assert.equal(noErr, null);

  const hashErr = extractOAuthCallbackError({
    pathname: '/login',
    search: '?code=pkce-code',
    hash: '#error=access_denied&error_description=User+cancelled&tab=signin',
  });
  assert.ok(hashErr);
  assert.equal(hashErr.message, 'User cancelled');
  assert.equal(hashErr.cleanUrl, '/login?code=pkce-code#tab=signin');
});
