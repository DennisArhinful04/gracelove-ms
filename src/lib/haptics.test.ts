import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_INTERACTION_PREFERENCES,
  HAPTIC_PATTERNS,
  resolveInteractionPreferences,
  resolveReducedMotion,
  triggerHaptic,
} from './haptics';

test('HAPTIC_PATTERNS define restrained, finite vibration patterns', () => {
  assert.deepEqual(HAPTIC_PATTERNS.light, [10]);
  assert.deepEqual(HAPTIC_PATTERNS.medium, [18]);
  assert.deepEqual(HAPTIC_PATTERNS.success, [10, 35, 15]);
  assert.deepEqual(HAPTIC_PATTERNS.warning, [25, 40, 25]);
  assert.deepEqual(HAPTIC_PATTERNS.error, [35, 30, 35]);

  for (const pattern of Object.values(HAPTIC_PATTERNS)) {
    assert.ok(pattern.every((ms) => ms > 0 && ms <= 50));
  }
});

test('triggerHaptic returns false safely when disabled or unsupported', () => {
  assert.equal(triggerHaptic('light', { enabled: false }), false);
  // Node environment has no navigator.vibrate -> must fail gracefully without throwing
  assert.equal(triggerHaptic('success', { enabled: true }), false);
});

test('resolveInteractionPreferences sanitizes invalid stored values', () => {
  assert.deepEqual(resolveInteractionPreferences(null), DEFAULT_INTERACTION_PREFERENCES);
  assert.deepEqual(resolveInteractionPreferences({ hapticsEnabled: 'yes', motionMode: 'crazy' }), DEFAULT_INTERACTION_PREFERENCES);
  assert.deepEqual(
    resolveInteractionPreferences({ hapticsEnabled: false, motionMode: 'reduced' }),
    { hapticsEnabled: false, motionMode: 'reduced' }
  );
  assert.deepEqual(
    resolveInteractionPreferences({ hapticsEnabled: true, motionMode: 'full' }),
    { hapticsEnabled: true, motionMode: 'full' }
  );
});

test('resolveReducedMotion honors explicit overrides and system preference', () => {
  assert.equal(resolveReducedMotion('reduced', false), true);
  assert.equal(resolveReducedMotion('full', true), false);
  assert.equal(resolveReducedMotion('system', true), true);
  assert.equal(resolveReducedMotion('system', false), false);
});
