import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../../server';
import { createPool } from '../db/index';

let baseUrl = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']> | null = null;

test.before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server?.address() as AddressInfo | null;
      baseUrl = `http://127.0.0.1:${addr?.port || 0}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
    server = null;
  }
  await createPool().end().catch(() => undefined);
});

test('all growth, follow-up, report, and ImageKit endpoints fail closed with 401 when unauthenticated', async () => {
  const checks: Array<{ method: string; path: string; body?: unknown }> = [
    { method: 'GET', path: '/api/departments/reports' },
    {
      method: 'POST',
      path: '/api/departments/reports',
      body: { branchId: 'duase', departmentId: 'dept-1', monthYear: '2026-12', status: 'DRAFT' },
    },
    { method: 'GET', path: '/api/members/growth' },
    {
      method: 'PUT',
      path: '/api/members/mem-1/growth',
      body: { branchId: 'duase', membershipStage: 'WORKER' },
    },
    { method: 'GET', path: '/api/members/followup-logs' },
    {
      method: 'POST',
      path: '/api/members/mem-1/followup-logs',
      body: { branchId: 'duase', channel: 'CALL', outcome: 'REACHED_POSITIVE' },
    },
    { method: 'POST', path: '/api/imagekit/auth', body: { ownerType: 'member', ownerId: 'mem-1', branchId: 'duase' } },
    { method: 'GET', path: '/api/imagekit/usage' },
    { method: 'POST', path: '/api/imagekit/delete', body: { ownerType: 'member', ownerId: 'mem-1', branchId: 'duase', fileId: 'file_1' } },
  ];

  for (const c of checks) {
    const resp = await fetch(`${baseUrl}${c.path}`, {
      method: c.method,
      headers: c.body ? { 'Content-Type': 'application/json' } : undefined,
      body: c.body ? JSON.stringify(c.body) : undefined,
    });
    assert.equal(resp.status, 401, `${c.method} ${c.path} expected 401, got ${resp.status}`);
    const payload = (await resp.json()) as { error?: string };
    assert.ok(payload.error, `${c.method} ${c.path} should return an error message`);
  }
});

test('public email status, token verify rejection, and calendar ICS endpoints behave cleanly', async () => {
  const statusResp = await fetch(`${baseUrl}/api/email/status`);
  assert.equal(statusResp.status, 200);
  const statusJson = (await statusResp.json()) as { provider?: string; dailyLimit?: number };
  assert.ok(statusJson.provider === 'brevo' || statusJson.provider === 'console');
  assert.equal(statusJson.dailyLimit, 300);

  const invalidTokenResp = await fetch(`${baseUrl}/api/tokens/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'forged.signature' }),
  });
  assert.equal(invalidTokenResp.status, 401);
  const tokenJson = (await invalidTokenResp.json()) as { valid?: boolean };
  assert.equal(tokenJson.valid, false);

  const badIcsResp = await fetch(`${baseUrl}/api/calendar/ics`);
  assert.equal(badIcsResp.status, 400);

  const goodIcsResp = await fetch(
    `${baseUrl}/api/calendar/ics?startDate=2026-12-25&title=Christmas+Service`
  );
  assert.equal(goodIcsResp.status, 200);
  assert.match(goodIcsResp.headers.get('content-type') || '', /text\/calendar/);
  const icsText = await goodIcsResp.text();
  assert.match(icsText, /BEGIN:VCALENDAR/);
  assert.match(icsText, /SUMMARY:Christmas Service/);
});
