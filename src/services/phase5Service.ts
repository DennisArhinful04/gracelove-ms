import {
  collection,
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
import { isHQViewer } from '../lib/rbac';
import type {
  Announcement,
  AnnouncementFormValues,
  AnnouncementStatus,
  AppNotification,
  AuditAction,
  AuditTargetType,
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

export async function fetchAnnouncements(user: UserProfile): Promise<Announcement[]> {
  try {
    if (isHQViewer(user)) {
      const snap = await getDocs(
        query(collection(db, 'announcements'), where('churchId', '==', CHURCH_ID), limit(150))
      );
      return snap.docs
        .map((d) => d.data() as Announcement)
        .sort((a, b) => b.publishDate.localeCompare(a.publishDate));
    }
    if (user.accountStatus !== 'active') return [];
    const allowedBranches = Array.from(new Set(['all', ...user.branchIds.slice(0, 29)]));
    const snap = await getDocs(
      query(collection(db, 'announcements'), where('branchId', 'in', allowedBranches), limit(150))
    );
    return snap.docs
      .map((d) => d.data() as Announcement)
      .sort((a, b) => b.publishDate.localeCompare(a.publishDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'announcements');
  }
}

export async function createAnnouncement(
  actor: UserProfile,
  values: AnnouncementFormValues
): Promise<Announcement> {
  const id = makeId('ann');
  const auditBranchId = values.branchId === 'all' ? 'headquarters' : values.branchId;

  const payload = {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    departmentName: values.departmentName.trim().slice(0, 100),
    title: values.title.trim(),
    body: values.body.trim(),
    category: values.category.trim(),
    priority: values.priority,
    status: values.status,
    publishDate: values.publishDate.trim(),
    expiresAt: values.expiresAt.trim(),
    attachmentUrl: values.attachmentUrl.trim(),
    pinned: Boolean(values.pinned),
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'announcements', id), payload);
  if (values.status === 'published') {
    const notifId = makeId('ntf');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      churchId: CHURCH_ID,
      branchId: values.branchId,
      title: values.title.trim().slice(0, 120),
      message: values.body.trim().slice(0, 240),
      category: 'announcement',
      targetModule: 'announcements',
      targetId: id,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      auditBranchId,
      'announcement_created',
      'announcement',
      id,
      `Created ${values.status} announcement: ${values.title.trim()}.`
    )
  );

  try {
    await batch.commit();
    return payload as Announcement;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function updateAnnouncement(
  actor: UserProfile,
  existing: Announcement,
  values: AnnouncementFormValues
): Promise<void> {
  const auditBranchId = existing.branchId === 'all' ? 'headquarters' : existing.branchId;
  const batch = writeBatch(db);
  batch.update(doc(db, 'announcements', existing.id), {
    departmentName: values.departmentName.trim().slice(0, 100),
    title: values.title.trim(),
    body: values.body.trim(),
    category: values.category.trim(),
    priority: values.priority,
    status: values.status,
    publishDate: values.publishDate.trim(),
    expiresAt: values.expiresAt.trim(),
    attachmentUrl: values.attachmentUrl.trim(),
    pinned: Boolean(values.pinned),
    updatedAt: serverTimestamp(),
  });
  if (existing.status !== 'published' && values.status === 'published') {
    const notifId = makeId('ntf');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      churchId: CHURCH_ID,
      branchId: existing.branchId,
      title: values.title.trim().slice(0, 120),
      message: values.body.trim().slice(0, 240),
      category: 'announcement',
      targetModule: 'announcements',
      targetId: existing.id,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      auditBranchId,
      values.status === 'archived' ? 'announcement_archived' : 'announcement_updated',
      'announcement',
      existing.id,
      `${values.status === 'archived' ? 'Archived' : 'Updated'} announcement: ${values.title.trim()}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${existing.id}`);
  }
}

export async function setAnnouncementStatus(
  actor: UserProfile,
  existing: Announcement,
  status: AnnouncementStatus
): Promise<void> {
  const auditBranchId = existing.branchId === 'all' ? 'headquarters' : existing.branchId;
  const batch = writeBatch(db);
  batch.update(doc(db, 'announcements', existing.id), {
    status,
    pinned: status === 'archived' ? false : existing.pinned,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      auditBranchId,
      status === 'archived' ? 'announcement_archived' : 'announcement_updated',
      'announcement',
      existing.id,
      `Set announcement "${existing.title}" to ${status}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `announcements/${existing.id}`);
  }
}

export async function fetchNotifications(user: UserProfile): Promise<AppNotification[]> {
  try {
    if (isHQViewer(user)) {
      const snap = await getDocs(
        query(collection(db, 'notifications'), where('churchId', '==', CHURCH_ID), limit(60))
      );
      return snap.docs
        .map((d) => d.data() as AppNotification)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
    }
    if (user.accountStatus !== 'active') return [];
    const allowedBranches = Array.from(new Set(['all', ...user.branchIds.slice(0, 29)]));
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('branchId', 'in', allowedBranches), limit(60))
    );
    return snap.docs
      .map((d) => d.data() as AppNotification)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

function getTimeMs(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export async function logReportExport(
  actor: UserProfile,
  branchId: string,
  reportName: string
): Promise<void> {
  const safeBranch = branchId === 'all' ? 'headquarters' : branchId;
  const id = makeId('log');
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'auditLogs', id),
    makeAudit(
      actor,
      safeBranch,
      'report_exported',
      'report',
      makeId('rpt'),
      `Exported report: ${reportName.slice(0, 180)}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    // Do not block the CSV/PDF export if the user role lacks direct auditLog write access
    console.warn('Could not record report export audit log:', err);
  }
}
