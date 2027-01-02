import type { User } from 'firebase/auth';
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
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  CHURCH_ID,
  CHURCH_NAME,
  CHURCH_TAGLINE,
  INITIAL_BRANCH_SEEDS,
  OFFICIAL_LOGO_PATH,
  ROLE_MAP,
} from '../lib/constants';
import { normalizeUserRole } from '../lib/attendanceAutomations';
import { createUniqueBranchId, isDefaultBranch, sortBranches } from '../lib/branchUtils';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isActiveAccount, isApprovedStatus, isBranchPastor, isHQAdmin, isHQViewer } from '../lib/rbac';
import { sendAccountStatusNotificationEmail } from './eventAutomationService';
import type {
  AccountStatus,
  AuditAction,
  AuditLog,
  Branch,
  BranchFormValues,
  BranchStatus,
  Church,
  ChurchFormValues,
  PermissionKey,
  UserProfile,
  UserRole,
} from '../types/chms';

function makeLogId(): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `log-${Date.now()}-${random}`;
}

export function isBootstrappedAdminEmail(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

function isTransientOfflineError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('network')
  );
}

/**
 * Ensures the signed-in Firebase Auth user has a corresponding profile in /users/{uid}.
 * Non-bootstrapped users are strictly initialized as pending general_member with zero permissions.
 */
export async function ensureUserProfile(authUser: User): Promise<UserProfile> {
  const path = `users/${authUser.uid}`;
  const ref = doc(db, 'users', authUser.uid);
  let op: OperationType = OperationType.GET;

  try {
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (readErr) {
      if (!isTransientOfflineError(readErr)) throw readErr;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      snap = await getDoc(ref);
    }

    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      return { ...existing, role: normalizeUserRole(existing.role) };
    }

    op = OperationType.WRITE;
    const bootstrapped = isBootstrappedAdminEmail(authUser);
    const displayName = (authUser.displayName || authUser.email?.split('@')[0] || 'Member').slice(0, 120);
    const email = (authUser.email || '').slice(0, 160);
    const photoURL = authUser.photoURL ? authUser.photoURL.slice(0, 500) : '';

    const newProfilePayload = {
      uid: authUser.uid,
      churchId: CHURCH_ID,
      displayName,
      email,
      ...(photoURL ? { photoURL } : {}),
      role: (bootstrapped ? 'super_admin' : 'general_member') as UserRole,
      accountStatus: (bootstrapped ? 'active' : 'pending') as AccountStatus,
      branchIds: [] as string[],
      canView: bootstrapped,
      canCreate: bootstrapped,
      canEdit: bootstrapped,
      canApprove: bootstrapped,
      canExport: bootstrapped,
      canArchive: bootstrapped,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfilePayload);
    op = OperationType.GET;
    const createdSnap = await getDoc(ref);
    return createdSnap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, op, path);
  }
}

export function subscribeCurrentUserProfile(
  uid: string,
  onUpdate: (profile: UserProfile | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as UserProfile;
      onUpdate({ ...data, role: normalizeUserRole(data.role) });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function fetchChurchProfile(): Promise<Church | null> {
  const path = `churches/${CHURCH_ID}`;
  try {
    const snap = await getDoc(doc(db, 'churches', CHURCH_ID));
    return snap.exists() ? (snap.data() as Church) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Explicit one-time initialization for GraceLove Chapel with Duase Branch and KNUST Branch.
 * Optional organizational details (address, phone, pastor, etc.) are intentionally left blank
 * until configured by an authorized administrator.
 */
export async function initializeOrganization(actor: UserProfile): Promise<{ createdCount: number }> {
  const churchRef = doc(db, 'churches', CHURCH_ID);
  const existingChurch = await getDoc(churchRef);
  const batch = writeBatch(db);
  let createdCount = 0;

  if (!existingChurch.exists()) {
    batch.set(churchRef, {
      churchId: CHURCH_ID,
      name: CHURCH_NAME,
      tagline: CHURCH_TAGLINE,
      headquartersLocation: '',
      contactEmail: '',
      contactPhone: '',
      website: '',
      currency: 'GHS',
      currencySymbol: 'GH₵',
      primaryColor: '#06602B',
      accentColor: '#FEBF29',
      logoUrl: OFFICIAL_LOGO_PATH,
      initialized: true,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdCount += 1;
  }

  const createdNames: string[] = [];
  for (const seed of INITIAL_BRANCH_SEEDS) {
    const branchRef = doc(db, 'branches', seed.branchId);
    const existingBranch = await getDoc(branchRef);
    if (!existingBranch.exists()) {
      batch.set(branchRef, {
        branchId: seed.branchId,
        churchId: CHURCH_ID,
        name: seed.name,
        code: seed.code,
        location: '',
        address: '',
        contactNumber: '',
        email: '',
        pastorName: '',
        adminName: '',
        openingDate: '',
        status: 'active' as BranchStatus,
        logoUrl: '',
        notes: '',
        isInitialBranch: true,
        isDefault: true,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdNames.push(seed.name);
      createdCount += 1;
    }
  }

  if (createdCount === 0) {
    return { createdCount: 0 };
  }

  const logId = makeLogId();
  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId: 'headquarters',
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'organization_initialized' as AuditAction,
    targetType: 'church',
    targetId: CHURCH_ID,
    summary:
      createdNames.length > 0
        ? `Initialized GraceLove Chapel with ${createdNames.join(' and ')}.`
        : 'Initialized GraceLove Chapel organization record.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { createdCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `churches/${CHURCH_ID}`);
  }
}

export async function updateChurchProfile(
  actor: UserProfile,
  values: ChurchFormValues
): Promise<void> {
  const churchRef = doc(db, 'churches', CHURCH_ID);
  const logId = makeLogId();
  const batch = writeBatch(db);

  batch.update(churchRef, {
    name: values.name.trim(),
    tagline: values.tagline.trim(),
    headquartersLocation: values.headquartersLocation.trim(),
    contactEmail: values.contactEmail.trim(),
    contactPhone: values.contactPhone.trim(),
    website: values.website.trim(),
    logoUrl: values.logoUrl.trim() || OFFICIAL_LOGO_PATH,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId: 'headquarters',
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'organization_updated' as AuditAction,
    targetType: 'church',
    targetId: CHURCH_ID,
    summary: `Updated organization profile for ${values.name.trim()}.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `churches/${CHURCH_ID}`);
  }
}

/**
 * Live subscription to branches authorized for the current user.
 * HQ viewers receive all branches; branch-scoped users strictly query only their assigned branchIds.
 */
export function subscribeBranches(
  user: UserProfile,
  onData: (branches: Branch[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'branches';
  try {
    if (isHQViewer(user)) {
      const q = query(
        collection(db, path),
        where('churchId', '==', CHURCH_ID),
        limit(100)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const items = snapshot.docs.map((d) => d.data() as Branch);
          onData(sortBranches(items));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (e) {
            onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );
    }

    if (!isActiveAccount(user) || user.branchIds.length === 0) {
      onData([]);
      return () => undefined;
    }

    // Firestore 'in' queries support up to 30 values per clause.
    const scopedIds = user.branchIds.slice(0, 30);
    const q = query(
      collection(db, path),
      where('branchId', 'in', scopedIds),
      limit(30)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => d.data() as Branch);
        onData(sortBranches(items));
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (e) {
          onError(e instanceof Error ? e : new Error(String(e)));
        }
      }
    );
  } catch (error) {
    onError(error instanceof Error ? error : new Error(String(error)));
    return () => undefined;
  }
}

export async function createBranch(
  actor: UserProfile,
  values: BranchFormValues,
  existingBranchIds: string[]
): Promise<Branch> {
  const branchId = createUniqueBranchId(values.name, existingBranchIds);
  const branchRef = doc(db, 'branches', branchId);
  const logId = makeLogId();
  const batch = writeBatch(db);

  const payload = {
    branchId,
    churchId: CHURCH_ID,
    name: values.name.trim(),
    code: values.code.trim().toUpperCase(),
    location: values.location.trim(),
    address: values.address.trim(),
    contactNumber: values.contactNumber.trim(),
    email: values.email.trim(),
    pastorName: values.pastorName.trim(),
    adminName: values.adminName.trim(),
    openingDate: values.openingDate.trim(),
    status: values.status,
    logoUrl: values.logoUrl.trim(),
    notes: values.notes.trim(),
    isInitialBranch: false,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(branchRef, payload);
  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'branch_created' as AuditAction,
    targetType: 'branch',
    targetId: branchId,
    summary: `Registered new branch: ${payload.name} (${payload.code}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `branches/${branchId}`);
  }
}

export async function updateBranch(
  actor: UserProfile,
  branch: Branch,
  values: BranchFormValues,
  isHq: boolean
): Promise<void> {
  const branchRef = doc(db, 'branches', branch.branchId);
  const logId = makeLogId();
  const batch = writeBatch(db);

  if (isHq) {
    batch.update(branchRef, {
      name: values.name.trim(),
      code: values.code.trim().toUpperCase(),
      location: values.location.trim(),
      address: values.address.trim(),
      contactNumber: values.contactNumber.trim(),
      email: values.email.trim(),
      pastorName: values.pastorName.trim(),
      adminName: values.adminName.trim(),
      openingDate: values.openingDate.trim(),
      status: values.status,
      logoUrl: values.logoUrl.trim(),
      notes: values.notes.trim(),
      updatedAt: serverTimestamp(),
    });
  } else {
    // Tier 2 Branch Admin allowed fields only
    batch.update(branchRef, {
      location: values.location.trim(),
      address: values.address.trim(),
      contactNumber: values.contactNumber.trim(),
      email: values.email.trim(),
      pastorName: values.pastorName.trim(),
      adminName: values.adminName.trim(),
      notes: values.notes.trim(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId: branch.branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'branch_updated' as AuditAction,
    targetType: 'branch',
    targetId: branch.branchId,
    summary: `Updated details for ${branch.name} (${branch.code}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `branches/${branch.branchId}`);
  }
}

export async function setBranchStatus(
  actor: UserProfile,
  branch: Branch,
  nextStatus: BranchStatus
): Promise<void> {
  const branchRef = doc(db, 'branches', branch.branchId);
  const logId = makeLogId();
  const actionMap: Record<BranchStatus, AuditAction> = {
    active: 'branch_activated',
    inactive: 'branch_deactivated',
    archived: 'branch_archived',
  };
  const labelMap: Record<BranchStatus, string> = {
    active: 'Activated',
    inactive: 'Deactivated',
    archived: 'Archived',
  };

  const batch = writeBatch(db);
  batch.update(branchRef, {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId: branch.branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: actionMap[nextStatus],
    targetType: 'branch',
    targetId: branch.branchId,
    summary: `${labelMap[nextStatus]} branch ${branch.name} (${branch.code}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `branches/${branch.branchId}`);
  }
}

export async function fetchUsers(actor?: UserProfile): Promise<UserProfile[]> {
  const path = 'users';
  try {
    if (!actor || isHQAdmin(actor)) {
      const q = query(
        collection(db, path),
        where('churchId', '==', CHURCH_ID),
        limit(1000)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => {
          const data = d.data() as UserProfile;
          return { ...data, role: normalizeUserRole(data.role) };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    if (isBranchPastor(actor)) {
      const byUid = new Map<string, UserProfile>();
      const queries = [
        query(
          collection(db, path),
          where('churchId', '==', CHURCH_ID),
          where('role', '==', 'general_member'),
          limit(1000)
        ),
      ];
      if (actor.branchIds.length > 0) {
        queries.push(
          query(
            collection(db, path),
            where('churchId', '==', CHURCH_ID),
            where('branchIds', 'array-contains-any', actor.branchIds.slice(0, 10)),
            limit(1000)
          )
        );
      }
      const snaps = await Promise.all(queries.map((q) => getDocs(q)));
      for (const snap of snaps) {
        for (const d of snap.docs) {
          const data = d.data() as UserProfile;
          byUid.set(data.uid, { ...data, role: normalizeUserRole(data.role) });
        }
      }
      return Array.from(byUid.values()).sort((a, b) =>
        a.displayName.localeCompare(b.displayName)
      );
    }

    return [];
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserAccess(
  actor: UserProfile,
  targetUser: UserProfile,
  updates: {
    role: UserRole;
    accountStatus: AccountStatus;
    branchIds: string[];
    departmentIds?: string[];
    reason?: string;
    branchNames?: string[];
  } & Record<PermissionKey, boolean>
): Promise<void> {
  const userRef = doc(db, 'users', targetUser.uid);
  const logId = makeLogId();
  const batch = writeBatch(db);
  const hq = isHQAdmin(actor);

  const boundedBranchIds = Array.from(new Set(updates.branchIds)).slice(0, hq ? 50 : 1);
  const boundedDeptIds = Array.isArray(updates.departmentIds)
    ? Array.from(new Set(updates.departmentIds)).slice(0, 50)
    : undefined;

  const userUpdatePayload: Record<string, unknown> = {
    role: updates.role,
    accountStatus: updates.accountStatus,
    branchIds: boundedBranchIds,
    canView: updates.canView,
    canCreate: updates.canCreate,
    canEdit: updates.canEdit,
    canApprove: updates.canApprove,
    canExport: updates.canExport,
    updatedAt: serverTimestamp(),
  };

  if (hq) {
    userUpdatePayload.canArchive = updates.canArchive;
  }
  if (boundedDeptIds !== undefined) {
    userUpdatePayload.departmentIds = boundedDeptIds;
  }

  const prevApproved = isApprovedStatus(targetUser.accountStatus);
  const nextApproved = isApprovedStatus(updates.accountStatus);
  const nowIso = new Date().toISOString();
  const trimmedReason = (updates.reason || '').trim().slice(0, 260);

  let auditAction: AuditAction = 'user_access_updated';
  let summaryText = `Updated access for ${targetUser.displayName} (${updates.role}, ${updates.accountStatus}).`;

  if (!prevApproved && nextApproved) {
    auditAction = 'user_approved';
    userUpdatePayload.approvedAt = nowIso;
    userUpdatePayload.approvedByUid = actor.uid;
    userUpdatePayload.approvedByName = actor.displayName.slice(0, 120);
    userUpdatePayload.rejectionReason = '';
    userUpdatePayload.suspendedReason = '';
    summaryText = `Approved ${targetUser.displayName} as ${updates.role}.`;
  } else if (updates.accountStatus === 'rejected' && targetUser.accountStatus !== 'rejected') {
    auditAction = 'user_rejected';
    userUpdatePayload.rejectionReason = trimmedReason;
    summaryText = `Rejected access request for ${targetUser.displayName}${trimmedReason ? `: ${trimmedReason}` : '.'}`;
  } else if (updates.accountStatus === 'suspended' && targetUser.accountStatus !== 'suspended') {
    auditAction = 'user_suspended';
    userUpdatePayload.suspendedReason = trimmedReason;
    userUpdatePayload.suspendedByUid = actor.uid;
    userUpdatePayload.suspendedByName = actor.displayName.slice(0, 120);
    summaryText = `Suspended account for ${targetUser.displayName}${trimmedReason ? `: ${trimmedReason}` : '.'}`;
  } else if (targetUser.role !== updates.role) {
    auditAction = 'user_role_changed';
    summaryText = `Changed role for ${targetUser.displayName} from ${targetUser.role} to ${updates.role}.`;
  }

  batch.update(userRef, userUpdatePayload);

  batch.set(doc(db, 'auditLogs', logId), {
    churchId: CHURCH_ID,
    branchId: boundedBranchIds[0] || actor.branchIds[0] || 'headquarters',
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: auditAction,
    targetType: 'user',
    targetId: targetUser.uid,
    summary: summaryText.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  // Best-effort account lifecycle email notification — never blocks the access change
  if (
    auditAction === 'user_approved' ||
    auditAction === 'user_rejected' ||
    auditAction === 'user_suspended' ||
    auditAction === 'user_role_changed'
  ) {
    void sendAccountStatusNotificationEmail({
      toEmail: targetUser.email,
      displayName: targetUser.displayName,
      status: updates.accountStatus,
      roleLabel: ROLE_MAP[updates.role]?.label || updates.role,
      branchNames: updates.branchNames || [],
      reason: trimmedReason || undefined,
    });
  }
}

export async function fetchAuditLogs(
  user: UserProfile,
  selectedBranchId: string
): Promise<AuditLog[]> {
  const path = 'auditLogs';
  try {
    let q;
    if (selectedBranchId !== 'all') {
      q = query(
        collection(db, path),
        where('branchId', '==', selectedBranchId),
        limit(100)
      );
    } else if (isHQViewer(user)) {
      q = query(
        collection(db, path),
        where('churchId', '==', CHURCH_ID),
        limit(100)
      );
    } else if (user.branchIds.length > 0) {
      q = query(
        collection(db, path),
        where('branchId', 'in', user.branchIds.slice(0, 30)),
        limit(100)
      );
    } else {
      return [];
    }

    const snap = await getDocs(q);
    const logs = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AuditLog, 'id'>),
    }));
    // Sort client-side descending by timestamp so no composite index is required initially
    return logs.sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function refreshOwnProfile(uid: string, displayName: string, photoURL?: string | null): Promise<void> {
  const ref = doc(db, 'users', uid);
  try {
    await updateDoc(ref, {
      displayName: displayName.slice(0, 120),
      ...(photoURL ? { photoURL: photoURL.slice(0, 500) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export interface BranchDeleteSummaryResult {
  branchId: string;
  name: string;
  code: string;
  isDefault: boolean;
  status: string;
  notInSql?: boolean;
  counts: {
    members: number;
    departments: number;
    attendanceRecords: number;
    financialRecords: number;
    followUpLogs?: number;
    departmentReports?: number;
    paymentTransactions?: number;
    scheduledEmails: number;
    registrationBatches: number;
    qrSubmissions: number;
    departmentMemberships: number;
    totalRecords: number;
  };
}

export async function fetchBranchDeleteSummary(
  _actor: UserProfile,
  branchId: string
): Promise<BranchDeleteSummaryResult> {
  const token = await auth.currentUser?.getIdToken();
  const resp = await fetch(`/api/branches/${encodeURIComponent(branchId)}/records-summary`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to load branch records summary.');
  }
  return resp.json();
}

export async function deleteCustomBranch(
  actor: UserProfile,
  branch: Branch
): Promise<void> {
  if (isDefaultBranch(branch)) {
    throw new Error('Default branches (KNUST and Duase) cannot be deleted.');
  }
  if (actor.role !== 'super_admin') {
    throw new Error('Only the Super Administrator can delete branches.');
  }

  // 1. Trigger single atomic transaction on server across Cloud SQL
  const token = await auth.currentUser?.getIdToken();
  const resp = await fetch(`/api/branches/${encodeURIComponent(branch.branchId)}`, {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to delete branch.');
  }

  // 2. Cascade delete Firestore department memberships, departments, and branch doc
  try {
    const [membershipsSnap, deptsSnap] = await Promise.all([
      getDocs(query(collection(db, 'departmentMemberships'), where('branchId', '==', branch.branchId))),
      getDocs(query(collection(db, 'departments'), where('branchId', '==', branch.branchId))),
    ]);

    const refsToDelete = [
      ...membershipsSnap.docs.map((d) => d.ref),
      ...deptsSnap.docs.map((d) => d.ref),
    ];

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunkBatch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + 400)) {
        chunkBatch.delete(ref);
      }
      await chunkBatch.commit();
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'branches', branch.branchId));
    const logId = makeLogId();
    // Use 'headquarters' so firestore.rules branchExists(existsAfter(...)) passes after deleting branch doc
    batch.set(doc(db, 'auditLogs', logId), {
      churchId: CHURCH_ID,
      branchId: 'headquarters',
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorName: actor.displayName.slice(0, 120),
      action: 'branch_deleted' as AuditAction,
      targetType: 'branch',
      targetId: branch.branchId,
      summary: `Permanently deleted custom branch: ${branch.name} (${branch.code}) and all cascaded records.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `branches/${branch.branchId}`);
  }
}

