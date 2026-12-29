import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BREVO_FREE_DAILY_LIMIT,
  buildBrevoEmailPayload,
  calculateQuotaSummary,
  compareQueueItems,
  getNextQuotaResetIso,
  getPriorityForCampaignType,
  getUtcDateKey,
  mapBrevoWebhookEvent,
  planQuotaDispatch,
  shouldCountAsSentToday,
} from './emailQuotaQueue';

test('Brevo free quota allowance enforces 300/day limit and calculates remaining & exhausted state', () => {
  assert.equal(BREVO_FREE_DAILY_LIMIT, 300);

  const partial = calculateQuotaSummary(125, 20, 3, 300, new Date('2026-12-29T12:00:00Z'));
  assert.equal(partial.dailyLimit, 300);
  assert.equal(partial.sentToday, 125);
  assert.equal(partial.remainingToday, 175);
  assert.equal(partial.queuedCount, 20);
  assert.equal(partial.failedToday, 3);
  assert.equal(partial.quotaExhausted, false);
  assert.equal(partial.dateKey, '2026-12-29');
  assert.equal(partial.nextResetAt, '2026-12-30T00:00:00.000Z');

  // Cannot exceed free-tier 300 even if larger number passed
  const capped = calculateQuotaSummary(310, 45, 0, 1000, new Date('2026-12-29T23:55:00Z'));
  assert.equal(capped.dailyLimit, 300);
  assert.equal(capped.remainingToday, 0);
  assert.equal(capped.quotaExhausted, true);
  assert.equal(getUtcDateKey(new Date('2026-12-29T23:59:59Z')), '2026-12-29');
  assert.equal(getNextQuotaResetIso(new Date('2026-12-29T23:59:59Z')), '2026-12-30T00:00:00.000Z');
});

test('Priority queue orders cancellations/updates > invitations > 24h reminders > 48h reminders (FIFO within tier)', () => {
  const cancelP = getPriorityForCampaignType('cancellation');
  const updateP = getPriorityForCampaignType('update');
  const inviteP = getPriorityForCampaignType('invitation');
  const r24P = getPriorityForCampaignType('reminder_24h');
  const r48P = getPriorityForCampaignType('reminder_48h');

  assert.equal(cancelP.priority, 'critical');
  assert.equal(updateP.priority, 'critical');
  assert.equal(inviteP.priority, 'high');
  assert.equal(r24P.priority, 'normal');
  assert.equal(r48P.priority, 'low');

  const items = [
    { id: 'r48', priorityRank: r48P.priorityRank, queuedAt: '2026-12-29T08:00:00Z' },
    { id: 'inv-2', priorityRank: inviteP.priorityRank, queuedAt: '2026-12-29T09:00:00Z' },
    { id: 'cancel', priorityRank: cancelP.priorityRank, queuedAt: '2026-12-29T10:00:00Z' },
    { id: 'inv-1', priorityRank: inviteP.priorityRank, queuedAt: '2026-12-29T08:30:00Z' },
    { id: 'r24', priorityRank: r24P.priorityRank, queuedAt: '2026-12-29T07:00:00Z' },
  ];

  const sorted = [...items].sort(compareQueueItems);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ['cancel', 'inv-1', 'inv-2', 'r24', 'r48']
  );

  // Only 2 remaining sends today -> cancellation + earliest invitation go now; rest deferred safely
  const plan = planQuotaDispatch(items, 2);
  assert.deepEqual(plan.toSendNow.map((i) => i.id), ['cancel', 'inv-1']);
  assert.deepEqual(plan.toDefer.map((i) => i.id), ['inv-2', 'r24', 'r48']);
  assert.equal(plan.toSendNow.length + plan.toDefer.length, items.length);

  // Zero remaining sends -> all safely deferred, none dropped
  const emptyPlan = planQuotaDispatch(items, 0);
  assert.equal(emptyPlan.toSendNow.length, 0);
  assert.equal(emptyPlan.toDefer.length, 5);
});

test('buildBrevoEmailPayload formats official Brevo /v3/smtp/email payload with ICS attachment', () => {
  const payload = buildBrevoEmailPayload({
    senderEmail: 'events@gracelovechapel.org',
    senderName: 'GraceLove Chapel',
    toEmail: 'member@example.com',
    toName: 'Kwame Mensah',
    subject: 'Sunday Worship',
    htmlContent: '<p>Hello</p>',
    textContent: 'Hello',
    replyToEmail: 'office@gracelovechapel.org',
    icsContent: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
    icsFilename: 'sunday-worship.ics',
    idempotencyKey: 'cmp-1:m1',
    tags: ['gracelove-chapel', 'invitation'],
  });

  assert.deepEqual(payload.sender, {
    name: 'GraceLove Chapel',
    email: 'events@gracelovechapel.org',
  });
  assert.deepEqual(payload.to, [{ email: 'member@example.com', name: 'Kwame Mensah' }]);
  assert.equal(payload.htmlContent, '<p>Hello</p>');
  assert.equal(payload.textContent, 'Hello');
  assert.deepEqual(payload.replyTo, { email: 'office@gracelovechapel.org' });
  const attachments = payload.attachment as Array<{ name: string; content: string }>;
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0].name, 'sunday-worship.ics');
  assert.equal(
    Buffer.from(attachments[0].content, 'base64').toString('utf8'),
    'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'
  );
  assert.deepEqual(payload.tags, ['gracelove-chapel', 'invitation']);
});

test('mapBrevoWebhookEvent maps Brevo transactional statuses accurately', () => {
  assert.equal(
    mapBrevoWebhookEvent('delivered', '2026-12-29T12:00:00Z')?.deliveryStatus,
    'delivered'
  );
  assert.equal(
    mapBrevoWebhookEvent('hard_bounce', '2026-12-29T12:00:00Z', 'Mailbox full')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('unique_opened', '2026-12-29T12:01:00Z')?.openedAt,
    '2026-12-29T12:01:00Z'
  );
  assert.equal(
    mapBrevoWebhookEvent('click', '2026-12-29T12:02:00Z')?.clickedAt,
    '2026-12-29T12:02:00Z'
  );
  assert.equal(
    mapBrevoWebhookEvent('error', '2026-12-29T12:03:00Z', 'Rejected')?.deliveryStatus,
    'failed'
  );
  assert.equal(mapBrevoWebhookEvent('unknown_event'), null);
});

test('shouldCountAsSentToday counts only real provider-accepted/delivered/bounced sends for matching UTC day', () => {
  assert.equal(
    shouldCountAsSentToday({ deliveryStatus: 'accepted', sentAt: '2026-12-29T08:00:00Z' }, '2026-12-29'),
    true
  );
  assert.equal(
    shouldCountAsSentToday({ deliveryStatus: 'delivered', sentAt: '2026-12-29T08:00:00Z' }, '2026-12-29'),
    true
  );
  assert.equal(
    shouldCountAsSentToday({ deliveryStatus: 'queued', sentAt: '2026-12-29T08:00:00Z' }, '2026-12-29'),
    false
  );
  assert.equal(
    shouldCountAsSentToday({ deliveryStatus: 'awaiting_provider', sentAt: '2026-12-29T08:00:00Z' }, '2026-12-29'),
    false
  );
  assert.equal(
    shouldCountAsSentToday({ deliveryStatus: 'accepted', sentAt: '2026-12-28T23:59:59Z' }, '2026-12-29'),
    false
  );
});

test('Zero SendGrid or Resend remnants remain in server, Cloud Functions, or .env.example', () => {
  const server = fs.readFileSync('server.ts', 'utf8');
  const fn = fs.readFileSync('functions/index.ts', 'utf8');
  const envEx = fs.readFileSync('.env.example', 'utf8');
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  for (const [label, content] of [
    ['server.ts', server],
    ['functions/index.ts', fn],
    ['.env.example', envEx],
  ]) {
    assert.ok(!/sendgrid/i.test(content), `${label} must not reference SendGrid`);
    assert.ok(!/resend/i.test(content), `${label} must not reference Resend`);
    assert.ok(!/svix/i.test(content), `${label} must not reference Svix`);
    assert.ok(content.includes('BREVO_API_KEY'), `${label} must use BREVO_API_KEY`);
  }

  assert.ok(rules.includes('match /emailUsageDaily/{dateKey}'));
  assert.ok(rules.includes('match /emailQueue/{queueId}'));
  assert.ok(rules.includes("incoming().provider == 'brevo'"));
  assert.ok(rules.includes('incoming().dailyLimit <= 300'));
});
