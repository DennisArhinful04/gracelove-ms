import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BREVO_FREE_DAILY_LIMIT,
  buildBrevoEmailPayload,
  buildEmailIdempotencyKey,
  calculateQuotaSummary,
  canSafelyRetryStatus,
  compareQueueItems,
  deduplicateRecipients,
  getNextQuotaResetIso,
  getPriorityForCampaignType,
  getUtcDateKey,
  isConsumerFreemailDomain,
  mapBrevoWebhookEvent,
  planQuotaDispatch,
  shouldAdvanceDeliveryStatus,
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
  assert.equal(
    mapBrevoWebhookEvent('request', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'sent'
  );
  assert.equal(
    mapBrevoWebhookEvent('sent', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'sent'
  );
  assert.equal(
    mapBrevoWebhookEvent('deferred', '2026-12-29T12:03:00Z', '421 busy')?.deliveryStatus,
    'deferred'
  );
  assert.equal(
    mapBrevoWebhookEvent('soft_bounce', '2026-12-29T12:03:00Z', 'Temp fail')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('invalid_email', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('blocked', '2026-12-29T12:03:00Z', 'Blacklist')?.deliveryStatus,
    'blocked'
  );
  assert.equal(
    mapBrevoWebhookEvent('spam', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'complaint'
  );
  assert.equal(
    mapBrevoWebhookEvent('complaint', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'complaint'
  );
  assert.equal(
    mapBrevoWebhookEvent('hardBounce', '2026-12-29T12:00:00Z', 'Permanent fail')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('softBounce', '2026-12-29T12:03:00Z', 'Temp fail')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('invalid', '2026-12-29T12:03:00Z')?.deliveryStatus,
    'bounced'
  );
  assert.equal(
    mapBrevoWebhookEvent('uniqueOpened', '2026-12-29T12:01:00Z')?.openedAt,
    '2026-12-29T12:01:00Z'
  );
  assert.equal(
    mapBrevoWebhookEvent('first_opening', '2026-12-29T12:01:00Z')?.openedAt,
    '2026-12-29T12:01:00Z'
  );
  assert.equal(mapBrevoWebhookEvent('unknown_event'), null);
});

test('Email reliability helpers enforce deduplication, idempotency keys, safe retries, status precedence, and freemail detection', () => {
  assert.equal(isConsumerFreemailDomain('gracelovechapelghana@gmail.com'), true);
  assert.equal(isConsumerFreemailDomain('ADMIN@YAHOO.COM'), true);
  assert.equal(isConsumerFreemailDomain('events@gracelovechapel.org'), false);
  assert.equal(isConsumerFreemailDomain(''), false);

  const key1 = buildEmailIdempotencyKey('evt-1', 'Member@Example.com', 'invitation', 2);
  const key2 = buildEmailIdempotencyKey('evt-1', 'member@example.com', 'invitation', 2);
  assert.equal(key1, key2);
  assert.ok(key1.includes('evt-1'));
  assert.ok(key1.includes(':v2'));

  const deduped = deduplicateRecipients([
    { email: 'Alice@Example.com' },
    { email: '  alice@example.com  ' },
    { email: 'not-an-email' },
    { email: '' },
    { email: null },
    { email: 'bob@example.com' },
  ]);
  assert.equal(deduped.unique.length, 2);
  assert.equal(deduped.skippedDuplicate, 1);
  assert.equal(deduped.skippedInvalid, 3);

  // Never retry accepted, sent, delivered, processing, complaint, cancelled, skipped, or uncertain_timeout
  assert.equal(canSafelyRetryStatus('accepted'), false);
  assert.equal(canSafelyRetryStatus('sent'), false);
  assert.equal(canSafelyRetryStatus('delivered'), false);
  assert.equal(canSafelyRetryStatus('processing'), false);
  assert.equal(canSafelyRetryStatus('complaint'), false);
  assert.equal(canSafelyRetryStatus('cancelled'), false);
  assert.equal(canSafelyRetryStatus('skipped'), false);
  assert.equal(canSafelyRetryStatus('failed', 'uncertain_timeout'), false);
  assert.equal(canSafelyRetryStatus('failed', 'accepted'), false);
  assert.equal(canSafelyRetryStatus('failed', 'definite_rejection'), true);
  assert.equal(canSafelyRetryStatus('deferred', 'temporary_error'), true);

  // Status precedence prevents stale "sent"/"request" from downgrading delivered/bounced/complaint
  assert.equal(shouldAdvanceDeliveryStatus('delivered', 'sent'), false);
  assert.equal(shouldAdvanceDeliveryStatus('bounced', 'sent'), false);
  assert.equal(shouldAdvanceDeliveryStatus('complaint', 'delivered'), false);
  assert.equal(shouldAdvanceDeliveryStatus('accepted', 'delivered'), true);
  assert.equal(shouldAdvanceDeliveryStatus('sent', 'bounced'), true);
  assert.equal(shouldAdvanceDeliveryStatus('deferred', 'delivered'), true);
  assert.equal(shouldAdvanceDeliveryStatus('failed', 'accepted'), true);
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

test('Server-side email provider is strictly Brevo-only with zero Resend references or client-bundle secret leaks', () => {
  const server = fs.readFileSync('server.ts', 'utf8');
  const fn = fs.readFileSync('functions/index.ts', 'utf8');
  const envEx = fs.readFileSync('.env.example', 'utf8');
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const viteCfg = fs.readFileSync('vite.config.ts', 'utf8');
  const membersAuto = fs.readFileSync('src/db/membersAndAutomations.ts', 'utf8');
  const deployMd = fs.readFileSync('DEPLOY.md', 'utf8');

  for (const [label, content] of [
    ['server.ts', server],
    ['functions/index.ts', fn],
    ['.env.example', envEx],
    ['src/db/membersAndAutomations.ts', membersAuto],
    ['DEPLOY.md', deployMd],
  ]) {
    assert.ok(!/sendgrid/i.test(content), `${label} must not reference SendGrid`);
    assert.ok(!/svix/i.test(content), `${label} must not reference Svix`);
    assert.ok(!/RESEND_API_KEY|api\.resend\.com|onboarding@resend\.dev/i.test(content), `${label} must not reference Resend`);
  }

  for (const [label, content] of [
    ['server.ts', server],
    ['functions/index.ts', fn],
    ['.env.example', envEx],
  ]) {
    assert.ok(content.includes('BREVO_API_KEY'), `${label} must support BREVO_API_KEY`);
  }

  assert.ok(server.includes('AUTH_SECRET'), 'server.ts must support AUTH_SECRET');
  assert.ok(envEx.includes('AUTH_SECRET'), '.env.example must document AUTH_SECRET');
  assert.ok(envEx.includes('EMAIL_FROM='), '.env.example must document EMAIL_FROM');
  assert.ok(envEx.includes('IMAGEKIT_PRIVATE_KEY='), '.env.example must document IMAGEKIT_PRIVATE_KEY');
  assert.ok(!viteCfg.includes('RESEND_API_KEY'), 'vite.config.ts must never expose RESEND_API_KEY');
  assert.ok(!viteCfg.includes('BREVO_API_KEY'), 'vite.config.ts must never expose BREVO_API_KEY');
  assert.ok(!viteCfg.includes('IMAGEKIT_PRIVATE_KEY'), 'vite.config.ts must never expose IMAGEKIT_PRIVATE_KEY');
  assert.ok(!viteCfg.includes('AUTH_SECRET'), 'vite.config.ts must never expose AUTH_SECRET');
  assert.ok(!viteCfg.includes('EMAIL_WEBHOOK_SECRET'), 'vite.config.ts must never expose EMAIL_WEBHOOK_SECRET');
  assert.ok(!viteCfg.includes('DATABASE_URL'), 'vite.config.ts must never expose DATABASE_URL');
  assert.ok(!viteCfg.includes('CRON_SECRET'), 'vite.config.ts must never expose CRON_SECRET');

  assert.ok(rules.includes('match /emailUsageDaily/{dateKey}'));
  assert.ok(rules.includes('match /emailQueue/{queueId}'));
  assert.ok(rules.includes("incoming().provider == 'brevo'"));
  assert.ok(rules.includes('incoming().dailyLimit <= 300'));
});
