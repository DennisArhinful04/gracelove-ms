import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_INTERACTION_PREFERENCES,
  detectHapticPlatform,
  detectIosVersion,
  getHapticCapabilities,
  HAPTIC_PATTERNS,
  resolveInteractionPreferences,
  resolveReducedMotion,
  resolveThemeMode,
  scaleHapticPattern,
  triggerHaptic,
  triggerHapticDetailed,
  markHapticEventHandled,
  wasHapticEventHandled,
} from './haptics';

test('HAPTIC_PATTERNS define subtle Android-friendly vibration durations', () => {
  assert.deepEqual(HAPTIC_PATTERNS.light, [15]);
  assert.deepEqual(HAPTIC_PATTERNS.medium, [30]);
  assert.deepEqual(HAPTIC_PATTERNS.success, [20, 40, 28]);
  assert.deepEqual(HAPTIC_PATTERNS.warning, [30, 50, 30]);
  assert.deepEqual(HAPTIC_PATTERNS.error, [45, 35, 45]);

  for (const pattern of Object.values(HAPTIC_PATTERNS)) {
    assert.ok(pattern.every((ms) => ms >= 10 && ms <= 55));
  }
});

test('scaleHapticPattern adjusts pulse length safely per intensity', () => {
  const subtle = scaleHapticPattern('medium', 'subtle');
  const standard = scaleHapticPattern('medium', 'standard');
  const firm = scaleHapticPattern('medium', 'firm');
  assert.ok(subtle[0] < standard[0]);
  assert.ok(firm[0] > standard[0]);
  assert.ok(firm[0] <= 80);
  // Gaps remain unchanged
  assert.equal(scaleHapticPattern('success', 'firm')[1], HAPTIC_PATTERNS.success[1]);
});

test('detectHapticPlatform and detectIosVersion identify mobile OS accurately', () => {
  assert.equal(
    detectHapticPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0'),
    'android'
  );
  assert.equal(
    detectHapticPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    'ios'
  );
  assert.equal(
    detectHapticPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0'),
    'desktop'
  );
  assert.equal(
    detectIosVersion('Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X)'),
    16.4
  );
  assert.equal(detectIosVersion('Mozilla/5.0 (Linux; Android 14)'), null);
});

test('getHapticCapabilities reports honest iOS non-support and desktop auto-disablement', () => {
  const iosCaps = getHapticCapabilities(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'
  );
  assert.equal(iosCaps.platform, 'ios');
  assert.equal(iosCaps.supportsPhysicalHaptics, false);
  assert.equal(iosCaps.autoDisabledOnDesktop, false);
  assert.match(iosCaps.summary, /does not support browser vibration/i);

  const desktopCaps = getHapticCapabilities(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0'
  );
  assert.equal(desktopCaps.platform, 'desktop');
  assert.equal(desktopCaps.supportsPhysicalHaptics, false);
  assert.equal(desktopCaps.autoDisabledOnDesktop, true);
  assert.match(desktopCaps.summary, /automatically disabled on desktop/i);
});

test('triggerHapticDetailed reports disabled, desktop auto-disabled, and visual fallback truthfully', () => {
  const disabled = triggerHapticDetailed('light', { enabled: false });
  assert.equal(disabled.physicalTriggered, false);
  assert.equal(disabled.method, 'disabled');

  const desktopDisabled = triggerHapticDetailed('success', {
    enabled: true,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0',
  });
  assert.equal(desktopDisabled.ok, false);
  assert.equal(desktopDisabled.physicalTriggered, false);
  assert.equal(desktopDisabled.method, 'disabled');
  assert.equal(desktopDisabled.platform, 'desktop');
  assert.match(desktopDisabled.message, /automatically disabled on desktop/i);

  const fallback = triggerHapticDetailed('success', { enabled: true });
  assert.equal(fallback.physicalTriggered, false);
  assert.equal(fallback.method, 'visual');
  assert.match(fallback.message, /Visual tap feedback/i);

  assert.equal(triggerHaptic('success', { enabled: true }), false);
});

test('resolveInteractionPreferences sanitizes invalid stored values', () => {
  assert.deepEqual(resolveInteractionPreferences(null), DEFAULT_INTERACTION_PREFERENCES);
  assert.deepEqual(
    resolveInteractionPreferences({ hapticsEnabled: 'yes', hapticIntensity: 'extreme', motionMode: 'crazy' }),
    DEFAULT_INTERACTION_PREFERENCES
  );
  assert.deepEqual(
    resolveInteractionPreferences({ hapticsEnabled: false, hapticIntensity: 'firm', motionMode: 'reduced' }),
    { hapticsEnabled: false, hapticIntensity: 'firm', motionMode: 'reduced' }
  );
});

test('resolveReducedMotion honors explicit overrides and system preference', () => {
  assert.equal(resolveReducedMotion('reduced', false), true);
  assert.equal(resolveReducedMotion('full', true), false);
  assert.equal(resolveReducedMotion('system', true), true);
  assert.equal(resolveReducedMotion('system', false), false);
});

test('resolveThemeMode and haptic event deduplication behave deterministically', () => {
  assert.equal(resolveThemeMode('dark'), 'dark');
  assert.equal(resolveThemeMode('light'), 'light');
  assert.equal(resolveThemeMode('invalid'), 'light');

  const evt = new Event('click');
  assert.equal(wasHapticEventHandled(evt), false);
  markHapticEventHandled(evt);
  assert.equal(wasHapticEventHandled(evt), true);
});
