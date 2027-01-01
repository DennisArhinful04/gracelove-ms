import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSessionDurationMinutes,
  DEFAULT_ELIGIBLE_ROLES,
  evaluateRateLimit,
  formatRemainingTime,
  isRoleBypassingAdminAccess,
  isRoleEligibleForAdminAccess,
  isSessionExpired,
  MAX_FAILED_ATTEMPTS,
  nextRateLimitFailure,
  normalizeEmailAddress,
  parseEligibleRolesJson,
  parseEnabledSectionsJson,
  sanitizeEligibleRoles,
  sanitizeEnabledSections,
  validateNewAdminPassword,
} from './adminAccessUtils';
import { normalizeUserRole } from './attendanceAutomations';
import {
  generateOpaqueSessionToken,
  hashAdminPassword,
  hashSessionToken,
  timingSafeSecretEqual,
  verifyAdminPasswordHash,
} from './adminAccessCrypto';

test('scrypt password hashing verifies correct password and rejects wrong password', () => {
  const hash1 = hashAdminPassword('GraceLove#2027');
  const hash2 = hashAdminPassword('GraceLove#2027');

  assert.ok(hash1.startsWith('scrypt$'));
  assert.notEqual(hash1, hash2, 'each hash should use a unique random salt');
  assert.equal(verifyAdminPasswordHash('GraceLove#2027', hash1), true);
  assert.equal(verifyAdminPasswordHash('WrongPass123', hash1), false);
  assert.equal(verifyAdminPasswordHash('', hash1), false);
});

test('session token generation and hashing are opaque and deterministic for lookup', () => {
  const { rawToken, tokenHash } = generateOpaqueSessionToken();
  assert.equal(rawToken.length, 64);
  assert.equal(tokenHash.length, 64);
  assert.notEqual(rawToken, tokenHash);
  assert.equal(hashSessionToken(rawToken), tokenHash);
});

test('timingSafeSecretEqual handles matching and mismatching values safely', () => {
  assert.equal(timingSafeSecretEqual('ChapelKey!99', 'ChapelKey!99'), true);
  assert.equal(timingSafeSecretEqual('ChapelKey!99', 'ChapelKey!98'), false);
  assert.equal(timingSafeSecretEqual('', 'ChapelKey!99'), false);
});

test('validateNewAdminPassword enforces length and confirmation match', () => {
  assert.equal(validateNewAdminPassword('', '').valid, false);
  assert.equal(validateNewAdminPassword('short', 'short').valid, false);
  assert.equal(validateNewAdminPassword('ValidPass123', 'Mismatch123').valid, false);
  assert.equal(validateNewAdminPassword('ValidPass123', 'ValidPass123').valid, true);
});

test('section sanitization filters out unknown ids and deduplicates', () => {
  assert.deepEqual(
    sanitizeEnabledSections(['overview', 'overview', 'invalid', 'audit']),
    ['overview', 'audit']
  );
  assert.deepEqual(
    parseEnabledSectionsJson('not-valid-json'),
    ['overview', 'directory', 'activity', 'audit']
  );
});

test('eligible role sanitization and bypass rules strictly exclude super_admin and head_pastor', () => {
  assert.deepEqual(
    sanitizeEligibleRoles(['general_secretary', 'super_admin', 'head_pastor', 'department_head', 'general_secretary']),
    ['general_secretary', 'department_head']
  );
  assert.deepEqual(parseEligibleRolesJson('bad-json'), DEFAULT_ELIGIBLE_ROLES);

  assert.equal(isRoleBypassingAdminAccess('super_admin'), true);
  assert.equal(isRoleBypassingAdminAccess('head_pastor'), true);
  assert.equal(isRoleBypassingAdminAccess('general_secretary'), false);

  assert.equal(isRoleEligibleForAdminAccess('super_admin', ['super_admin', 'general_secretary']), false);
  assert.equal(isRoleEligibleForAdminAccess('head_pastor', ['head_pastor', 'general_secretary']), false);
  assert.equal(isRoleEligibleForAdminAccess('general_secretary', ['general_secretary']), true);
  assert.equal(isRoleEligibleForAdminAccess('general_member', ['general_secretary']), false);

  // Role normalization preserves super_admin vs head_pastor separation
  assert.equal(normalizeUserRole('super_admin'), 'super_admin');
  assert.equal(normalizeUserRole('head_pastor'), 'head_pastor');
  assert.notEqual(normalizeUserRole('head_pastor'), normalizeUserRole('super_admin'));
});

test('session duration clamping and expiry/remaining time helpers work correctly', () => {
  assert.equal(clampSessionDurationMinutes(1), 5);
  assert.equal(clampSessionDurationMinutes(30), 30);
  assert.equal(clampSessionDurationMinutes(999), 240);
  assert.equal(clampSessionDurationMinutes(NaN), 30);

  const now = Date.parse('2027-01-01T10:00:00.000Z');
  assert.equal(isSessionExpired('2027-01-01T09:59:59.000Z', now), true);
  assert.equal(isSessionExpired('2027-01-01T10:00:00.000Z', now), true);
  assert.equal(isSessionExpired('2027-01-01T10:30:00.000Z', now), false);
  assert.equal(formatRemainingTime('2027-01-01T10:05:30.000Z', now), '05:30');
  assert.equal(formatRemainingTime('2027-01-01T09:59:00.000Z', now), 'Expired');
  assert.equal(normalizeEmailAddress('  User@GraceLove.ORG '), 'user@gracelove.org');
});

test('rate limiting locks out after MAX_FAILED_ATTEMPTS and unlocks after expiry', () => {
  const start = 1_000_000;
  let state = undefined;
  for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
    state = nextRateLimitFailure(state, start);
    assert.equal(evaluateRateLimit(state, start).locked, false);
  }
  state = nextRateLimitFailure(state, start);
  const locked = evaluateRateLimit(state, start + 1000);
  assert.equal(locked.locked, true);
  assert.ok(locked.retryAfterSeconds > 0);

  const afterExpiry = evaluateRateLimit(state, start + 16 * 60_000);
  assert.equal(afterExpiry.locked, false);
  assert.equal(afterExpiry.expiredLock, true);
});
