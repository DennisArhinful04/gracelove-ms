import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBirthdayAlertContent,
  buildOneSignalPayload,
  getPublicOneSignalConfig,
  isCategoryAllowedForRole,
  parseOneSignalConfig,
  sendOneSignalNotification,
} from './onesignalServer';

test('parseOneSignalConfig trims quotes and reports missing server env vars', () => {
  const missing = parseOneSignalConfig({});
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missingVars, ['ONESIGNAL_APP_ID', 'ONESIGNAL_REST_API_KEY']);

  const ok = parseOneSignalConfig({
    ONESIGNAL_APP_ID: '"app-123"',
    ONESIGNAL_REST_API_KEY: "'secret-xyz'",
  });
  assert.equal(ok.configured, true);
  assert.equal(ok.appId, 'app-123');
  assert.equal(ok.restApiKey, 'secret-xyz');
});

test('getPublicOneSignalConfig never leaks REST API key', () => {
  const pub = getPublicOneSignalConfig({
    ONESIGNAL_APP_ID: 'public-app-id',
    ONESIGNAL_REST_API_KEY: 'super-secret-rest-key',
  });
  assert.equal(pub.configured, true);
  assert.equal(pub.appId, 'public-app-id');
  assert.equal('restApiKey' in pub, false);
  assert.equal(JSON.stringify(pub).includes('super-secret-rest-key'), false);
});

test('buildBirthdayAlertContent formats exact respectful copy without sensitive data', () => {
  const alert = buildBirthdayAlertContent({
    memberName: 'Akosua Mensah',
    departmentNames: ['Choir'],
    daysBefore: 0,
    appBaseUrl: 'https://gracelove.example.org/',
  });
  assert.equal(alert.title, '🎂 Birthday Alert!');
  assert.equal(
    alert.message,
    "Today is Akosua Mensah's birthday! They belong to the Choir department. Remember to celebrate and reach out to them."
  );
  assert.equal(alert.url, 'https://gracelove.example.org/birthdays');
});

test('buildOneSignalPayload targets external user IDs or subscription IDs cleanly', () => {
  const byAlias = buildOneSignalPayload('app-1', {
    externalUserIds: ['uid-1', 'uid-1', 'uid-2'],
    title: 'Test Title',
    message: 'Test Body',
    category: 'birthday',
    idempotencyKey: 'bday:m1:2027:birthday_today:uid-1',
  });
  assert.deepEqual(byAlias.include_aliases, { external_id: ['uid-1', 'uid-2'] });
  assert.equal(byAlias.external_id, 'bday:m1:2027:birthday_today:uid-1');

  const bySub = buildOneSignalPayload('app-1', {
    subscriptionIds: ['sub-a'],
    title: 'Sub Test',
    message: 'Body',
    category: 'meeting_reminder',
  });
  assert.deepEqual(bySub.include_subscription_ids, ['sub-a']);
  assert.equal(bySub.include_aliases, undefined);
});

test('sendOneSignalNotification reports unconfigured gracefully without network call', async () => {
  const res = await sendOneSignalNotification(
    {
      externalUserIds: ['uid-1'],
      title: 'Hello',
      message: 'World',
      category: 'birthday',
    },
    { env: {} }
  );
  assert.equal(res.sent, false);
  assert.equal(res.configured, false);
  assert.equal(res.attempts, 0);
});

test('sendOneSignalNotification retries transient 503 and extracts provider message id', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ error: 'temporary' }), { status: 503 });
    }
    return new Response(JSON.stringify({ id: 'os-msg-999' }), { status: 200 });
  }) as unknown as typeof fetch;

  const res = await sendOneSignalNotification(
    {
      externalUserIds: ['uid-1'],
      title: '🎂 Birthday Alert!',
      message: 'Happy birthday!',
      category: 'birthday',
    },
    {
      env: { ONESIGNAL_APP_ID: 'app-1', ONESIGNAL_REST_API_KEY: 'key-1' },
      fetchImpl: mockFetch,
      maxAttempts: 2,
    }
  );
  assert.equal(res.sent, true);
  assert.equal(res.providerMessageId, 'os-msg-999');
  assert.equal(calls, 2);
});

test('isCategoryAllowedForRole enforces existing role permissions', () => {
  assert.equal(isCategoryAllowedForRole('admin_alert', 'super_admin'), true);
  assert.equal(isCategoryAllowedForRole('admin_alert', 'general_member'), false);
  assert.equal(isCategoryAllowedForRole('birthday', 'general_member'), false);
  assert.equal(isCategoryAllowedForRole('birthday', 'general_secretary'), true);
  assert.equal(isCategoryAllowedForRole('birthday', 'department_head'), true);
  assert.equal(isCategoryAllowedForRole('church_announcement', 'general_member'), true);
});
