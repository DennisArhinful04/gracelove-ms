import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBatchRegistrationUrl,
  buildDepartmentMeetingEmailHtml,
  buildSingleRegistrationUrl,
  computeNextScheduledRunIso,
  findBranchDuplicateMember,
  generateBatchToken,
  isBatchSessionActive,
  isScheduledJobDue,
  normalizePhoneForMatch,
  splitFullName,
} from './memberRegistration';
import type { Member } from '../types/chms';

const sampleMembers: Member[] = [
  {
    id: 'mem-1',
    memberCode: 'GLC-0001',
    churchId: 'gracelove-chapel',
    branchId: 'duase',
    firstName: 'Kwame',
    lastName: 'Mensah',
    gender: 'male',
    phone: '+233 24 123 4567',
    email: 'kwame@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'mem-2',
    memberCode: 'GLC-0002',
    churchId: 'gracelove-chapel',
    branchId: 'knust',
    firstName: 'Ama',
    lastName: 'Boateng',
    gender: 'female',
    phone: '0559876543',
    email: 'ama@example.com',
    status: 'active',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  },
];

test('normalizePhoneForMatch unifies Ghana local and +233 numbers', () => {
  assert.equal(normalizePhoneForMatch('+233 24 123 4567'), '0241234567');
  assert.equal(normalizePhoneForMatch('024-123-4567'), '0241234567');
  assert.equal(normalizePhoneForMatch('233241234567'), '0241234567');
});

test('findBranchDuplicateMember enforces branch scoping', () => {
  const dupPhone = findBranchDuplicateMember(sampleMembers, {
    branchId: 'duase',
    phone: '0241234567',
  });
  assert.equal(dupPhone.isDuplicate, true);
  assert.equal(dupPhone.reason, 'phone');
  assert.equal(dupPhone.matchedMember?.id, 'mem-1');

  const dupEmail = findBranchDuplicateMember(sampleMembers, {
    branchId: 'duase',
    email: 'KWAME@EXAMPLE.COM',
  });
  assert.equal(dupEmail.isDuplicate, true);
  assert.equal(dupEmail.reason, 'email');

  const crossBranch = findBranchDuplicateMember(sampleMembers, {
    branchId: 'knust',
    phone: '0241234567',
  });
  assert.equal(crossBranch.isDuplicate, false);
});

test('splitFullName splits safely', () => {
  assert.deepEqual(splitFullName('Kofi Mensah Boateng'), {
    firstName: 'Kofi',
    lastName: 'Mensah Boateng',
  });
  assert.deepEqual(splitFullName('Akosua'), { firstName: 'Akosua', lastName: 'Member' });
});

test('generateBatchToken produces Firestore-safe URL token', () => {
  const token = generateBatchToken('GLC-DUS');
  assert.match(token, /^[a-zA-Z0-9_-]+$/);
  assert.ok(token.startsWith('b-glcdus-'));
});

test('isBatchSessionActive checks status and expiry', () => {
  const now = Date.parse('2026-12-30T10:00:00.000Z');
  assert.equal(isBatchSessionActive({ status: 'active', expiresAt: '' }, now), true);
  assert.equal(isBatchSessionActive({ status: 'OPEN', expiresAt: '' }, now), true);
  assert.equal(
    isBatchSessionActive({ status: 'active', expiresAt: '2026-12-30T12:00:00.000Z' }, now),
    true
  );
  assert.equal(
    isBatchSessionActive({ status: 'active', expiresAt: '2026-12-30T09:00:00.000Z' }, now),
    false
  );
  assert.equal(
    isBatchSessionActive({ status: 'closed', expiresAt: '2026-12-30T12:00:00.000Z' }, now),
    false
  );
  assert.equal(
    isBatchSessionActive({ status: 'CLOSED', expiresAt: '2026-12-30T12:00:00.000Z' }, now),
    false
  );
});

test('computeNextScheduledRunIso computes once/weekly/monthly accurately', () => {
  const base = '2026-12-30T08:00:00.000Z';
  assert.equal(computeNextScheduledRunIso(base, 'once'), null);
  assert.equal(computeNextScheduledRunIso(base, 'weekly'), '2027-01-06T08:00:00.000Z');
  assert.equal(computeNextScheduledRunIso(base, 'monthly'), '2027-01-30T08:00:00.000Z');
});

test('isScheduledJobDue checks active status and due timestamp', () => {
  const now = Date.parse('2026-12-30T10:00:00.000Z');
  assert.equal(isScheduledJobDue({ status: 'active', nextRunAt: '2026-12-30T09:59:00.000Z' }, now), true);
  assert.equal(isScheduledJobDue({ status: 'active', nextRunAt: '2026-12-30T10:30:00.000Z' }, now), false);
  assert.equal(isScheduledJobDue({ status: 'paused', nextRunAt: '2026-12-30T08:00:00.000Z' }, now), false);
});

test('buildDepartmentMeetingEmailHtml escapes untrusted HTML and formats URLs', () => {
  const rendered = buildDepartmentMeetingEmailHtml({
    departmentName: 'Choir <Team>',
    branchName: 'Duase Branch',
    subject: 'Rehearsal Reminder',
    message: 'Bring <script>alert(1)</script> hymn books.',
    meetingDate: '2027-01-02',
    meetingTime: '16:00',
    venue: 'Main Auditorium',
    recipientName: 'Efua Mensah',
  });
  assert.ok(!rendered.html.includes('<script>'));
  assert.ok(rendered.html.includes('&lt;script&gt;'));
  assert.equal(
    buildBatchRegistrationUrl('https://glc.org/', 'b-token-1'),
    'https://glc.org/register/batch/b-token-1'
  );
  assert.equal(
    buildSingleRegistrationUrl('https://glc.org/', 'GLC-DUS'),
    'https://glc.org/register/single?branch=GLC-DUS'
  );
});
