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
import {
  IMAGEKIT_UPLOAD_ENDPOINT,
  extractImageKitFileId,
  formatImageKitUploadError,
  isSafeAvatarUrl,
  validateAvatarFile,
} from '../lib/avatarUtils';
import { CHURCH_ID } from '../lib/constants';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { Member, UserProfile } from '../types/chms';

export interface UploadProfilePhotoResult {
  photoURL: string;
  photoStoragePath: string; // Stores "ik:<fileId>"
}

export interface ImageKitUsageReport {
  ok: boolean;
  configured: boolean;
  apiReachable: boolean;
  apiError: string | null;
  planLabel: string;
  urlEndpoint: string | null;
  folderPrefix: string;
  activeFilesCount: number;
  totalSizeBytes: number;
  userPhotoCount: number;
  memberPhotoCount: number;
  sqlSummary: {
    available: boolean;
    uploadedCount: number;
    failedCount: number;
    deletedCount: number;
    trackedTotalBytes: number;
    activeReferencesCount: number;
    recentLogs: Array<{
      id: number;
      fileId: string;
      ownerType: string;
      ownerId: string;
      branchId: string;
      fileName: string;
      sizeBytes: number;
      status: string;
      errorMessage: string;
      createdAt: string;
    }>;
  };
  privacyNote: string;
}

function makeAuditId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function getIdTokenHeader(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('You must be signed in with a verified account to upload profile photographs.');
  }
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function recordFailureBestEffort(args: {
  ownerType: 'user' | 'member';
  ownerId: string;
  branchId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  errorMessage: string;
}): Promise<void> {
  try {
    const headers = await getIdTokenHeader();
    await fetch('/api/imagekit/record-failure', {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    });
  } catch {
    // Non-blocking audit logging
  }
}

/**
 * Checks whether any Firestore user or member document still references the given
 * `ik:<fileId>` identifier before deleting it from ImageKit.
 * Respects Firestore security rules (avoids forbidden /users list queries for non-HQ users
 * and scopes /members queries to branchId when supplied).
 */
async function hasRemainingPhotoReference(args: {
  photoStoragePath: string;
  ownerType: 'user' | 'member';
  branchId?: string;
}): Promise<boolean> {
  const trimmed = (args.photoStoragePath || '').trim();
  if (!trimmed) return false;
  try {
    if (args.ownerType === 'user') {
      // Non-HQ accounts cannot list /users under firestore.rules, and each user upload path
      // is stored with a unique timestamped filename under /users/{uid}/, so safe to clean up.
      return false;
    }
    const membersConstraints = [where('photoStoragePath', '==', trimmed)];
    if (args.branchId && args.branchId !== 'all' && args.branchId !== 'headquarters') {
      membersConstraints.push(where('branchId', '==', args.branchId));
    }
    const membersSnap = await getDocs(query(collection(db, 'members'), ...membersConstraints, limit(1)));
    return !membersSnap.empty;
  } catch {
    // Fail safe: if reference check cannot complete, avoid deleting a potentially shared asset
    return true;
  }
}

/**
 * Safely deletes a previously uploaded profile photo from ImageKit via authenticated backend route,
 * only after confirming no remaining Firestore records still reference the file.
 */
export async function safeDeleteOldProfilePhoto(args: {
  oldStoragePath?: string | null;
  ownerType: 'user' | 'member';
  ownerId: string;
  branchId?: string;
}): Promise<void> {
  const fileId = extractImageKitFileId(args.oldStoragePath);
  if (!fileId) return;

  const stillReferenced = await hasRemainingPhotoReference({
    photoStoragePath: args.oldStoragePath!,
    ownerType: args.ownerType,
    branchId: args.branchId,
  });
  if (stillReferenced) return;

  try {
    const headers = await getIdTokenHeader();
    const resp = await fetch('/api/imagekit/delete', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fileIdOrPath: args.oldStoragePath,
        ownerType: args.ownerType,
        ownerId: args.ownerId,
        branchId: args.branchId,
      }),
    });
    if (!resp.ok) {
      const errData = (await resp.json().catch(() => ({}))) as { error?: string };
      console.warn('[ProfilePhotoDelete] Could not clean up old ImageKit file:', {
        fileId,
        status: resp.status,
        error: errData.error,
      });
    }
  } catch (err) {
    console.warn('[ProfilePhotoDelete] Cleanup request failed:', err);
  }
}

/**
 * Uploads an optimized image Blob/File to ImageKit using server-generated signed parameters,
 * reports upload progress, verifies the stored asset server-side, and returns the CDN URL + ik:<fileId>.
 */
export async function uploadProfilePhotoToImageKit(args: {
  ownerType: 'user' | 'member';
  ownerId: string;
  branchId?: string;
  file: Blob | File;
  fileName?: string;
  onProgress?: (percent: number) => void;
}): Promise<UploadProfilePhotoResult> {
  const mime = (args.file.type || 'image/webp').toLowerCase();
  const resolvedName =
    args.fileName ||
    (args.file instanceof File
      ? args.file.name
      : `profile-image.${mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp'}`);

  const validation = validateAvatarFile({
    name: resolvedName,
    type: mime,
    size: args.file.size,
  });

  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid profile image.');
  }

  let headers: Record<string, string>;
  try {
    headers = await getIdTokenHeader();
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : 'Authentication required.');
  }

  args.onProgress?.(5);

  // 1. Request short-lived HMAC-SHA1 upload signature from server (private key never touches client)
  let authResp: Response;
  try {
    authResp = await fetch('/api/imagekit/auth', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ownerType: args.ownerType,
        ownerId: args.ownerId,
        branchId: args.branchId,
        mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
        fileSize: args.file.size,
        extension: validation.extension || 'webp',
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the upload authorization endpoint (/api/imagekit/auth). Check your internet connection and retry.'
    );
  }

  const authJson = (await authResp.json().catch(() => ({}))) as {
    configured?: boolean;
    token?: string;
    expire?: number;
    signature?: string;
    publicKey?: string;
    urlEndpoint?: string;
    folder?: string;
    fileName?: string;
    useUniqueFileName?: boolean;
    tags?: string[];
    error?: string;
    code?: string;
    missingVars?: string[];
    invalidVars?: string[];
  };

  if (!authResp.ok || !authJson.signature || !authJson.token || !authJson.publicKey || !authJson.expire) {
    const formatted = formatImageKitUploadError(authJson, authResp.status);
    await recordFailureBestEffort({
      ownerType: args.ownerType,
      ownerId: args.ownerId,
      branchId: args.branchId,
      fileName: resolvedName,
      mimeType: mime,
      sizeBytes: args.file.size,
      errorMessage: formatted.userMessage,
    });
    throw new Error(formatted.userMessage);
  }

  args.onProgress?.(12);

  // 2. Upload file directly to ImageKit Upload API v1 with progress tracking
  const formData = new FormData();
  formData.append('file', args.file, authJson.fileName || resolvedName);
  formData.append('fileName', authJson.fileName || resolvedName);
  formData.append('publicKey', authJson.publicKey);
  formData.append('signature', authJson.signature);
  formData.append('expire', String(authJson.expire));
  formData.append('token', authJson.token);
  if (authJson.folder) formData.append('folder', authJson.folder);
  formData.append('useUniqueFileName', String(Boolean(authJson.useUniqueFileName)));
  if (Array.isArray(authJson.tags) && authJson.tags.length > 0) {
    formData.append('tags', authJson.tags.join(','));
  }

  const uploadResponse = await new Promise<{ fileId: string; url: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', IMAGEKIT_UPLOAD_ENDPOINT, true);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0 && args.onProgress) {
        const pct = 12 + Math.round((evt.loaded / evt.total) * 78);
        args.onProgress(Math.min(92, Math.max(12, pct)));
      }
    };

    xhr.onload = () => {
      let parsed: { fileId?: string; url?: string; message?: string; help?: string } = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}');
      } catch {
        parsed = { message: xhr.responseText?.slice(0, 200) || `HTTP ${xhr.status}` };
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed.fileId && parsed.url) {
        resolve({ fileId: parsed.fileId, url: parsed.url });
      } else {
        const formatted = formatImageKitUploadError(parsed, xhr.status);
        reject(new Error(formatted.userMessage));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error reaching ImageKit upload service. Existing profile photo was preserved.'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Image upload timed out. Existing profile photo was preserved.'));
    };

    xhr.timeout = 45_000;
    xhr.send(formData);
  }).catch(async (err) => {
    const msg = err instanceof Error ? err.message : 'ImageKit upload failed.';
    await recordFailureBestEffort({
      ownerType: args.ownerType,
      ownerId: args.ownerId,
      branchId: args.branchId,
      fileName: resolvedName,
      mimeType: mime,
      sizeBytes: args.file.size,
      errorMessage: msg,
    });
    throw err;
  });

  args.onProgress?.(95);

  // 3. Verify uploaded asset details server-side & persist audit record before updating Firestore
  let verifyResp: Response;
  try {
    verifyResp = await fetch('/api/imagekit/verify-upload', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fileId: uploadResponse.fileId,
        ownerType: args.ownerType,
        ownerId: args.ownerId,
        branchId: args.branchId,
        mimeType: mime,
      }),
    });
  } catch {
    throw new Error(
      'Image uploaded to ImageKit, but could not verify it with the server (/api/imagekit/verify-upload). Existing profile photo was preserved.'
    );
  }

  const verifyJson = (await verifyResp.json().catch(() => ({}))) as {
    verified?: boolean;
    photoURL?: string;
    photoStoragePath?: string;
    error?: string;
    code?: string;
    missingVars?: string[];
    invalidVars?: string[];
  };

  if (!verifyResp.ok || !verifyJson.verified || !verifyJson.photoURL || !verifyJson.photoStoragePath) {
    const formatted = formatImageKitUploadError(verifyJson, verifyResp.status);
    throw new Error(formatted.userMessage);
  }

  if (!isSafeAvatarUrl(verifyJson.photoURL)) {
    throw new Error('ImageKit returned an unsafe or invalid profile photo URL.');
  }

  args.onProgress?.(100);

  return {
    photoURL: verifyJson.photoURL,
    photoStoragePath: verifyJson.photoStoragePath,
  };
}

/**
 * Fetches admin ImageKit hosting statistics and recent upload/failure logs.
 */
export async function fetchImageKitUsageReport(): Promise<ImageKitUsageReport> {
  const headers = await getIdTokenHeader();
  const resp = await fetch('/api/imagekit/usage', { headers });
  const data = (await resp.json().catch(() => ({}))) as Partial<ImageKitUsageReport> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || 'Could not load ImageKit usage metrics.');
  }
  return data as ImageKitUsageReport;
}

/**
 * Persists a newly uploaded ImageKit profile photo on a platform User profile and cleans up
 * the replaced ImageKit asset (if no longer referenced).
 */
export async function saveUserProfilePhoto(args: {
  actor: UserProfile;
  targetUser: Pick<UserProfile, 'uid' | 'displayName' | 'photoURL' | 'photoStoragePath' | 'branchIds'>;
  photoURL: string;
  photoStoragePath: string;
}): Promise<void> {
  const { actor, targetUser, photoURL, photoStoragePath } = args;
  const oldPath = targetUser.photoStoragePath;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    photoURL,
    photoStoragePath,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', makeAuditId()), {
    churchId: CHURCH_ID,
    branchId: targetUser.branchIds?.[0] || 'headquarters',
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'profile_photo_updated',
    targetType: 'user',
    targetId: targetUser.uid,
    summary: `Updated profile photograph for ${targetUser.displayName}.`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  if (oldPath && oldPath !== photoStoragePath) {
    await safeDeleteOldProfilePhoto({
      oldStoragePath: oldPath,
      ownerType: 'user',
      ownerId: targetUser.uid,
      branchId: targetUser.branchIds?.[0] || 'headquarters',
    });
  }
}

/**
 * Removes a platform User's uploaded profile photo and deletes the ImageKit asset if unreferenced.
 */
export async function removeUserProfilePhoto(args: {
  actor: UserProfile;
  targetUser: Pick<UserProfile, 'uid' | 'displayName' | 'photoStoragePath' | 'branchIds'>;
}): Promise<void> {
  const { actor, targetUser } = args;
  const oldPath = targetUser.photoStoragePath;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    photoURL: '',
    photoStoragePath: '',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', makeAuditId()), {
    churchId: CHURCH_ID,
    branchId: targetUser.branchIds?.[0] || 'headquarters',
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'profile_photo_removed',
    targetType: 'user',
    targetId: targetUser.uid,
    summary: `Removed profile photograph for ${targetUser.displayName}.`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  await safeDeleteOldProfilePhoto({
    oldStoragePath: oldPath,
    ownerType: 'user',
    ownerId: targetUser.uid,
    branchId: targetUser.branchIds?.[0] || 'headquarters',
  });
}

/**
 * Saves an uploaded ImageKit profile photo directly on an existing Member record and cleans up the old asset.
 */
export async function saveMemberProfilePhoto(args: {
  actor: UserProfile;
  member: Pick<Member, 'id' | 'firstName' | 'lastName' | 'branchId' | 'photoStoragePath'>;
  photoURL: string;
  photoStoragePath: string;
}): Promise<void> {
  const { actor, member, photoURL, photoStoragePath } = args;
  const oldPath = member.photoStoragePath;

  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    photoURL,
    photoStoragePath,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', makeAuditId()), {
    churchId: CHURCH_ID,
    branchId: member.branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'profile_photo_updated',
    targetType: 'member',
    targetId: member.id,
    summary: `Updated profile photograph for ${member.firstName} ${member.lastName}.`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${member.id}`);
  }

  if (oldPath && oldPath !== photoStoragePath) {
    await safeDeleteOldProfilePhoto({
      oldStoragePath: oldPath,
      ownerType: 'member',
      ownerId: member.id,
      branchId: member.branchId,
    });
  }
}

/**
 * Removes a Member's profile photograph and cleans up the ImageKit asset if unreferenced.
 */
export async function removeMemberProfilePhoto(args: {
  actor: UserProfile;
  member: Pick<Member, 'id' | 'firstName' | 'lastName' | 'branchId' | 'photoStoragePath'>;
}): Promise<void> {
  const { actor, member } = args;
  const oldPath = member.photoStoragePath;

  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    photoURL: '',
    photoStoragePath: '',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'auditLogs', makeAuditId()), {
    churchId: CHURCH_ID,
    branchId: member.branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action: 'profile_photo_removed',
    targetType: 'member',
    targetId: member.id,
    summary: `Removed profile photograph for ${member.firstName} ${member.lastName}.`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `members/${member.id}`);
  }

  await safeDeleteOldProfilePhoto({
    oldStoragePath: oldPath,
    ownerType: 'member',
    ownerId: member.id,
    branchId: member.branchId,
  });
}
