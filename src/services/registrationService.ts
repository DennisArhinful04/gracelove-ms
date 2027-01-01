import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { CHURCH_ID } from '../lib/constants';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateMemberCode } from '../lib/phase34Utils';
import {
  findBranchDuplicateMember,
  generateBatchToken,
  splitFullName,
} from '../lib/memberRegistration';
import { filterCommunicationRecipients } from '../lib/attendanceAutomations';
import { isHQViewer } from '../lib/rbac';
import type {
  AuditAction,
  AuditTargetType,
  Branch,
  CommunicationAudienceType,
  Department,
  DepartmentMembership,
  EmailRecurrence,
  FollowUpEmailTemplate,
  Member,
  MemberFormValues,
  MemberGender,
  PublicBranchCodeEntry,
  QrRegistrationSubmission,
  RegistrationBatch,
  RegistrationSource,
  ScheduledDepartmentEmail,
  ScheduledEmailFormValues,
  ScheduledEmailSourceType,
  ScheduledEmailStatus,
  UserProfile,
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

async function adminApiFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response | null> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return null;
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${idToken}`);
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return await fetch(url, { ...options, headers });
  } catch {
    return null;
  }
}

export async function fetchCloudSqlQrSubmissions(filters?: {
  batchToken?: string;
  branchId?: string;
}): Promise<QrRegistrationSubmission[]> {
  const sp = new URLSearchParams();
  if (filters?.batchToken) sp.set('batchToken', filters.batchToken);
  if (filters?.branchId) sp.set('branchId', filters.branchId);
  const qs = sp.toString();
  const resp = await adminApiFetch(`/api/admin/qr/submissions${qs ? `?${qs}` : ''}`);
  if (!resp || !resp.ok) return [];
  const data = (await resp.json().catch(() => ({}))) as {
    submissions?: QrRegistrationSubmission[];
  };
  return Array.isArray(data.submissions) ? data.submissions : [];
}

export async function syncDepartmentMembershipToSql(args: {
  membershipId: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  departmentId: string;
  departmentName: string;
  memberId: string;
  memberName: string;
  memberEmail?: string;
  roleLabel?: string;
}): Promise<void> {
  await adminApiFetch('/api/admin/departments/sync-membership', {
    method: 'POST',
    body: JSON.stringify(args),
  });
}

export async function syncScheduledEmailToSql(args: {
  scheduleKey: string;
  branchId: string;
  branchName: string;
  branchCode?: string;
  departmentId?: string;
  departmentName?: string;
  audienceType?: CommunicationAudienceType;
  includeInactive?: boolean;
  sourceType?: ScheduledEmailSourceType;
  recipientCount?: number;
  recipientEmails?: Array<{ name: string; email: string }>;
  subject: string;
  message: string;
  meetingDate?: string;
  meetingTime?: string;
  venue?: string;
  recurrence: string;
  nextRunAt: string;
  status: string;
  lastError?: string;
  lastSentCount?: number;
}): Promise<void> {
  await adminApiFetch('/api/admin/department-emails/sync', {
    method: 'POST',
    body: JSON.stringify(args),
  });
}

export async function recordDepartmentAttendanceBatch(args: {
  actor: UserProfile;
  branch: Branch;
  department: Department;
  sessionDate: string;
  serviceTitle: string;
  entries: Array<{
    memberId: string;
    memberName: string;
    status: 'present' | 'absent' | 'excused';
  }>;
}): Promise<{ savedCount: number }> {
  const cleanTitle = args.serviceTitle.trim().slice(0, 120) || 'Department Meeting';
  const batch = writeBatch(db);
  const stamp = Date.now().toString(36);
  const attendanceIso = /^\d{4}-\d{2}-\d{2}$/.test(args.sessionDate)
    ? `${args.sessionDate}T10:00:00.000Z`
    : new Date().toISOString();

  for (const entry of args.entries) {
    const recordId = `attrec-${args.department.id}-${args.sessionDate}-${entry.memberId}-${stamp}`.slice(0, 120);
    batch.set(doc(db, 'attendanceRecords', recordId), {
      id: recordId,
      churchId: CHURCH_ID,
      branchId: args.branch.branchId,
      departmentId: args.department.id,
      sessionDate: args.sessionDate,
      serviceTitle: cleanTitle,
      memberId: entry.memberId,
      memberName: entry.memberName.slice(0, 120),
      status: entry.status,
      createdBy: args.actor.uid,
      createdAt: serverTimestamp(),
    });
    if (entry.status === 'present') {
      batch.update(doc(db, 'members', entry.memberId), {
        lastAttendedAt: attendanceIso,
        oneMonthFollowupSentAt: null,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      args.actor,
      args.branch.branchId,
      'attendance_recorded',
      'attendance',
      args.department.id,
      `Recorded roll call for ${args.department.name} (${args.sessionDate}): ${args.entries.length} member(s).`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `attendanceRecords/${args.department.id}`);
  }

  // Mirror to Cloud SQL for relational reporting & last_attended_at update
  void adminApiFetch('/api/admin/departments/attendance-records', {
    method: 'POST',
    body: JSON.stringify({
      branchId: args.branch.branchId,
      branchName: args.branch.name,
      branchCode: args.branch.code,
      departmentId: args.department.id,
      departmentName: args.department.name,
      sessionDate: args.sessionDate,
      serviceTitle: cleanTitle,
      entries: args.entries,
    }),
  });

  return { savedCount: args.entries.length };
}

// ------------------------------------------------------------------
// Shared Member Registration Service (MANUAL, BATCH_QR, SINGLE_QR)
// ------------------------------------------------------------------

export async function createMemberWithSource(
  actor: UserProfile,
  values: MemberFormValues & {
    registrationSource?: RegistrationSource;
    registrationBatchId?: string;
    departmentOfInterest?: string;
  }
): Promise<Member> {
  const id = makeId('mem');
  const memberCode = generateMemberCode();
  const source: RegistrationSource = values.registrationSource || 'MANUAL';
  const joinDate = values.joinDate.trim() || new Date().toISOString().slice(0, 10);
  const lastAttendedAt = values.lastAttendedAt?.trim() || joinDate;
  const payload = {
    id,
    memberCode,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    firstName: values.firstName.trim().slice(0, 80),
    lastName: values.lastName.trim().slice(0, 80),
    gender: values.gender,
    phone: values.phone.trim().slice(0, 40),
    email: values.email.trim().slice(0, 160),
    dateOfBirth: values.dateOfBirth.trim().slice(0, 20),
    ...(values.photoURL ? { photoURL: values.photoURL.trim().slice(0, 1000) } : {}),
    ...(values.photoStoragePath
      ? { photoStoragePath: values.photoStoragePath.trim().slice(0, 300) }
      : {}),
    address: values.address.trim().slice(0, 240),
    occupation: values.occupation.trim().slice(0, 100),
    familyGroup: values.familyGroup.trim().slice(0, 100),
    emergencyContact: values.emergencyContact.trim().slice(0, 120),
    joinDate,
    lastAttendedAt,
    oneMonthFollowupSentAt: null,
    status: values.status,
    notes: values.notes.trim().slice(0, 500),
    registrationSource: source,
    ...(values.registrationBatchId ? { registrationBatchId: values.registrationBatchId } : {}),
    ...(values.departmentOfInterest ? { departmentOfInterest: values.departmentOfInterest.slice(0, 100) } : {}),
    createdByName: actor.displayName.slice(0, 120),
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
      source === 'MANUAL' ? 'member_created' : 'qr_member_imported',
      'member',
      id,
      `Registered ${payload.firstName} ${payload.lastName} (${memberCode}) via ${source} by ${actor.displayName}.`
    )
  );

  try {
    await batch.commit();
    void adminApiFetch('/api/admin/members/sync', {
      method: 'POST',
      body: JSON.stringify({
        id,
        memberCode,
        branchId: values.branchId,
        firstName: payload.firstName,
        lastName: payload.lastName,
        gender: payload.gender,
        phone: payload.phone,
        email: payload.email,
        registrationSource: source,
        departmentOfInterest: values.departmentOfInterest || '',
        status: payload.status,
        joinDate,
        lastAttendedAt,
        oneMonthFollowupSentAt: null,
      }),
    });
    return payload as unknown as Member;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `members/${id}`);
  }
}

// ------------------------------------------------------------------
// Public Branch Directory Sync (Zero-PII lookup for Single Branch QR)
// ------------------------------------------------------------------

export async function syncPublicBranchCode(
  branch: Branch,
  departments: Department[]
): Promise<void> {
  const code = branch.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(code)) return;
  const deptNames = Array.from(
    new Set(
      departments
        .filter((d) => d.branchId === branch.branchId && d.status === 'active')
        .map((d) => d.name.trim())
        .filter(Boolean)
    )
  ).slice(0, 40);

  const payload = {
    branchCode: code,
    branchId: branch.branchId,
    branchName: branch.name.slice(0, 120),
    churchId: CHURCH_ID,
    status: branch.status,
    departmentNames: deptNames,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'publicBranchCodes', code), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publicBranchCodes/${code}`);
  }

  // Mirror branch directory & department dropdown options to Cloud SQL for public API validation
  void adminApiFetch('/api/admin/qr/sync-branch', {
    method: 'POST',
    body: JSON.stringify({
      branchId: branch.branchId,
      name: branch.name,
      code,
      status: branch.status,
      departmentNames: deptNames,
    }),
  });
}

export async function fetchPublicBranchCode(
  branchCode: string
): Promise<PublicBranchCodeEntry | null> {
  const code = branchCode.trim().toUpperCase();
  if (!code || !/^[A-Z0-9-]+$/.test(code)) return null;
  try {
    const snap = await getDoc(doc(db, 'publicBranchCodes', code));
    if (!snap.exists()) return null;
    return snap.data() as PublicBranchCodeEntry;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// Live Batch QR Registration Sessions
// ------------------------------------------------------------------

export async function startRegistrationBatch(
  actor: UserProfile,
  branch: Branch,
  title: string,
  expiresAt?: string
): Promise<RegistrationBatch> {
  const token = generateBatchToken(branch.code);
  const payload = {
    id: token,
    token,
    churchId: CHURCH_ID,
    branchId: branch.branchId,
    branchName: branch.name.slice(0, 120),
    branchCode: branch.code.toUpperCase(),
    title: title.trim().slice(0, 140),
    status: 'active' as const,
    ...(expiresAt?.trim() ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'registrationBatches', token), payload);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      branch.branchId,
      'registration_batch_started',
      'registration_batch',
      token,
      `Started live QR batch session "${payload.title}" for ${branch.name}.`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `registrationBatches/${token}`);
  }

  // Mirror batch session to Cloud SQL so /api/public/register/batch/:token validates server-side
  await adminApiFetch('/api/admin/qr/batches', {
    method: 'POST',
    body: JSON.stringify({
      token,
      branchId: branch.branchId,
      branchName: branch.name,
      branchCode: branch.code.toUpperCase(),
      title: payload.title,
      expiresAt: expiresAt?.trim() ? new Date(expiresAt).toISOString() : null,
    }),
  });

  return payload as unknown as RegistrationBatch;
}

export async function closeRegistrationBatch(
  actor: UserProfile,
  batchSession: RegistrationBatch
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrationBatches', batchSession.id), {
    status: 'closed',
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      batchSession.branchId,
      'registration_batch_closed',
      'registration_batch',
      batchSession.id,
      `Closed live QR batch session "${batchSession.title}".`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `registrationBatches/${batchSession.id}`);
  }

  // Immediately close batch in Cloud SQL so public API returns 410 Gone
  await adminApiFetch(`/api/admin/qr/batches/${encodeURIComponent(batchSession.token || batchSession.id)}/close`, {
    method: 'PATCH',
  });
}

export function subscribeRegistrationBatches(
  user: UserProfile,
  onData: (batches: RegistrationBatch[]) => void
): Unsubscribe {
  const q = isHQViewer(user)
    ? query(collection(db, 'registrationBatches'), where('churchId', '==', CHURCH_ID), limit(100))
    : user.branchIds.length > 0
    ? query(
        collection(db, 'registrationBatches'),
        where('branchId', 'in', user.branchIds.slice(0, 30)),
        limit(100)
      )
    : null;

  if (!q) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as RegistrationBatch)
        .sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (err) => {
      console.error('Batch subscription error:', err);
    }
  );
}

export async function fetchBatchByToken(token: string): Promise<RegistrationBatch | null> {
  const clean = token.trim();
  if (!clean || !/^[a-zA-Z0-9_-]+$/.test(clean)) return null;
  try {
    const snap = await getDoc(doc(db, 'registrationBatches', clean));
    if (!snap.exists()) return null;
    return snap.data() as RegistrationBatch;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------
// Public QR Submissions & Live Admin Incoming Feed
// ------------------------------------------------------------------

export async function submitPublicQrRegistration(args: {
  source: 'BATCH_QR' | 'SINGLE_QR';
  branchId: string;
  branchCode: string;
  batchToken?: string;
  fullName: string;
  phone: string;
  email?: string;
  gender: MemberGender;
  departmentOfInterest?: string;
}): Promise<{ id: string }> {
  const id = makeId('qr');
  const payload = {
    id,
    churchId: CHURCH_ID,
    branchId: args.branchId,
    branchCode: args.branchCode.toUpperCase(),
    source: args.source,
    ...(args.batchToken ? { batchToken: args.batchToken } : {}),
    fullName: args.fullName.trim().slice(0, 120),
    phone: args.phone.trim().slice(0, 32),
    ...(args.email?.trim() ? { email: args.email.trim().slice(0, 160) } : {}),
    gender: args.gender,
    ...(args.departmentOfInterest?.trim()
      ? { departmentOfInterest: args.departmentOfInterest.trim().slice(0, 100) }
      : {}),
    status: 'pending' as const,
    submittedAtIso: new Date().toISOString(),
    createdAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'qrRegistrations', id), payload);
  return { id };
}

export function subscribeQrSubmissions(
  user: UserProfile,
  onData: (submissions: QrRegistrationSubmission[]) => void
): Unsubscribe {
  const q = isHQViewer(user)
    ? query(collection(db, 'qrRegistrations'), where('churchId', '==', CHURCH_ID), limit(250))
    : user.branchIds.length > 0 &&
      (user.role === 'branch_pastor' || user.role === 'general_secretary')
    ? query(
        collection(db, 'qrRegistrations'),
        where('branchId', 'in', user.branchIds.slice(0, 30)),
        limit(250)
      )
    : null;

  if (!q) {
    onData([]);
    return () => undefined;
  }

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as QrRegistrationSubmission)
        .sort((a, b) => b.submittedAtIso.localeCompare(a.submittedAtIso));
      onData(list);
    },
    (err) => {
      console.error('QR submissions subscription error:', err);
    }
  );
}

export async function importQrSubmissionToMember(
  actor: UserProfile,
  submission: QrRegistrationSubmission,
  existingMembers: Member[],
  options?: { allowDuplicate?: boolean }
): Promise<{ imported: boolean; member?: Member; duplicateReason?: string }> {
  const dup = findBranchDuplicateMember(existingMembers, {
    branchId: submission.branchId,
    phone: submission.phone,
    email: submission.email,
  });

  if (dup.isDuplicate && !options?.allowDuplicate) {
    if (submission.id.startsWith('qrsql-')) {
      await adminApiFetch(`/api/admin/qr/submissions/${encodeURIComponent(submission.id)}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'duplicate_flagged' }),
      });
    } else {
      await updateDoc(doc(db, 'qrRegistrations', submission.id), {
        status: 'duplicate_flagged',
      });
    }
    return {
      imported: false,
      duplicateReason:
        dup.reason === 'both'
          ? `Phone & email match ${dup.matchedMember?.firstName} ${dup.matchedMember?.lastName}`
          : dup.reason === 'phone'
          ? `Phone matches ${dup.matchedMember?.firstName} ${dup.matchedMember?.lastName}`
          : `Email matches ${dup.matchedMember?.firstName} ${dup.matchedMember?.lastName}`,
    };
  }

  const { firstName, lastName } = splitFullName(submission.fullName);
  const created = await createMemberWithSource(actor, {
    branchId: submission.branchId,
    firstName,
    lastName,
    gender: submission.gender,
    phone: submission.phone,
    email: submission.email || '',
    dateOfBirth: '',
    address: '',
    occupation: '',
    familyGroup: '',
    emergencyContact: '',
    joinDate: submission.submittedAtIso.slice(0, 10),
    status: 'active',
    notes: submission.departmentOfInterest
      ? `Interested in department: ${submission.departmentOfInterest}`
      : '',
    registrationSource: submission.source,
    registrationBatchId: submission.batchToken,
    departmentOfInterest: submission.departmentOfInterest,
  });

  if (submission.id.startsWith('qrsql-')) {
    await adminApiFetch(`/api/admin/qr/submissions/${encodeURIComponent(submission.id)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status: 'imported', importedMemberId: created.id }),
    });
  } else {
    await updateDoc(doc(db, 'qrRegistrations', submission.id), {
      status: 'imported',
      importedMemberId: created.id,
    });
  }

  return { imported: true, member: created };
}

export async function dismissQrSubmission(submissionId: string): Promise<void> {
  if (submissionId.startsWith('qrsql-')) {
    await adminApiFetch(`/api/admin/qr/submissions/${encodeURIComponent(submissionId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status: 'dismissed' }),
    });
    return;
  }
  await updateDoc(doc(db, 'qrRegistrations', submissionId), {
    status: 'dismissed',
  });
}

// ------------------------------------------------------------------
// Scheduled Department Emails & Brevo Dispatcher
// ------------------------------------------------------------------

export async function fetchScheduledEmails(user: UserProfile): Promise<ScheduledDepartmentEmail[]> {
  if (user.role === 'financial_secretary' || user.role === 'general_member') {
    return [];
  }
  const q = isHQViewer(user)
    ? query(collection(db, 'scheduledEmails'), where('churchId', '==', CHURCH_ID), limit(200))
    : user.branchIds.length > 0
    ? query(
        collection(db, 'scheduledEmails'),
        where('branchId', 'in', Array.from(new Set(['all', ...user.branchIds.slice(0, 29)]))),
        limit(200)
      )
    : null;

  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ScheduledDepartmentEmail)
      .sort((a, b) => b.nextRunAt.localeCompare(a.nextRunAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'scheduledEmails');
  }
}

export async function fetchCloudSqlCommunicationJobs(
  branchId?: string
): Promise<ScheduledDepartmentEmail[]> {
  const qs = branchId && branchId !== 'all' ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const resp = await adminApiFetch(`/api/communications/jobs${qs}`);
  if (!resp || !resp.ok) return [];
  const data = (await resp.json().catch(() => ({}))) as {
    jobs?: ScheduledDepartmentEmail[];
  };
  return Array.isArray(data.jobs) ? data.jobs : [];
}

export async function createScheduledEmail(
  actor: UserProfile,
  department: Department,
  values: ScheduledEmailFormValues,
  branchName?: string
): Promise<ScheduledDepartmentEmail> {
  const id = makeId('sch');
  const nextRunIso = values.nextRunAt
    ? new Date(values.nextRunAt).toISOString()
    : new Date(`${values.meetingDate}T${values.meetingTime || '09:00'}:00.000Z`).toISOString();

  const payload = {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    branchName: (branchName || department.branchId).slice(0, 120),
    departmentId: department.id,
    departmentName: department.name.slice(0, 120),
    audienceType: (values.audienceType || 'department') as CommunicationAudienceType,
    includeInactive: Boolean(values.includeInactive),
    sourceType: 'department_reminder' as ScheduledEmailSourceType,
    subject: values.subject.trim().slice(0, 140),
    message: values.message.trim().slice(0, 2000),
    meetingDate: values.meetingDate.trim(),
    meetingTime: values.meetingTime.trim() || '09:00',
    venue: values.venue.trim().slice(0, 160),
    recurrence: values.recurrence as EmailRecurrence,
    nextRunAt: nextRunIso,
    status: 'active' as ScheduledEmailStatus,
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'scheduledEmails', id), payload);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId === 'all' ? 'headquarters' : values.branchId,
      'scheduled_email_created',
      'scheduled_email',
      id,
      `Scheduled ${values.recurrence} meeting reminder for ${department.name}: "${payload.subject}".`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheduledEmails/${id}`);
  }

  void syncScheduledEmailToSql({
    scheduleKey: id,
    branchId: values.branchId,
    branchName: branchName || department.branchId,
    departmentId: department.id,
    departmentName: department.name,
    audienceType: payload.audienceType,
    includeInactive: payload.includeInactive,
    sourceType: 'department_reminder',
    subject: payload.subject,
    message: payload.message,
    meetingDate: payload.meetingDate,
    meetingTime: payload.meetingTime,
    venue: payload.venue,
    recurrence: payload.recurrence,
    nextRunAt: payload.nextRunAt,
    status: payload.status,
  });

  return payload as unknown as ScheduledDepartmentEmail;
}

export async function updateScheduledEmailStatus(
  actor: UserProfile,
  job: ScheduledDepartmentEmail,
  status: ScheduledEmailStatus,
  meta?: { lastSentAt?: string; lastSentCount?: number; nextRunAt?: string; lastError?: string }
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'scheduledEmails', job.id), {
    status,
    ...(meta?.lastSentAt ? { lastSentAt: meta.lastSentAt } : {}),
    ...(typeof meta?.lastSentCount === 'number' ? { lastSentCount: meta.lastSentCount } : {}),
    ...(meta?.nextRunAt ? { nextRunAt: meta.nextRunAt } : {}),
    ...(meta?.lastError !== undefined ? { lastError: meta.lastError.slice(0, 300) } : {}),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      job.branchId === 'all' ? 'headquarters' : job.branchId,
      'scheduled_email_updated',
      'scheduled_email',
      job.id,
      `Updated scheduled email "${job.subject}" to ${status}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `scheduledEmails/${job.id}`);
  }

  void syncScheduledEmailToSql({
    scheduleKey: job.id,
    branchId: job.branchId,
    branchName: job.branchName || job.branchId,
    departmentId: job.departmentId || '',
    departmentName: job.departmentName || '',
    audienceType: job.audienceType || (job.departmentId ? 'department' : 'all_active'),
    includeInactive: Boolean(job.includeInactive),
    sourceType: job.sourceType || 'department_reminder',
    recipientCount: job.recipientCount,
    subject: job.subject,
    message: job.message,
    meetingDate: job.meetingDate,
    meetingTime: job.meetingTime,
    venue: job.venue,
    recurrence: job.recurrence,
    nextRunAt: meta?.nextRunAt || job.nextRunAt,
    status,
    lastError: meta?.lastError,
    lastSentCount: meta?.lastSentCount,
  });
}

export async function dispatchCommunicationCampaign(args: {
  actor: UserProfile;
  branchId: string;
  branchName: string;
  branchCode?: string;
  audienceType: 'all_active' | 'department' | 'leadership';
  departmentId?: string;
  departmentName?: string;
  includeInactive: boolean;
  subject: string;
  message: string;
  meetingDate?: string;
  meetingTime?: string;
  venue?: string;
  recurrence: EmailRecurrence;
  nextRunAt: string;
  sendNow: boolean;
  alsoPostNoticeboard?: boolean;
  publishDate?: string;
  expiresAt?: string;
  members: Member[];
  memberships: DepartmentMembership[];
  users: UserProfile[];
}): Promise<{
  ok: boolean;
  scheduleKey: string;
  status: ScheduledEmailStatus;
  recipientCount: number;
  sentCount: number;
  queuedCount: number;
  failedCount: number;
  message?: string;
  error?: string;
}> {
  const scheduleKey = makeId('comm');
  const resolvedRecipients = filterCommunicationRecipients({
    audienceType: args.audienceType,
    branchId: args.branchId,
    departmentId: args.departmentId,
    includeInactive: args.includeInactive,
    members: args.members,
    memberships: args.memberships,
    users: args.users,
  });

  const nextRunIso = args.nextRunAt
    ? new Date(args.nextRunAt).toISOString()
    : new Date().toISOString();

  const audienceLabel =
    args.audienceType === 'department'
      ? args.departmentName || 'Department'
      : args.audienceType === 'leadership'
      ? 'Leadership Team'
      : args.includeInactive
      ? 'All Members (Including Inactive)'
      : 'All Active Members';

  const resp = await adminApiFetch('/api/communications/dispatch', {
    method: 'POST',
    body: JSON.stringify({
      scheduleKey,
      branchId: args.branchId,
      branchName: args.branchName,
      branchCode: args.branchCode,
      departmentId: args.departmentId || '',
      departmentName: args.departmentName || audienceLabel,
      audienceType: args.audienceType,
      audienceLabel,
      includeInactive: args.includeInactive,
      subject: args.subject.trim().slice(0, 140),
      message: args.message.trim().slice(0, 2000),
      meetingDate: (args.meetingDate || '').trim(),
      meetingTime: (args.meetingTime || '').trim(),
      venue: (args.venue || '').trim(),
      recurrence: args.recurrence,
      nextRunAt: nextRunIso,
      sendNow: args.sendNow,
      recipients: resolvedRecipients,
    }),
  });

  const apiData = (await resp?.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: ScheduledEmailStatus;
    recipientCount?: number;
    sentCount?: number;
    queuedCount?: number;
    failedCount?: number;
    nextRunAt?: string;
    lastError?: string;
    message?: string;
    error?: string;
  };

  if (!resp || !resp.ok || !apiData?.ok) {
    return {
      ok: false,
      scheduleKey,
      status: 'FAILED',
      recipientCount: resolvedRecipients.length,
      sentCount: 0,
      queuedCount: 0,
      failedCount: 0,
      error: apiData?.error || 'Could not dispatch or schedule communication.',
    };
  }

  const finalStatus: ScheduledEmailStatus =
    apiData.status || (args.sendNow ? 'QUEUED' : args.recurrence === 'once' ? 'SCHEDULED' : 'active');
  const sentCount = apiData.sentCount || 0;
  const queuedCount = apiData.queuedCount || 0;
  const failedCount = apiData.failedCount || 0;

  const batch = writeBatch(db);
  batch.set(doc(db, 'scheduledEmails', scheduleKey), {
    id: scheduleKey,
    churchId: CHURCH_ID,
    branchId: args.branchId,
    branchName: args.branchName.slice(0, 120),
    departmentId: args.departmentId || '',
    departmentName: (args.departmentName || audienceLabel).slice(0, 120),
    audienceType: args.audienceType,
    includeInactive: args.includeInactive,
    sourceType: 'communication' as ScheduledEmailSourceType,
    recipientCount: apiData.recipientCount ?? resolvedRecipients.length,
    subject: args.subject.trim().slice(0, 140),
    message: args.message.trim().slice(0, 2000),
    meetingDate: (args.meetingDate || '').trim().slice(0, 20),
    meetingTime: (args.meetingTime || '').trim().slice(0, 20),
    venue: (args.venue || '').trim().slice(0, 160),
    recurrence: args.recurrence,
    nextRunAt: apiData.nextRunAt || nextRunIso,
    ...(sentCount > 0 ? { lastSentAt: new Date().toISOString() } : {}),
    lastSentCount: sentCount,
    ...(apiData.lastError || apiData.message
      ? { lastError: (apiData.lastError || apiData.message || '').slice(0, 300) }
      : {}),
    status: finalStatus,
    createdBy: args.actor.uid,
    createdByName: args.actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (args.alsoPostNoticeboard) {
    const annId = makeId('ann');
    const ntfId = makeId('ntf');
    batch.set(doc(db, 'announcements', annId), {
      id: annId,
      churchId: CHURCH_ID,
      branchId: args.branchId,
      ...(args.departmentName ? { departmentName: args.departmentName.slice(0, 80) } : {}),
      title: args.subject.trim().slice(0, 140),
      body: args.message.trim().slice(0, 2000),
      category: args.audienceType === 'department' ? 'Department' : 'General',
      priority: 'normal',
      status: 'published',
      publishDate: (args.publishDate || '').trim() || new Date().toISOString().slice(0, 10),
      expiresAt: (args.expiresAt || '').trim(),
      pinned: false,
      createdBy: args.actor.uid,
      createdByName: args.actor.displayName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', ntfId), {
      id: ntfId,
      churchId: CHURCH_ID,
      branchId: args.branchId,
      title: args.subject.trim().slice(0, 120),
      message: `${audienceLabel} · ${args.message.trim().slice(0, 180)}`.slice(0, 240),
      category: 'announcement',
      targetModule: 'announcements',
      targetId: annId,
      createdBy: args.actor.uid,
      createdAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      args.actor,
      args.branchId === 'all' ? 'headquarters' : args.branchId,
      args.sendNow ? 'communication_sent' : 'communication_scheduled',
      'scheduled_email',
      scheduleKey,
      `${args.sendNow ? 'Dispatched' : 'Scheduled'} "${args.subject.trim().slice(0, 80)}" to ${audienceLabel} (${apiData.recipientCount ?? resolvedRecipients.length} recipients).`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheduledEmails/${scheduleKey}`);
  }

  return {
    ok: true,
    scheduleKey,
    status: finalStatus,
    recipientCount: apiData.recipientCount ?? resolvedRecipients.length,
    sentCount,
    queuedCount,
    failedCount,
    message: apiData.message || apiData.lastError,
  };
}

export async function triggerAttendanceAutomationsRun(args: {
  actor: UserProfile;
  branchId: string;
  churchName?: string;
  branches: Branch[];
  members: Member[];
}): Promise<{
  ok: boolean;
  evaluatedCount: number;
  oneMonthCount: number;
  threeMonthInactivatedCount: number;
  sentCount: number;
  queuedCount: number;
  failedCount: number;
  error?: string;
}> {
  const scopedBranches =
    args.branchId && args.branchId !== 'all'
      ? args.branches.filter((b) => b.branchId === args.branchId)
      : args.branches;
  const scopedMembers =
    args.branchId && args.branchId !== 'all'
      ? args.members.filter((m) => m.branchId === args.branchId)
      : args.members;

  const resp = await adminApiFetch('/api/cron/attendance-automations', {
    method: 'POST',
    body: JSON.stringify({
      branchId: args.branchId,
      churchName: args.churchName,
      branches: scopedBranches.map((b) => ({
        branchId: b.branchId,
        name: b.name,
        code: b.code,
        status: b.status,
      })),
      members: scopedMembers.map((m) => ({
        id: m.id,
        memberCode: m.memberCode,
        branchId: m.branchId,
        firstName: m.firstName,
        lastName: m.lastName,
        gender: m.gender,
        phone: m.phone || '',
        email: m.email || '',
        registrationSource: m.registrationSource || 'MANUAL',
        departmentOfInterest: m.departmentOfInterest || '',
        status: m.status,
        joinDate: m.joinDate || '',
        lastAttendedAt: m.lastAttendedAt ?? m.joinDate ?? null,
        oneMonthFollowupSentAt: m.oneMonthFollowupSentAt ?? null,
      })),
    }),
  });

  const data = (await resp?.json().catch(() => ({}))) as {
    ok?: boolean;
    evaluatedCount?: number;
    oneMonthCount?: number;
    threeMonthInactivatedCount?: number;
    sentCount?: number;
    queuedCount?: number;
    failedCount?: number;
    followups?: Array<{
      memberId: string;
      branchId: string;
      branchName: string;
      fullName: string;
      email: string;
      daysAbsent: number;
      scheduleKey: string;
      subject: string;
      message: string;
      status: 'SENT' | 'QUEUED' | 'FAILED';
      oneMonthFollowupSentAt: string;
      lastError?: string;
    }>;
    inactivatedMembers?: Array<{
      id: string;
      memberCode: string;
      branchId: string;
      fullName: string;
      daysAbsent: number;
    }>;
    error?: string;
  };

  if (!resp || !resp.ok || !data?.ok) {
    return {
      ok: false,
      evaluatedCount: 0,
      oneMonthCount: 0,
      threeMonthInactivatedCount: 0,
      sentCount: 0,
      queuedCount: 0,
      failedCount: 0,
      error: data?.error || 'Could not run attendance automation check.',
    };
  }

  const followups = data.followups || [];
  const inactivated = data.inactivatedMembers || [];

  if (followups.length > 0 || inactivated.length > 0) {
    const batch = writeBatch(db);
    for (const item of inactivated) {
      batch.update(doc(db, 'members', item.id), {
        status: 'inactive',
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'auditLogs', makeId('log')),
        makeAudit(
          args.actor,
          item.branchId,
          'member_auto_inactivated',
          'member',
          item.id,
          `Auto-inactivated ${item.fullName} (${item.memberCode}) after ${item.daysAbsent} days without recorded attendance.`
        )
      );
      if (item.branchId && item.branchId !== 'all') {
        const ntfId = makeId('ntf');
        batch.set(doc(db, 'notifications', ntfId), {
          id: ntfId,
          churchId: CHURCH_ID,
          branchId: item.branchId,
          title: 'Member Marked Inactive (90+ Days)'.slice(0, 120),
          message: `${item.fullName} (${item.memberCode}) auto-inactivated after ${item.daysAbsent} days absent.`.slice(0, 240),
          category: 'system',
          targetModule: 'members',
          targetId: item.id,
          createdBy: args.actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    for (const fup of followups) {
      if (fup.status === 'SENT' || fup.status === 'QUEUED') {
        batch.update(doc(db, 'members', fup.memberId), {
          oneMonthFollowupSentAt: fup.oneMonthFollowupSentAt,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'scheduledEmails', fup.scheduleKey), {
        id: fup.scheduleKey,
        churchId: CHURCH_ID,
        branchId: fup.branchId,
        branchName: fup.branchName.slice(0, 120),
        departmentId: '',
        departmentName: 'Pastoral Care Follow-Up',
        audienceType: 'attendance_followup',
        includeInactive: false,
        sourceType: 'attendance_followup',
        recipientCount: 1,
        subject: fup.subject.slice(0, 140),
        message: fup.message.slice(0, 2000),
        meetingDate: fup.oneMonthFollowupSentAt.slice(0, 10),
        meetingTime: fup.oneMonthFollowupSentAt.slice(11, 16),
        venue: fup.branchName.slice(0, 160),
        recurrence: 'once',
        nextRunAt: fup.oneMonthFollowupSentAt,
        ...(fup.status === 'SENT' ? { lastSentAt: fup.oneMonthFollowupSentAt } : {}),
        lastSentCount: fup.status === 'SENT' ? 1 : 0,
        ...(fup.lastError ? { lastError: fup.lastError.slice(0, 300) } : {}),
        status: fup.status,
        createdBy: args.actor.uid,
        createdByName: args.actor.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'auditLogs', makeId('log')),
        makeAudit(
          args.actor,
          fup.branchId,
          'attendance_followup_sent',
          'member',
          fup.memberId,
          `${fup.status === 'SENT' ? 'Sent' : 'Queued'} 1-month follow-up email to ${fup.fullName} (${fup.daysAbsent} days absent).`
        )
      );
    }

    batch.set(
      doc(db, 'auditLogs', makeId('log')),
      makeAudit(
        args.actor,
        args.branchId === 'all' ? 'headquarters' : args.branchId,
        'attendance_automation_run',
        'attendance',
        args.branchId || 'all',
        `Attendance check: ${followups.length} 1-month follow-up(s), ${inactivated.length} 3-month auto-inactivated.`
      )
    );

    await batch.commit();
  }

  return {
    ok: true,
    evaluatedCount: data.evaluatedCount || 0,
    oneMonthCount: data.oneMonthCount || 0,
    threeMonthInactivatedCount: data.threeMonthInactivatedCount || 0,
    sentCount: data.sentCount || 0,
    queuedCount: data.queuedCount || 0,
    failedCount: data.failedCount || 0,
  };
}

export async function fetchFollowUpTemplate(): Promise<{
  ok: boolean;
  template?: FollowUpEmailTemplate;
  error?: string;
}> {
  const resp = await adminApiFetch('/api/communications/followup-template');
  const data = (await resp?.json().catch(() => ({}))) as {
    ok?: boolean;
    template?: FollowUpEmailTemplate;
    error?: string;
  };
  if (!resp || !resp.ok || !data?.ok || !data.template) {
    return {
      ok: false,
      error: data?.error || 'Could not load follow-up template.',
    };
  }
  return { ok: true, template: data.template };
}

export async function saveFollowUpTemplate(payload: {
  subject: string;
  body: string;
  sendInactiveCareEmail: boolean;
  inactiveCareSubject?: string;
  inactiveCareBody?: string;
}): Promise<{
  ok: boolean;
  template?: FollowUpEmailTemplate;
  error?: string;
}> {
  const resp = await adminApiFetch('/api/communications/followup-template', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  const data = (await resp?.json().catch(() => ({}))) as {
    ok?: boolean;
    template?: FollowUpEmailTemplate;
    error?: string;
  };
  if (!resp || !resp.ok || !data?.ok || !data.template) {
    return {
      ok: false,
      error: data?.error || 'Could not save follow-up template.',
    };
  }
  return { ok: true, template: data.template };
}

export async function resetFollowUpTemplate(): Promise<{
  ok: boolean;
  template?: FollowUpEmailTemplate;
  error?: string;
}> {
  const resp = await adminApiFetch('/api/communications/followup-template/reset', {
    method: 'POST',
  });
  const data = (await resp?.json().catch(() => ({}))) as {
    ok?: boolean;
    template?: FollowUpEmailTemplate;
    error?: string;
  };
  if (!resp || !resp.ok || !data?.ok || !data.template) {
    return {
      ok: false,
      error: data?.error || 'Could not reset follow-up template.',
    };
  }
  return { ok: true, template: data.template };
}

export function resolveDepartmentRecipients(
  departmentId: string,
  memberships: DepartmentMembership[],
  members: Member[]
): Array<{ name: string; email: string }> {
  const memberIds = new Set(
    memberships.filter((mm) => mm.departmentId === departmentId).map((mm) => mm.memberId)
  );
  const seen = new Set<string>();
  const recipients: Array<{ name: string; email: string }> = [];

  for (const m of members) {
    if (!memberIds.has(m.id)) continue;
    if (m.status !== 'active') continue;
    const email = (m.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    recipients.push({ name: `${m.firstName} ${m.lastName}`.trim(), email });
  }
  return recipients;
}

export async function dispatchDepartmentEmailNow(args: {
  actor: UserProfile;
  job: ScheduledDepartmentEmail;
  branchName: string;
  recipients: Array<{ name: string; email: string }>;
}): Promise<{ sentCount: number; failedCount: number; queuedCount: number; remainingToday?: number; error?: string }> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    return { sentCount: 0, failedCount: 0, queuedCount: 0, error: 'Sign in required.' };
  }

  const resp = await fetch('/api/emails/send-department', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      scheduleId: args.job.id,
      branchId: args.job.branchId,
      branchName: args.branchName,
      departmentId: args.job.departmentId,
      departmentName: args.job.departmentName,
      subject: args.job.subject,
      message: args.job.message,
      meetingDate: args.job.meetingDate,
      meetingTime: args.job.meetingTime,
      venue: args.job.venue,
      recipients: args.recipients,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    sentCount?: number;
    failedCount?: number;
    queuedCount?: number;
    remainingToday?: number;
    error?: string;
  };

  if (!resp.ok) {
    return {
      sentCount: 0,
      failedCount: 0,
      queuedCount: 0,
      error: data.error || `Request failed (${resp.status}).`,
    };
  }

  return {
    sentCount: data.sentCount || 0,
    failedCount: data.failedCount || 0,
    queuedCount: data.queuedCount || 0,
    remainingToday: data.remainingToday,
  };
}

export async function triggerDueDepartmentEmailsCron(args: {
  dueJobs: ScheduledDepartmentEmail[];
  branches: Branch[];
  memberships: DepartmentMembership[];
  members: Member[];
}): Promise<{
  ok: boolean;
  sentCount: number;
  failedCount: number;
  deferredCount: number;
  jobResults: Array<{
    id: string;
    sentCount: number;
    failedCount: number;
    deferredCount: number;
    nextRunAt: string | null;
    completed: boolean;
  }>;
  error?: string;
}> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    return { ok: false, sentCount: 0, failedCount: 0, deferredCount: 0, jobResults: [], error: 'Sign in required.' };
  }

  const jobsPayload = args.dueJobs.map((job) => ({
    id: job.id,
    branchId: job.branchId,
    branchName: args.branches.find((b) => b.branchId === job.branchId)?.name || 'GraceLove Chapel',
    departmentId: job.departmentId,
    departmentName: job.departmentName,
    subject: job.subject,
    message: job.message,
    meetingDate: job.meetingDate,
    meetingTime: job.meetingTime,
    venue: job.venue,
    recurrence: job.recurrence,
    nextRunAt: job.nextRunAt,
    recipients: resolveDepartmentRecipients(job.departmentId, args.memberships, args.members),
  }));

  const resp = await fetch('/api/cron/send-department-emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ jobs: jobsPayload }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    sentCount?: number;
    failedCount?: number;
    deferredCount?: number;
    jobResults?: Array<{
      id: string;
      sentCount: number;
      failedCount: number;
      deferredCount: number;
      nextRunAt: string | null;
      completed: boolean;
    }>;
    error?: string;
  };

  if (!resp.ok) {
    return {
      ok: false,
      sentCount: 0,
      failedCount: 0,
      deferredCount: 0,
      jobResults: [],
      error: data.error || `Cron run failed (${resp.status}).`,
    };
  }

  return {
    ok: true,
    sentCount: data.sentCount || 0,
    failedCount: data.failedCount || 0,
    deferredCount: data.deferredCount || 0,
    jobResults: data.jobResults || [],
  };
}

// ------------------------------------------------------------------
// Explicit Admin-Only Sample Department Seeder (<= 10 docs, manual click)
// ------------------------------------------------------------------

const STANDARD_MINISTRY_SEEDS = [
  { name: 'New Converts', slug: 'new-converts', category: 'Evangelism & Missions', schedule: 'Sundays after First Service' },
  { name: 'Choir', slug: 'choir', category: 'Worship & Music', schedule: 'Saturdays at 4:00 PM' },
  { name: 'Ushers', slug: 'ushers', category: 'Hospitality', schedule: 'Sundays at 7:00 AM' },
  { name: 'Youth', slug: 'youth', category: 'Generational Ministry', schedule: 'Fridays at 6:00 PM' },
  { name: 'Media', slug: 'media', category: 'Technical & Broadcast', schedule: 'Saturdays at 5:30 PM' },
  { name: 'Protocol', slug: 'protocol', category: 'Administration', schedule: 'Sundays at 7:15 AM' },
] as const;

export async function seedStandardDepartmentsForBranch(
  actor: UserProfile,
  branch: Branch,
  existingDepartments: Department[]
): Promise<number> {
  const existingNames = new Set(
    existingDepartments
      .filter((d) => d.branchId === branch.branchId)
      .map((d) => d.name.trim().toLowerCase())
  );

  const toCreate = STANDARD_MINISTRY_SEEDS.filter(
    (seed) => !existingNames.has(seed.name.toLowerCase())
  );
  if (toCreate.length === 0) return 0;

  const batch = writeBatch(db);
  for (const seed of toCreate) {
    const id = `dept-${branch.branchId}-${seed.slug}`;
    batch.set(doc(db, 'departments', id), {
      id,
      churchId: CHURCH_ID,
      branchId: branch.branchId,
      name: seed.name,
      category: seed.category,
      leaderName: '',
      meetingSchedule: seed.schedule,
      description:
        seed.slug === 'new-converts'
          ? `Default assimilation ministry & 7-Stage Spiritual Discipline Pipeline for ${branch.name}.`
          : `${seed.name} ministry serving ${branch.name}.`,
      status: 'active',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      branch.branchId,
      'sample_data_seeded',
      'department',
      branch.branchId,
      `Seeded ${toCreate.length} standard ministry departments for ${branch.name}.`
    )
  );

  await batch.commit();

  // Sync zero-PII public branch directory for single-QR dropdown
  const updatedDepts = [
    ...existingDepartments,
    ...toCreate.map((s) => ({
      id: `dept-${branch.branchId}-${s.slug}`,
      churchId: CHURCH_ID,
      branchId: branch.branchId,
      name: s.name,
      category: s.category,
      status: 'active' as const,
      createdBy: actor.uid,
      createdAt: null,
      updatedAt: null,
    })),
  ];
  await syncPublicBranchCode(branch, updatedDepts);

  return toCreate.length;
}
