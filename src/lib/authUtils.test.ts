import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapFirebaseAuthError,
  normalizeAuthEmail,
  validateEmailAuthInput,
} from './authUtils';

test('normalizeAuthEmail trims and lowercases input', () => {
  assert.equal(normalizeAuthEmail('  Pastor.Kwame@GraceLove.org '), 'pastor.kwame@gracelove.org');
});

test('validateEmailAuthInput checks email, name, password length, and confirmation', () => {
  assert.equal(
    validateEmailAuthInput({ mode: 'signin', email: '', password: 'secret' }),
    'Please enter your email address.'
  );
  assert.equal(
    validateEmailAuthInput({ mode: 'signin', email: 'not-an-email', password: 'secret' }),
    'Please enter a valid email address.'
  );
  assert.equal(
    validateEmailAuthInput({ mode: 'signin', email: 'user@church.org', password: '' }),
    'Please enter your password.'
  );
  assert.equal(
    validateEmailAuthInput({ mode: 'signin', email: 'user@church.org', password: 'secret' }),
    null
  );
  assert.equal(
    validateEmailAuthInput({ mode: 'reset', email: 'user@church.org', password: '' }),
    null
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'new@church.org',
      password: 'password123',
      confirmPassword: 'password123',
      displayName: 'A',
    }),
    'Please enter your full name (at least 2 characters).'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'new@church.org',
      password: 'short',
      confirmPassword: 'short',
      displayName: 'Ama Mensah',
    }),
    'Password must be at least 8 characters long.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'new@church.org',
      password: 'password123',
      confirmPassword: 'password456',
      displayName: 'Ama Mensah',
    }),
    'Passwords do not match.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'new@church.org',
      password: 'password123',
      confirmPassword: 'password123',
      displayName: 'Ama Mensah',
    }),
    null
  );
});

test('mapFirebaseAuthError returns clear messages for common auth codes', () => {
  assert.equal(mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' }), '');
  assert.match(mapFirebaseAuthError({ code: 'auth/invalid-credential' }), /Incorrect email or password/);
  assert.match(mapFirebaseAuthError({ code: 'auth/email-already-in-use' }), /already exists/);
  assert.match(mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }), /Email\/Password in Firebase Console/);
  assert.match(mapFirebaseAuthError({ code: 'auth/weak-password' }), /8 characters/);
  assert.match(mapFirebaseAuthError({ code: 'auth/too-many-requests' }), /Too many attempts/);
  assert.match(mapFirebaseAuthError(new Error('unknown')), /could not be completed/);
});
