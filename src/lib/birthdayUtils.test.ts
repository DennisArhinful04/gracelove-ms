import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBirthdayIdempotencyKey,
  buildBirthdayMonthGrid,
  buildBirthdayNotificationDocId,
  canViewMemberBirthday,
  computeBirthdayTiming,
  formatBirthdayNotificationContent,
  getAccraDateParts,
  getBirthdayInYear,
  isLeapYear,
  normalizeReminderDays,
  parseDateOfBirth,
  resolveBirthdayRecipients,
} from './birthdayUtils';
import type { Department, DepartmentMembership, UserProfile } from '../types/chms';

function makeUser(overrides: Partial<UserProfile> & Pick<UserProfile, 'uid' | 'role'>): UserProfile {
  return {
    churchId: 'gracelove-chapel',
    displayName: overrides.uid,
    email: `${overrides.uid}@example.org`,
    accountStatus: 'approved',
    branchIds: [],
    departmentIds: [],
    canView: true,
    canCreate: false,
    canEdit: false,
    canApprove: false,
    canExport: false,
    canArchive: false,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('birthdayUtils', () => {
  it('parses valid dates of birth and rejects impossible dates', () => {
    const valid = parseDateOfBirth('1994-07-15');
    assert.ok(valid);
    assert.equal(valid.month, 7);
    assert.equal(valid.day, 15);
    assert.equal(parseDateOfBirth('2000-02-29')?.iso, '2000-02-29');
    assert.equal(parseDateOfBirth('1999-02-30'), null);
    assert.equal(parseDateOfBirth('1999-13-01'), null);
    assert.equal(parseDateOfBirth('not-a-date'), null);
  });

  it('handles leap-year Feb 29 birthdays on Feb 28 in non-leap years', () => {
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2025), false);
    const nonLeap = getBirthdayInYear(2, 29, 2025);
    assert.equal(nonLeap.getUTCMonth(), 1);
    assert.equal(nonLeap.getUTCDate(), 28);
    const leap = getBirthdayInYear(2, 29, 2028);
    assert.equal(leap.getUTCMonth(), 1);
    assert.equal(leap.getUTCDate(), 29);

    const timingOnFeb28 = computeBirthdayTiming('2000-02-29', new Date('2025-02-28T08:00:00Z'));
    assert.ok(timingOnFeb28);
    assert.equal(timingOnFeb28.daysUntil, 0);
    assert.equal(timingOnFeb28.isLeapDayBirthday, true);
  });

  it('handles cross-year rollover reminders accurately (Jan 5 checked in late December)', () => {
    const dec29 = computeBirthdayTiming('1990-01-05', new Date('2026-12-29T07:00:00Z'));
    assert.ok(dec29);
    assert.equal(dec29.daysUntil, 7);
    assert.equal(dec29.nextBirthdayYear, 2027);

    const jan2 = computeBirthdayTiming('1990-01-05', new Date('2027-01-02T07:00:00Z'));
    assert.ok(jan2);
    assert.equal(jan2.daysUntil, 3);
    assert.equal(jan2.nextBirthdayYear, 2027);

    const jan5 = computeBirthdayTiming('1990-01-05', new Date('2027-01-05T07:00:00Z'));
    assert.ok(jan5);
    assert.equal(jan5.daysUntil, 0);
  });

  it('returns Africa/Accra calendar date parts consistently', () => {
    const parts = getAccraDateParts(new Date('2026-12-31T23:30:00Z'));
    assert.equal(parts.iso, '2026-12-31');
  });

  it('generates deterministic unique idempotency keys and safe Firestore IDs', () => {
    const k1 = buildBirthdayIdempotencyKey('mem-1', 2027, 'upcoming_7d', 'uid-gs');
    const k2 = buildBirthdayIdempotencyKey('mem-1', 2027, 'upcoming_3d', 'uid-gs');
    const k3 = buildBirthdayIdempotencyKey('mem-1', 2027, 'upcoming_7d', 'uid-dept');
    assert.notEqual(k1, k2);
    assert.notEqual(k1, k3);
    assert.equal(buildBirthdayNotificationDocId(k1), buildBirthdayNotificationDocId(k1));
    assert.doesNotMatch(buildBirthdayNotificationDocId(k1), /:/);
  });

  it('routes reminders dynamically to GS and matching Dept Head(s) with deduplication', () => {
    const departments: Department[] = [
      { id: 'choir', churchId: 'gracelove-chapel', branchId: 'knust', name: 'Choir', category: 'Music', status: 'active', createdBy: 'sa', createdAt: '', updatedAt: '' },
      { id: 'media', churchId: 'gracelove-chapel', branchId: 'knust', name: 'Media', category: 'Tech', status: 'active', createdBy: 'sa', createdAt: '', updatedAt: '' },
      { id: 'ushers', churchId: 'gracelove-chapel', branchId: 'knust', name: 'Ushers', category: 'Service', status: 'active', createdBy: 'sa', createdAt: '', updatedAt: '' },
    ];
    const memberships: DepartmentMembership[] = [
      { id: '1', churchId: 'gracelove-chapel', branchId: 'knust', departmentId: 'choir', memberId: 'm1', memberName: 'Grace', createdBy: 'sa', createdAt: '' },
      { id: '2', churchId: 'gracelove-chapel', branchId: 'knust', departmentId: 'media', memberId: 'm1', memberName: 'Grace', createdBy: 'sa', createdAt: '' },
    ];
    const users: UserProfile[] = [
      makeUser({ uid: 'gs-1', role: 'general_secretary', branchIds: [] }),
      makeUser({ uid: 'lead-both', role: 'department_head', branchIds: ['knust'], departmentIds: ['choir', 'media'] }),
      makeUser({ uid: 'lead-ushers', role: 'department_head', branchIds: ['knust'], departmentIds: ['ushers'] }),
      makeUser({ uid: 'lead-other-branch', role: 'department_head', branchIds: ['duase'], departmentIds: ['choir'] }),
      makeUser({ uid: 'lead-pending', role: 'department_head', accountStatus: 'pending', branchIds: ['knust'], departmentIds: ['choir'] }),
      makeUser({
        uid: 'lead-optout',
        role: 'department_head',
        branchIds: ['knust'],
        departmentIds: ['choir'],
        notificationPreferences: { birthdayRemindersEnabled: false, pushNotificationsEnabled: true, inAppRemindersEnabled: true },
      }),
    ];

    const resolved = resolveBirthdayRecipients({
      member: { id: 'm1', branchId: 'knust' },
      memberships,
      departments,
      users,
    });
    assert.deepEqual(resolved.map((r) => r.uid).sort(), ['gs-1', 'lead-both']);
    const multiLead = resolved.find((r) => r.uid === 'lead-both');
    assert.deepEqual(multiLead?.matchedDepartments.sort(), ['Choir', 'Media']);

    // Member with NO departments notifies General Secretary only
    const noDept = resolveBirthdayRecipients({
      member: { id: 'm-none', branchId: 'knust' },
      memberships,
      departments,
      users,
    });
    assert.deepEqual(noDept.map((r) => r.uid), ['gs-1']);
  });

  it('omits age by default and includes it only when explicitly enabled', () => {
    const withoutAge = formatBirthdayNotificationContent({
      memberName: 'Kwame Boateng',
      departmentNames: ['Media'],
      branchName: 'KNUST Branch',
      dateOfBirth: '1995-05-10',
      daysBefore: 0,
      turningAge: 32,
      includeAge: false,
    });
    assert.doesNotMatch(withoutAge.body, /32|Turning/);

    const withAge = formatBirthdayNotificationContent({
      memberName: 'Kwame Boateng',
      departmentNames: ['Media'],
      branchName: 'KNUST Branch',
      dateOfBirth: '1995-05-10',
      daysBefore: 0,
      turningAge: 32,
      includeAge: true,
    });
    assert.match(withAge.body, /Turning: 32/);
  });

  it('enforces RBAC on birthday visibility', () => {
    const memberships: DepartmentMembership[] = [
      { id: '1', churchId: 'gracelove-chapel', branchId: 'knust', departmentId: 'choir', memberId: 'm1', memberName: 'Grace', createdBy: 'sa', createdAt: '' },
    ];
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'sa', role: 'super_admin' }), { id: 'm1', branchId: 'knust' }, memberships), true);
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'gs', role: 'general_secretary' }), { id: 'm1', branchId: 'knust' }, memberships), true);
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'dh-ok', role: 'department_head', branchIds: ['knust'], departmentIds: ['choir'] }), { id: 'm1', branchId: 'knust' }, memberships), true);
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'dh-no', role: 'department_head', branchIds: ['knust'], departmentIds: ['ushers'] }), { id: 'm1', branchId: 'knust' }, memberships), false);
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'fin', role: 'financial_secretary', branchIds: ['knust'] }), { id: 'm1', branchId: 'knust' }, memberships), false);
    assert.equal(canViewMemberBirthday(makeUser({ uid: 'pend', role: 'super_admin', accountStatus: 'pending' }), { id: 'm1', branchId: 'knust' }, memberships), false);
  });

  it('builds a full Sunday–Saturday calendar month grid and normalizes offsets', () => {
    const cells = buildBirthdayMonthGrid(
      2026,
      5,
      [
        {
          memberId: 'm1',
          fullName: 'Abena Asante',
          day: 10,
          month: 5,
          branchId: 'knust',
          branchName: 'KNUST Branch',
          departmentNames: ['Choir'],
          daysUntil: 5,
          isToday: false,
        },
      ],
      new Date('2026-05-05T08:00:00Z')
    );
    assert.equal(cells.length % 7, 0);
    const day10 = cells.find((c) => c.day === 10);
    assert.equal(day10?.entries.length, 1);
    assert.equal(cells.find((c) => c.day === 5)?.isToday, true);
    assert.deepEqual(normalizeReminderDays([0, 7, 3, 7, 99, -2]), [7, 3, 0]);
  });
});
