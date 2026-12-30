import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CHURCH_ID } from '../lib/constants';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { computeAttendanceTotal, generateMemberCode } from '../lib/phase34Utils';
import { isHQViewer } from '../lib/rbac';
import type {
  AttendanceSession,
  AttendanceSessionFormValues,
  AuditAction,
  AuditTargetType,
  ChurchEvent,
  Department,
  DepartmentFormValues,
  DepartmentMembership,
  EventFormValues,
  FollowUp,
  FollowUpChannel,
  Member,
  MemberFormValues,
  MemberStatus,
  MemberTransfer,
  UserProfile,
  Visitor,
  VisitorFormValues,
  VisitorStatus,
} from '../types/chms';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeAudit(
  actor: UserProfile,
  branchId: string,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string,
  summary: string
) {
  return {
    churchId: CHURCH_ID,
    branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action,
    targetType,
    targetId,
    summary: summary.slice(0, 300),
    createdAt: serverTimestamp(),
  };
}

function buildBranchScopedQuery(collectionName: string, user: UserProfile, max = 150) {
  if (isHQViewer(user)) {
    return query(
      collection(db, collectionName),
      where('churchId', '==', CHURCH_ID),
      limit(max)
    );
  }
  if (user.accountStatus !== 'active' || user.branchIds.length === 0) return null;
  return query(
    collection(db, collectionName),
    where('branchId', 'in', user.branchIds.slice(0, 30)),
    limit(max)
  );
}

// ------------------------------------------------------------------
// Members & Transfers
// ------------------------------------------------------------------

export async function fetchMembers(user: UserProfile): Promise<Member[]> {
  const q = buildBranchScopedQuery('members', user, 250);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Member)
      .sort((a, b) =>
        `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`)
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'members');
  }
}

export async function createMember(actor: UserProfile, values: MemberFormValues): Promise<Member> {
  const id = makeId('mem');
  const memberCode = generateMemberCode();
  const payload = {
    id,
    memberCode,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    gender: values.gender,
    phone: values.phone.trim(),
    email: values.email.trim(),
    dateOfBirth: values.dateOfBirth.trim(),
    address: values.address.trim(),
    occupation: values.occupation.trim(),
    familyGroup: values.familyGroup.trim(),
    emergencyContact: values.emergencyContact.trim(),
    joinDate: values.joinDate.trim(),
    status: values.status,
    notes: values.notes.trim(),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'members', id), payload);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId,
      'member_created',
      'member',
      id,
      `Registered member ${payload.firstName} ${payload.lastName} (${memberCode}).`
    )
  );

  try {
    await batch.commit();
    return payload as Member;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `members/${id}`);
  }
}

export async function updateMember(
  actor: UserProfile,
  member: Member,
  values: MemberFormValues
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    gender: values.gender,
    phone: values.phone.trim(),
    email: values.email.trim(),
    dateOfBirth: values.dateOfBirth.trim(),
    address: values.address.trim(),
    occupation: values.occupation.trim(),
    familyGroup: values.familyGroup.trim(),
    emergencyContact: values.emergencyContact.trim(),
    joinDate: values.joinDate.trim(),
    status: values.status,
    notes: values.notes.trim(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      member.branchId,
      values.status === 'archived' ? 'member_archived' : 'member_updated',
      'member',
      member.id,
      `${values.status === 'archived' ? 'Archived' : 'Updated'} member ${values.firstName.trim()} ${values.lastName.trim()} (${member.memberCode}).`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${member.id}`);
  }
}

export async function setMemberStatus(
  actor: UserProfile,
  member: Member,
  status: MemberStatus
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    status,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      member.branchId,
      status === 'archived' ? 'member_archived' : 'member_updated',
      'member',
      member.id,
      `Set ${member.firstName} ${member.lastName} status to ${status}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${member.id}`);
  }
}

export async function transferMember(
  actor: UserProfile,
  member: Member,
  toBranchId: string,
  toBranchName: string,
  reason: string
): Promise<void> {
  const transferId = makeId('trf');
  const transferDate = new Date().toISOString().slice(0, 10);
  const batch = writeBatch(db);

  batch.update(doc(db, 'members', member.id), {
    branchId: toBranchId,
    status: 'active',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'memberTransfers', transferId), {
    id: transferId,
    churchId: CHURCH_ID,
    memberId: member.id,
    memberName: `${member.firstName} ${member.lastName}`.slice(0, 160),
    fromBranchId: member.branchId,
    toBranchId,
    reason: reason.trim().slice(0, 300),
    transferDate,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      toBranchId,
      'member_transferred',
      'member',
      member.id,
      `Transferred ${member.firstName} ${member.lastName} (${member.memberCode}) to ${toBranchName}.`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${member.id}`);
  }
}

export async function fetchMemberTransfers(user: UserProfile): Promise<MemberTransfer[]> {
  try {
    const q = isHQViewer(user)
      ? query(collection(db, 'memberTransfers'), where('churchId', '==', CHURCH_ID), limit(100))
      : user.branchIds.length > 0
      ? query(
          collection(db, 'memberTransfers'),
          where('toBranchId', 'in', user.branchIds.slice(0, 30)),
          limit(100)
        )
      : null;
    if (!q) return [];
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as MemberTransfer)
      .sort((a, b) => b.transferDate.localeCompare(a.transferDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'memberTransfers');
  }
}

// ------------------------------------------------------------------
// Departments & Memberships
// ------------------------------------------------------------------

export async function fetchDepartments(user: UserProfile): Promise<Department[]> {
  const q = buildBranchScopedQuery('departments', user, 150);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Department)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departments');
  }
}

export async function createDepartment(
  actor: UserProfile,
  values: DepartmentFormValues
): Promise<void> {
  const id = makeId('dept');
  const batch = writeBatch(db);
  batch.set(doc(db, 'departments', id), {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    name: values.name.trim(),
    category: values.category.trim(),
    leaderName: values.leaderName.trim(),
    meetingSchedule: values.meetingSchedule.trim(),
    description: values.description.trim(),
    status: values.status,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(actor, values.branchId, 'department_created', 'department', id, `Created department: ${values.name.trim()}.`)
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `departments/${id}`);
  }
}

export async function updateDepartment(
  actor: UserProfile,
  dept: Department,
  values: DepartmentFormValues
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'departments', dept.id), {
    name: values.name.trim(),
    category: values.category.trim(),
    leaderName: values.leaderName.trim(),
    meetingSchedule: values.meetingSchedule.trim(),
    description: values.description.trim(),
    status: values.status,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(actor, dept.branchId, 'department_updated', 'department', dept.id, `Updated department: ${values.name.trim()}.`)
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `departments/${dept.id}`);
  }
}

export async function fetchDepartmentMemberships(
  user: UserProfile
): Promise<DepartmentMembership[]> {
  const q = buildBranchScopedQuery('departmentMemberships', user, 300);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DepartmentMembership);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'departmentMemberships');
  }
}

export async function assignMemberToDepartment(
  actor: UserProfile,
  dept: Department,
  member: Member,
  roleLabel: string
): Promise<void> {
  const id = `${dept.id}_${member.id}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'departmentMemberships', id), {
    id,
    churchId: CHURCH_ID,
    branchId: dept.branchId,
    departmentId: dept.id,
    memberId: member.id,
    memberName: `${member.firstName} ${member.lastName}`.slice(0, 120),
    roleLabel: roleLabel.trim().slice(0, 60),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `departmentMemberships/${id}`);
  }
}

export async function removeDepartmentMembership(membershipId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'departmentMemberships', membershipId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `departmentMemberships/${membershipId}`);
  }
}

// ------------------------------------------------------------------
// Attendance Sessions
// ------------------------------------------------------------------

export async function fetchAttendanceSessions(user: UserProfile): Promise<AttendanceSession[]> {
  const q = buildBranchScopedQuery('attendanceSessions', user, 150);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AttendanceSession)
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'attendanceSessions');
  }
}

export async function createAttendanceSession(
  actor: UserProfile,
  values: AttendanceSessionFormValues
): Promise<void> {
  const id = makeId('att');
  const menCount = Math.max(0, Math.floor(Number(values.menCount || 0)));
  const womenCount = Math.max(0, Math.floor(Number(values.womenCount || 0)));
  const childrenCount = Math.max(0, Math.floor(Number(values.childrenCount || 0)));
  const visitorsCount = Math.max(0, Math.floor(Number(values.visitorsCount || 0)));
  const totalCount = computeAttendanceTotal(menCount, womenCount, childrenCount, visitorsCount);

  const batch = writeBatch(db);
  batch.set(doc(db, 'attendanceSessions', id), {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    title: values.title.trim(),
    serviceType: values.serviceType,
    sessionDate: values.sessionDate.trim(),
    menCount,
    womenCount,
    childrenCount,
    visitorsCount,
    totalCount,
    ...(values.departmentId ? { departmentId: values.departmentId } : {}),
    ...(values.departmentName ? { departmentName: values.departmentName.slice(0, 100) } : {}),
    notes: values.notes.trim(),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId,
      'attendance_recorded',
      'attendance',
      id,
      `Recorded attendance for ${values.title.trim()} (${totalCount} total).`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `attendanceSessions/${id}`);
  }
}

// ------------------------------------------------------------------
// Visitors & Follow-Ups
// ------------------------------------------------------------------

export async function fetchVisitors(user: UserProfile): Promise<Visitor[]> {
  const q = buildBranchScopedQuery('visitors', user, 200);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Visitor)
      .sort((a, b) => b.visitDate.localeCompare(a.visitDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'visitors');
  }
}

export async function createVisitor(
  actor: UserProfile,
  values: VisitorFormValues
): Promise<void> {
  const id = makeId('vis');
  const batch = writeBatch(db);
  batch.set(doc(db, 'visitors', id), {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    fullName: values.fullName.trim(),
    phone: values.phone.trim(),
    email: values.email.trim(),
    visitDate: values.visitDate.trim(),
    serviceType: values.serviceType,
    invitedBy: values.invitedBy.trim(),
    assignedOfficer: values.assignedOfficer.trim(),
    visitCount: 1,
    status: 'new' as VisitorStatus,
    notes: values.notes.trim(),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(actor, values.branchId, 'visitor_created', 'visitor', id, `Logged visitor: ${values.fullName.trim()}.`)
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `visitors/${id}`);
  }
}

export async function updateVisitorStatus(
  visitor: Visitor,
  status: VisitorStatus
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'visitors', visitor.id), {
    status,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `visitors/${visitor.id}`);
  }
}

export async function fetchFollowUps(user: UserProfile): Promise<FollowUp[]> {
  const q = buildBranchScopedQuery('followUps', user, 200);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as FollowUp)
      .sort((a, b) => b.followUpDate.localeCompare(a.followUpDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'followUps');
  }
}

export async function addVisitorFollowUp(
  actor: UserProfile,
  visitor: Visitor,
  channel: FollowUpChannel,
  outcome: string
): Promise<void> {
  const id = makeId('fup');
  const batch = writeBatch(db);
  batch.set(doc(db, 'followUps', id), {
    id,
    churchId: CHURCH_ID,
    branchId: visitor.branchId,
    visitorId: visitor.id,
    channel,
    followUpDate: new Date().toISOString().slice(0, 10),
    outcome: outcome.trim().slice(0, 300),
    recordedByName: actor.displayName.slice(0, 120),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
  if (visitor.status === 'new') {
    batch.update(doc(db, 'visitors', visitor.id), {
      status: 'contacted',
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `followUps/${id}`);
  }
}

export async function convertVisitorToMember(
  actor: UserProfile,
  visitor: Visitor
): Promise<Member> {
  const memberId = makeId('mem');
  const memberCode = generateMemberCode();
  const parts = visitor.fullName.trim().split(/\s+/);
  const firstName = parts[0] || visitor.fullName.trim();
  const lastName = parts.slice(1).join(' ') || 'Member';

  const memberPayload = {
    id: memberId,
    memberCode,
    churchId: CHURCH_ID,
    branchId: visitor.branchId,
    firstName,
    lastName,
    gender: 'unspecified' as const,
    phone: visitor.phone || '',
    email: visitor.email || '',
    dateOfBirth: '',
    address: '',
    occupation: '',
    familyGroup: '',
    emergencyContact: '',
    joinDate: new Date().toISOString().slice(0, 10),
    status: 'active' as MemberStatus,
    notes: `Converted from visitor record on ${new Date().toISOString().slice(0, 10)}.`,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'members', memberId), memberPayload);
  batch.update(doc(db, 'visitors', visitor.id), {
    status: 'converted',
    convertedMemberId: memberId,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      visitor.branchId,
      'visitor_converted',
      'visitor',
      visitor.id,
      `Converted visitor ${visitor.fullName} into member ${memberCode}.`
    )
  );
  try {
    await batch.commit();
    return memberPayload as Member;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `visitors/${visitor.id}`);
  }
}

// ------------------------------------------------------------------
// Events & Programmes
// ------------------------------------------------------------------

export async function fetchEvents(user: UserProfile): Promise<ChurchEvent[]> {
  try {
    if (isHQViewer(user)) {
      const snap = await getDocs(
        query(collection(db, 'events'), where('churchId', '==', CHURCH_ID), limit(150))
      );
      return snap.docs
        .map((d) => d.data() as ChurchEvent)
        .sort((a, b) => a.startDate.localeCompare(b.startDate));
    }
    if (user.accountStatus !== 'active') return [];
    const allowedBranches = Array.from(new Set(['all', ...user.branchIds.slice(0, 29)]));
    const snap = await getDocs(
      query(collection(db, 'events'), where('branchId', 'in', allowedBranches), limit(150))
    );
    return snap.docs
      .map((d) => d.data() as ChurchEvent)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'events');
  }
}

function mapPublicationToLegacyStatus(
  publicationStatus: EventFormValues['publicationStatus'],
  fallback: EventFormValues['status']
): EventFormValues['status'] {
  if (publicationStatus === 'cancelled') return 'cancelled';
  if (publicationStatus === 'completed') return 'completed';
  return fallback === 'ongoing' ? 'ongoing' : 'upcoming';
}

export async function createEvent(
  actor: UserProfile,
  values: EventFormValues
): Promise<ChurchEvent> {
  const id = makeId('evt');
  const legacyStatus = mapPublicationToLegacyStatus(values.publicationStatus, values.status);
  const maxAtt = values.maxAttendance.trim() ? Math.floor(Number(values.maxAttendance.trim())) : 0;
  const nowIso = new Date().toISOString();

  const payload = {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    title: values.title.trim(),
    category: values.category.trim(),
    posterUrl: values.posterUrl.trim(),
    startDate: values.startDate.trim(),
    endDate: values.endDate.trim(),
    startTime: values.startTime.trim(),
    endTime: values.endTime.trim(),
    timezone: values.timezone.trim() || 'Africa/Accra',
    venue: values.venue.trim(),
    organizer: values.organizer.trim(),
    contactEmail: values.contactEmail.trim(),
    contactPhone: values.contactPhone.trim(),
    registrationRequired: Boolean(values.registrationRequired),
    maxAttendance: Number.isFinite(maxAtt) && maxAtt > 0 ? maxAtt : 0,
    visibility: values.visibility,
    description: values.description.trim(),
    status: legacyStatus,
    publicationStatus: values.publicationStatus,
    audienceType: values.audienceType,
    audienceBranchIds: values.audienceBranchIds.slice(0, 50),
    audienceDepartmentIds: values.audienceDepartmentIds.slice(0, 50),
    audienceMemberIds: values.audienceMemberIds.slice(0, 200),
    scheduledPublishAt: values.scheduledPublishAt.trim(),
    publishedAt: values.publicationStatus === 'published' ? nowIso : '',
    notificationSettings: {
      sendOnPublish: Boolean(values.notificationSettings.sendOnPublish),
      send48hReminder: Boolean(values.notificationSettings.send48hReminder),
      send24hReminder: Boolean(values.notificationSettings.send24hReminder),
      notifyOnUpdate: Boolean(values.notificationSettings.notifyOnUpdate),
      rsvpRequired: Boolean(values.notificationSettings.rsvpRequired),
      rsvpDeadline: (values.notificationSettings.rsvpDeadline || '').trim(),
      replyToEmail: (values.notificationSettings.replyToEmail || '').trim(),
    },
    calendarSequence: 0,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'events', id), payload);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId === 'all' ? 'headquarters' : values.branchId,
      values.publicationStatus === 'published' ? 'event_published' : 'event_created',
      'event',
      id,
      `${values.publicationStatus === 'published' ? 'Published' : 'Created'} event (${values.publicationStatus}): ${values.title.trim()}.`
    )
  );
  try {
    await batch.commit();
    return payload as unknown as ChurchEvent;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `events/${id}`);
  }
}

export async function updateEvent(
  actor: UserProfile,
  event: ChurchEvent,
  values: EventFormValues,
  options?: { changeSummary?: string[]; incrementSequence?: boolean }
): Promise<ChurchEvent> {
  const legacyStatus = mapPublicationToLegacyStatus(values.publicationStatus, values.status);
  const maxAtt = values.maxAttendance.trim() ? Math.floor(Number(values.maxAttendance.trim())) : 0;
  const nextSequence = options?.incrementSequence
    ? (event.calendarSequence || 0) + 1
    : event.calendarSequence || 0;
  const nowIso = new Date().toISOString();
  const becamePublished =
    values.publicationStatus === 'published' && event.publicationStatus !== 'published';
  const becameCancelled =
    values.publicationStatus === 'cancelled' && event.publicationStatus !== 'cancelled';

  const updates = {
    title: values.title.trim(),
    category: values.category.trim(),
    posterUrl: values.posterUrl.trim(),
    startDate: values.startDate.trim(),
    endDate: values.endDate.trim(),
    startTime: values.startTime.trim(),
    endTime: values.endTime.trim(),
    timezone: values.timezone.trim() || 'Africa/Accra',
    venue: values.venue.trim(),
    organizer: values.organizer.trim(),
    contactEmail: values.contactEmail.trim(),
    contactPhone: values.contactPhone.trim(),
    registrationRequired: Boolean(values.registrationRequired),
    maxAttendance: Number.isFinite(maxAtt) && maxAtt > 0 ? maxAtt : 0,
    visibility: values.visibility,
    description: values.description.trim(),
    status: legacyStatus,
    publicationStatus: values.publicationStatus,
    audienceType: values.audienceType,
    audienceBranchIds: values.audienceBranchIds.slice(0, 50),
    audienceDepartmentIds: values.audienceDepartmentIds.slice(0, 50),
    audienceMemberIds: values.audienceMemberIds.slice(0, 200),
    scheduledPublishAt: values.scheduledPublishAt.trim(),
    publishedAt: event.publishedAt || (becamePublished ? nowIso : ''),
    notificationSettings: {
      sendOnPublish: Boolean(values.notificationSettings.sendOnPublish),
      send48hReminder: Boolean(values.notificationSettings.send48hReminder),
      send24hReminder: Boolean(values.notificationSettings.send24hReminder),
      notifyOnUpdate: Boolean(values.notificationSettings.notifyOnUpdate),
      rsvpRequired: Boolean(values.notificationSettings.rsvpRequired),
      rsvpDeadline: (values.notificationSettings.rsvpDeadline || '').trim(),
      replyToEmail: (values.notificationSettings.replyToEmail || '').trim(),
    },
    calendarSequence: nextSequence,
    lastChangeSummary: options?.changeSummary || event.lastChangeSummary || [],
    updatedAt: serverTimestamp(),
  };

  const action: AuditAction = becameCancelled
    ? 'event_cancelled'
    : becamePublished
    ? 'event_published'
    : 'event_updated';

  const batch = writeBatch(db);
  batch.update(doc(db, 'events', event.id), updates);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      event.branchId === 'all' ? 'headquarters' : event.branchId,
      action,
      'event',
      event.id,
      `${becameCancelled ? 'Cancelled' : becamePublished ? 'Published' : 'Updated'} event: ${values.title.trim()}.`
    )
  );
  try {
    await batch.commit();
    return { ...event, ...updates } as ChurchEvent;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${event.id}`);
  }
}
