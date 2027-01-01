import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CHURCH_ID } from '../lib/constants';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  computeAttendanceTotal,
  generateMemberCode,
  isNewConvertsDepartment,
  makeNewConvertsDepartmentId,
  NEW_CONVERTS_DEPARTMENT_NAME,
} from '../lib/phase34Utils';
import { canViewDepartments, isActiveAccount, isHQViewer } from '../lib/rbac';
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

async function syncMemberToSqlApi(payload: {
  id: string;
  memberCode: string;
  branchId: string;
  firstName: string;
  lastName: string;
  gender?: string;
  phone?: string;
  email?: string;
  registrationSource?: string;
  departmentOfInterest?: string;
  status?: string;
  joinDate?: string;
  lastAttendedAt?: string | null;
  oneMonthFollowupSentAt?: string | null;
}): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    await fetch('/api/admin/members/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking relational sync
  }
}

function buildBranchScopedQuery(collectionName: string, user: UserProfile, max = 150) {
  if (isHQViewer(user)) {
    return query(
      collection(db, collectionName),
      where('churchId', '==', CHURCH_ID),
      limit(max)
    );
  }
  if (!isActiveAccount(user) || user.branchIds.length === 0) return null;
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
  const joinDate = values.joinDate.trim() || new Date().toISOString().slice(0, 10);
  const lastAttendedAt = values.lastAttendedAt?.trim() || joinDate;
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
    ...(values.photoURL ? { photoURL: values.photoURL.trim().slice(0, 1000) } : {}),
    ...(values.photoStoragePath ? { photoStoragePath: values.photoStoragePath.trim().slice(0, 300) } : {}),
    address: values.address.trim(),
    occupation: values.occupation.trim(),
    familyGroup: values.familyGroup.trim(),
    emergencyContact: values.emergencyContact.trim(),
    joinDate,
    lastAttendedAt,
    oneMonthFollowupSentAt: null,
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
    void syncMemberToSqlApi({
      id,
      memberCode,
      branchId: values.branchId,
      firstName: payload.firstName,
      lastName: payload.lastName,
      gender: payload.gender,
      phone: payload.phone,
      email: payload.email,
      status: payload.status,
      joinDate: payload.joinDate,
      lastAttendedAt,
      oneMonthFollowupSentAt: null,
    });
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
  const nextLastAttended =
    values.lastAttendedAt !== undefined
      ? values.lastAttendedAt.trim() || null
      : (member.lastAttendedAt ?? null);
  const lastAttendedChanged =
    values.lastAttendedAt !== undefined &&
    nextLastAttended !== (member.lastAttendedAt ?? null);
  const nextFollowupStamp = lastAttendedChanged ? null : (member.oneMonthFollowupSentAt ?? null);

  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    gender: values.gender,
    phone: values.phone.trim(),
    email: values.email.trim(),
    dateOfBirth: values.dateOfBirth.trim(),
    ...(values.photoURL !== undefined ? { photoURL: values.photoURL.trim().slice(0, 1000) } : {}),
    ...(values.photoStoragePath !== undefined
      ? { photoStoragePath: values.photoStoragePath.trim().slice(0, 300) }
      : {}),
    address: values.address.trim(),
    occupation: values.occupation.trim(),
    familyGroup: values.familyGroup.trim(),
    emergencyContact: values.emergencyContact.trim(),
    joinDate: values.joinDate.trim(),
    lastAttendedAt: nextLastAttended,
    oneMonthFollowupSentAt: nextFollowupStamp,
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
    void syncMemberToSqlApi({
      id: member.id,
      memberCode: member.memberCode,
      branchId: member.branchId,
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      gender: values.gender,
      phone: values.phone.trim(),
      email: values.email.trim(),
      status: values.status,
      joinDate: values.joinDate.trim(),
      lastAttendedAt: nextLastAttended,
      oneMonthFollowupSentAt: nextFollowupStamp,
    });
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
    void syncMemberToSqlApi({
      id: member.id,
      memberCode: member.memberCode,
      branchId: member.branchId,
      firstName: member.firstName,
      lastName: member.lastName,
      status,
      joinDate: member.joinDate,
      lastAttendedAt: member.lastAttendedAt ?? null,
      oneMonthFollowupSentAt: member.oneMonthFollowupSentAt ?? null,
    });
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
  if (!isActiveAccount(user)) return [];
  if (!canViewDepartments(user)) {
    const branchIds = Array.from(new Set(user.branchIds.filter(Boolean))).slice(0, 30);
    if (branchIds.length === 0) return [];
    const results: Department[] = [];
    for (const branchId of branchIds) {
      const deptId = makeNewConvertsDepartmentId(branchId);
      try {
        const snap = await getDoc(doc(db, 'departments', deptId));
        if (snap.exists()) {
          results.push(snap.data() as Department);
        }
      } catch {
        // Virtual fallback handled in DepartmentsView if document is not yet seeded or accessible
      }
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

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

export async function deleteDepartment(
  actor: UserProfile,
  dept: Department,
  memberships: DepartmentMembership[] = []
): Promise<void> {
  if (isNewConvertsDepartment(dept)) {
    throw new Error(`The default ${NEW_CONVERTS_DEPARTMENT_NAME} department cannot be deleted.`);
  }
  // 1. Cascade delete department rows (reports, memberships, scheduled emails, department) from Cloud SQL
  const token = await auth.currentUser?.getIdToken();
  const resp = await fetch(
    `/api/departments/${encodeURIComponent(dept.id)}?branchId=${encodeURIComponent(dept.branchId)}`,
    {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }
  );
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to delete department.');
  }

  // 2. Cascade delete Firestore memberships + department doc + audit log
  try {
    const targetMemberships = memberships.filter((m) => m.departmentId === dept.id);
    for (let i = 0; i < targetMemberships.length; i += 400) {
      const chunk = targetMemberships.slice(i, i + 400);
      const memBatch = writeBatch(db);
      for (const m of chunk) {
        memBatch.delete(doc(db, 'departmentMemberships', m.id));
      }
      await memBatch.commit();
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'departments', dept.id));
    batch.set(
      doc(db, 'auditLogs', makeId('log')),
      makeAudit(
        actor,
        dept.branchId,
        'department_deleted',
        'department',
        dept.id,
        `Deleted department: ${dept.name} and removed ${targetMemberships.length} roster assignment(s).`
      )
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `departments/${dept.id}`);
  }
}

export async function fetchDepartmentMemberships(
  user: UserProfile
): Promise<DepartmentMembership[]> {
  if (!isActiveAccount(user)) return [];
  if (!canViewDepartments(user)) {
    const branchIds = Array.from(new Set(user.branchIds.filter(Boolean))).slice(0, 30);
    if (branchIds.length === 0) return [];
    const results: DepartmentMembership[] = [];
    for (const branchId of branchIds) {
      const newConvertsId = makeNewConvertsDepartmentId(branchId);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'departmentMemberships'),
            where('departmentId', '==', newConvertsId),
            limit(250)
          )
        );
        results.push(...snap.docs.map((d) => d.data() as DepartmentMembership));
      } catch {
        // Ignore if branch has not seeded New Converts memberships yet
      }
    }
    return results;
  }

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

export async function recordServiceMemberCheckIn(args: {
  actor: UserProfile;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  sessionDate: string;
  serviceTitle: string;
  members: Array<{ id: string; memberCode: string; fullName: string }>;
}): Promise<{ checkedInCount: number }> {
  if (args.members.length === 0) return { checkedInCount: 0 };
  const cleanTitle = args.serviceTitle.trim().slice(0, 120) || 'Service Check-In';
  const attendanceIso = /^\d{4}-\d{2}-\d{2}$/.test(args.sessionDate)
    ? `${args.sessionDate}T10:00:00.000Z`
    : new Date().toISOString();
  const stamp = Date.now().toString(36);
  const batch = writeBatch(db);

  for (const m of args.members.slice(0, 120)) {
    const recId = `attrec-svc-${args.branchId}-${args.sessionDate}-${m.id}-${stamp}`.slice(0, 120);
    batch.set(doc(db, 'attendanceRecords', recId), {
      id: recId,
      churchId: CHURCH_ID,
      branchId: args.branchId,
      departmentId: '',
      sessionDate: args.sessionDate,
      serviceTitle: cleanTitle,
      memberId: m.id,
      memberName: m.fullName.slice(0, 120),
      status: 'present',
      createdBy: args.actor.uid,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'members', m.id), {
      lastAttendedAt: attendanceIso,
      oneMonthFollowupSentAt: null,
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      args.actor,
      args.branchId,
      'attendance_recorded',
      'attendance',
      args.branchId,
      `Checked in ${args.members.length} member(s) for ${cleanTitle} (${args.sessionDate}).`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `attendanceRecords/${args.branchId}`);
  }

  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (idToken) {
      await fetch('/api/admin/members/mark-present', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          branchId: args.branchId,
          branchName: args.branchName,
          branchCode: args.branchCode,
          sessionDate: args.sessionDate,
          serviceTitle: cleanTitle,
          entries: args.members.map((m) => ({
            memberId: m.id,
            memberName: m.fullName,
            status: 'present',
          })),
        }),
      });
    }
  } catch {
    // Non-blocking SQL mirror
  }

  return { checkedInCount: args.members.length };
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
  if (visitor.status === 'converted' || visitor.convertedMemberId) {
    throw new Error('This visitor has already been converted into a member record.');
  }
  const memberId = makeId('mem');
  const memberCode = generateMemberCode();
  const parts = visitor.fullName.trim().split(/\s+/);
  const firstName = parts[0] || visitor.fullName.trim();
  const lastName = parts.slice(1).join(' ') || 'Member';

  const today = new Date().toISOString().slice(0, 10);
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
    joinDate: today,
    lastAttendedAt: today,
    oneMonthFollowupSentAt: null,
    status: 'active' as MemberStatus,
    notes: `Converted from visitor record on ${today}.`,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const newConvertsDeptId = makeNewConvertsDepartmentId(visitor.branchId);
  const newConvertMembershipId = `${newConvertsDeptId}_${memberId}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'members', memberId), memberPayload);
  batch.set(doc(db, 'departmentMemberships', newConvertMembershipId), {
    id: newConvertMembershipId,
    churchId: CHURCH_ID,
    branchId: visitor.branchId,
    departmentId: newConvertsDeptId,
    memberId,
    memberName: `${firstName} ${lastName}`.trim().slice(0, 120),
    roleLabel: 'New Convert',
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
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
      `Converted visitor ${visitor.fullName} into member ${memberCode} and enrolled in ${NEW_CONVERTS_DEPARTMENT_NAME}.`
    )
  );
  try {
    await batch.commit();
    void syncMemberToSqlApi({
      id: memberId,
      memberCode,
      branchId: visitor.branchId,
      firstName,
      lastName,
      gender: 'unspecified',
      phone: visitor.phone || '',
      email: visitor.email || '',
      status: 'active',
      joinDate: today,
      lastAttendedAt: today,
      oneMonthFollowupSentAt: null,
    });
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
    if (!isActiveAccount(user)) return [];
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
    googleFormUrl: (values.googleFormUrl || '').trim().slice(0, 500),
    googleFormId: (values.googleFormId || '').trim().slice(0, 120),
    requiresPayment: Boolean(values.requiresPayment),
    registrationFeeGHS: values.requiresPayment
      ? Math.max(0, Math.round((Number(values.registrationFeeGHS || 0) + Number.EPSILON) * 100) / 100)
      : 0,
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
    googleFormUrl: (values.googleFormUrl || '').trim().slice(0, 500),
    googleFormId: (values.googleFormId || '').trim().slice(0, 120),
    requiresPayment: Boolean(values.requiresPayment),
    registrationFeeGHS: values.requiresPayment
      ? Math.max(0, Math.round((Number(values.registrationFeeGHS || 0) + Number.EPSILON) * 100) / 100)
      : 0,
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
