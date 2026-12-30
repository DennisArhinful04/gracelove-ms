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
import { isHQViewer } from '../lib/rbac';
import type {
  AuditAction,
  AuditTargetType,
  Branch,
  Department,
  DepartmentMembership,
  EmailRecurrence,
  Member,
  MemberFormValues,
  MemberGender,
  PublicBranchCodeEntry,
  QrRegistrationSubmission,
  RegistrationBatch,
  RegistrationSource,
  ScheduledDepartmentEmail,
  ScheduledEmailFormValues,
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
  departmentId: string;
  departmentName: string;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recurrence: string;
  nextRunAt: string;
  status: string;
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

  // Mirror to Cloud SQL for relational reporting & persistence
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
    address: values.address.trim().slice(0, 240),
    occupation: values.occupation.trim().slice(0, 100),
    familyGroup: values.familyGroup.trim().slice(0, 100),
    emergencyContact: values.emergencyContact.trim().slice(0, 120),
    joinDate: values.joinDate.trim() || new Date().toISOString().slice(0, 10),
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
      (user.role === 'branch_admin' ||
        user.role === 'branch_pastor' ||
        user.role === 'general_secretary')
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
  if (user.role === 'financial_secretary' || user.role === 'treasurer' || user.role === 'general_member') {
    return [];
  }
  const q = isHQViewer(user)
    ? query(collection(db, 'scheduledEmails'), where('churchId', '==', CHURCH_ID), limit(150))
    : user.branchIds.length > 0
    ? query(
        collection(db, 'scheduledEmails'),
        where('branchId', 'in', user.branchIds.slice(0, 30)),
        limit(150)
      )
    : null;

  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ScheduledDepartmentEmail)
      .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'scheduledEmails');
  }
}

export async function createScheduledEmail(
  actor: UserProfile,
  department: Department,
  values: ScheduledEmailFormValues
): Promise<ScheduledDepartmentEmail> {
  const id = makeId('sch');
  const nextRunIso = values.nextRunAt
    ? new Date(values.nextRunAt).toISOString()
    : new Date(`${values.meetingDate}T${values.meetingTime || '09:00'}:00.000Z`).toISOString();

  const payload = {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    departmentId: department.id,
    departmentName: department.name.slice(0, 120),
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
      values.branchId,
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

  // Mirror scheduled email job to Cloud SQL so cron can query & send autonomously
  void syncScheduledEmailToSql({
    scheduleKey: id,
    branchId: values.branchId,
    branchName: department.branchId,
    departmentId: department.id,
    departmentName: department.name,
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
  meta?: { lastSentAt?: string; lastSentCount?: number; nextRunAt?: string }
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'scheduledEmails', job.id), {
    status,
    ...(meta?.lastSentAt ? { lastSentAt: meta.lastSentAt } : {}),
    ...(typeof meta?.lastSentCount === 'number' ? { lastSentCount: meta.lastSentCount } : {}),
    ...(meta?.nextRunAt ? { nextRunAt: meta.nextRunAt } : {}),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      job.branchId,
      'scheduled_email_updated',
      'scheduled_email',
      job.id,
      `Updated reminder "${job.subject}" (${job.departmentName}) to ${status}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `scheduledEmails/${job.id}`);
  }

  // Keep Cloud SQL status & nextRunAt aligned with Firestore
  void syncScheduledEmailToSql({
    scheduleKey: job.id,
    branchId: job.branchId,
    branchName: job.branchId,
    departmentId: job.departmentId,
    departmentName: job.departmentName,
    subject: job.subject,
    message: job.message,
    meetingDate: job.meetingDate,
    meetingTime: job.meetingTime,
    venue: job.venue,
    recurrence: job.recurrence,
    nextRunAt: meta?.nextRunAt || job.nextRunAt,
    status,
  });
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
      branchName: args.branchName,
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
    branchName: args.branches.find((b) => b.branchId === job.branchId)?.name || 'GraceLove Chapel',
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
  { name: 'Choir', category: 'Worship & Music', schedule: 'Saturdays at 4:00 PM' },
  { name: 'Ushers', category: 'Hospitality', schedule: 'Sundays at 7:00 AM' },
  { name: 'Youth', category: 'Generational Ministry', schedule: 'Fridays at 6:00 PM' },
  { name: 'Media', category: 'Technical & Broadcast', schedule: 'Saturdays at 5:30 PM' },
  { name: 'Protocol', category: 'Administration', schedule: 'Sundays at 7:15 AM' },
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
    const id = `dept-${branch.branchId}-${seed.name.toLowerCase()}`;
    batch.set(doc(db, 'departments', id), {
      id,
      churchId: CHURCH_ID,
      branchId: branch.branchId,
      name: seed.name,
      category: seed.category,
      leaderName: '',
      meetingSchedule: seed.schedule,
      description: `${seed.name} ministry serving ${branch.name}.`,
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
      id: `dept-${branch.branchId}-${s.name.toLowerCase()}`,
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
