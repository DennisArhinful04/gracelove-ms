import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { imagekitUploadLogs } from './schema.ts';

export interface ImageKitLogInput {
  fileId?: string;
  ownerType: 'user' | 'member';
  ownerId: string;
  branchId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  url?: string;
  status: 'uploaded' | 'failed' | 'deleted';
  errorMessage?: string;
  uploadedByUid?: string;
}

export interface ImageKitSqlSummary {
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
}

export async function recordImageKitEventSql(input: ImageKitLogInput): Promise<void> {
  try {
    await db.insert(imagekitUploadLogs).values({
      fileId: (input.fileId || '').slice(0, 140),
      ownerType: input.ownerType,
      ownerId: (input.ownerId || '').slice(0, 140),
      branchId: (input.branchId || 'headquarters').slice(0, 64),
      fileName: (input.fileName || '').slice(0, 180),
      mimeType: (input.mimeType || '').slice(0, 64),
      sizeBytes: Math.max(0, Math.floor(input.sizeBytes || 0)),
      url: (input.url || '').slice(0, 1000),
      status: input.status,
      errorMessage: (input.errorMessage || '').slice(0, 300),
      uploadedByUid: (input.uploadedByUid || '').slice(0, 140),
      updatedAt: new Date(),
    });
  } catch (err) {
    // Graceful fallback when PostgreSQL is unconfigured or schema not yet pushed
    console.warn('[ImageKitLogSQL] Could not persist upload audit row:', err instanceof Error ? err.message : err);
  }
}

export async function markImageKitDeletedSql(fileId: string): Promise<void> {
  const clean = (fileId || '').trim();
  if (!clean) return;
  try {
    await db
      .update(imagekitUploadLogs)
      .set({
        status: 'deleted',
        updatedAt: new Date(),
      })
      .where(eq(imagekitUploadLogs.fileId, clean));
  } catch (err) {
    console.warn('[ImageKitLogSQL] Could not mark file deleted:', err instanceof Error ? err.message : err);
  }
}

export async function getImageKitUsageSummarySql(): Promise<ImageKitSqlSummary> {
  try {
    const rows = await db
      .select()
      .from(imagekitUploadLogs)
      .orderBy(desc(imagekitUploadLogs.createdAt))
      .limit(500);

    let uploadedCount = 0;
    let failedCount = 0;
    let deletedCount = 0;
    let trackedTotalBytes = 0;
    const activeRefs = new Set<string>();

    for (const row of rows) {
      if (row.status === 'uploaded') {
        uploadedCount += 1;
        trackedTotalBytes += Number(row.sizeBytes || 0);
        if (row.fileId) activeRefs.add(row.fileId);
      } else if (row.status === 'failed') {
        failedCount += 1;
      } else if (row.status === 'deleted') {
        deletedCount += 1;
      }
    }

    return {
      available: true,
      uploadedCount,
      failedCount,
      deletedCount,
      trackedTotalBytes,
      activeReferencesCount: activeRefs.size,
      recentLogs: rows.slice(0, 25).map((r) => ({
        id: r.id,
        fileId: r.fileId,
        ownerType: r.ownerType,
        ownerId: r.ownerId,
        branchId: r.branchId,
        fileName: r.fileName,
        sizeBytes: Number(r.sizeBytes || 0),
        status: r.status,
        errorMessage: r.errorMessage,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
      })),
    };
  } catch {
    return {
      available: false,
      uploadedCount: 0,
      failedCount: 0,
      deletedCount: 0,
      trackedTotalBytes: 0,
      activeReferencesCount: 0,
      recentLogs: [],
    };
  }
}
