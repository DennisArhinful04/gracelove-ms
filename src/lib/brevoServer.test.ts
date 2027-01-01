import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BREVO_EMAIL_API_ENDPOINT,
  buildBirthdayEmailContent,
  getPublicBrevoStatus,
  isValidEmailAddress,
  parseBrevoConfig,
  sendBrevoEmail,
} from './brevoServer';

test('parseBrevoConfig reports missing vars, strips quotes, and defaults sender name', () => {
  const missing = parseBrevoConfig({});
  assert.equal(missing.configured, false);
  assert.deepEqual(missing.missingVars, ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL']);

  const ok = parseBrevoConfig({
    BREVO_API_KEY: '"xkeysib-test-123"',
    BREVO_SENDER_EMAIL: "'info@gracelovechapel.org'",
  });
  assert.equal(ok.configured, true);
  assert.equal(ok.apiKey, 'xkeysib-test-123');
  assert.equal(ok.senderEmail, 'info@gracelovechapel.org');
  assert.equal(ok.senderName, 'GraceLove Chapel');

  const legacyAlias = parseBrevoConfig({
    BREVO_API_KEY: 'xkeysib-legacy',
    EMAIL_FROM: 'GraceLove <office@gracelovechapel.org>',
    BREVO_SENDER_NAME: 'GraceLove HQ',
  });
  assert.equal(legacyAlias.configured, true);
  assert.equal(legacyAlias.senderEmail, 'office@gracelovechapel.org');
  assert.equal(legacyAlias.senderName, 'GraceLove HQ');
});

test('getPublicBrevoStatus never exposes API key or sender email', () => {
  const status = getPublicBrevoStatus({
    BREVO_API_KEY: 'xkeysib-super-secret',
    BREVO_SENDER_EMAIL: 'pastor@gracelovechapel.org',
  });
  assert.deepEqual(status, { configured: true });
  assert.equal(JSON.stringify(status).includes('secret'), false);
  assert.equal(JSON.stringify(status).includes('pastor@'), false);
});

test('isValidEmailAddress accepts valid emails and rejects invalid strings', () => {
  assert.equal(isValidEmailAddress('member@example.org'), true);
  assert.equal(isValidEmailAddress(''), false);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('bad <x@y.com>'), false);
});

test('buildBirthdayEmailContent escapes HTML and includes branded plain-text greeting', () => {
  const content = buildBirthdayEmailContent({
    firstName: '<script>alert(1)</script>Ama',
    lastName: 'Mensah',
    branchName: 'Duase Branch',
  });
  assert.equal(content.htmlContent.includes('<script>'), false);
  assert.equal(content.htmlContent.includes('&lt;script&gt;'), true);
  assert.equal(content.htmlContent.includes('GraceLove Chapel'), true);
  assert.equal(content.textContent.includes('Duase Branch'), true);
});

test('sendBrevoEmail sends expected URL, api-key header, and payload via mocked fetch', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const mockFetch = (async (url: string, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ messageId: '<msg-42@brevo>' }), { status: 201 });
  }) as unknown as typeof fetch;

  const content = buildBirthdayEmailContent({
    firstName: 'Kwame',
    lastName: 'Boateng',
    isTest: true,
  });

  const result = await sendBrevoEmail(
    {
      toEmail: 'kwame@example.org',
      toName: 'Kwame Boateng',
      ...content,
    },
    {
      env: {
        BREVO_API_KEY: 'xkeysib-mock-key',
        BREVO_SENDER_EMAIL: 'noreply@gracelovechapel.org',
        BREVO_SENDER_NAME: 'GraceLove Chapel',
      },
      fetchImpl: mockFetch,
    }
  );

  assert.equal(result.sent, true);
  assert.equal(result.configured, true);
  assert.equal(result.messageId, '<msg-42@brevo>');
  assert.equal(capturedUrl, BREVO_EMAIL_API_ENDPOINT);
  assert.equal(capturedHeaders['api-key'], 'xkeysib-mock-key');
  assert.equal(capturedHeaders['content-type'], 'application/json');
  assert.deepEqual(capturedBody.sender, {
    name: 'GraceLove Chapel',
    email: 'noreply@gracelovechapel.org',
  });
  assert.deepEqual(capturedBody.to, [
    { email: 'kwame@example.org', name: 'Kwame Boateng' },
  ]);
});

test('sendBrevoEmail handles unconfigured env, HTTP error, and network failures gracefully', async () => {
  const unconf = await sendBrevoEmail(
    {
      toEmail: 'member@example.org',
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    },
    { env: {} }
  );
  assert.equal(unconf.sent, false);
  assert.equal(unconf.configured, false);

  const errorFetch = (async () =>
    new Response(JSON.stringify({ code: 'unauthorized', message: 'bad key' }), {
      status: 401,
    })) as unknown as typeof fetch;

  const rejected = await sendBrevoEmail(
    {
      toEmail: 'member@example.org',
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    },
    {
      env: {
        BREVO_API_KEY: 'bad-key',
        BREVO_SENDER_EMAIL: 'noreply@gracelovechapel.org',
      },
      fetchImpl: errorFetch,
    }
  );
  assert.equal(rejected.sent, false);
  assert.equal(rejected.configured, true);
  assert.equal(rejected.statusCode, 401);
  assert.equal(rejected.error?.includes('bad-key'), false);

  const throwingFetch = (async () => {
    throw new Error('ECONNRESET');
  }) as unknown as typeof fetch;

  const netErr = await sendBrevoEmail(
    {
      toEmail: 'member@example.org',
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    },
    {
      env: {
        BREVO_API_KEY: 'good-key',
        BREVO_SENDER_EMAIL: 'noreply@gracelovechapel.org',
      },
      fetchImpl: throwingFetch,
    }
  );
  assert.equal(netErr.sent, false);
  assert.equal(netErr.configured, true);
});
