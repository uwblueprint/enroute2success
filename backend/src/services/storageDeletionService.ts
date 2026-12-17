// Queue of storage objects to delete (the `storage_deletions` table). Code that drops the last
// database reference to an object queues the key in the same transaction, then tries the delete
// right away. Anything that fails stays queued and the cleanup job (fileCleanup.ts) retries it.

import type { Prisma, PrismaClient } from '../../generated/client';
import { deleteObject } from '../utils/storage';

type Db = PrismaClient | Prisma.TransactionClient;

export type StorageDeletionRequest = {
  key: string;
  // Defaults to now. Every key always gets the same value (an upload key's grace deadline,
  // or "now" for a random confirmed key), so keeping the first queued entry is correct.
  notBefore?: Date;
};

export const STORAGE_DELETION_BATCH_SIZE = 100;

const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

export async function queueStorageDeletions(
  db: Db,
  requests: readonly StorageDeletionRequest[]
): Promise<void> {
  if (requests.length === 0) {
    return;
  }

  const now = new Date();

  await db.storageDeletion.createMany({
    data: requests.map((request) => ({
      storage_key: request.key,
      not_before: request.notBefore ?? now,
    })),
    skipDuplicates: true,
  });
}

// Deletes queued objects that are due (all of them, or only `keys`), at most one batch.
// Returns how many entries were attempted. Failures are logged and retried later with backoff.
export async function deleteDueObjects(db: Db, keys?: readonly string[]): Promise<number> {
  const due = await db.storageDeletion.findMany({
    where: {
      not_before: { lte: new Date() },
      ...(keys ? { storage_key: { in: [...keys] } } : {}),
    },
    orderBy: { not_before: 'asc' },
    take: STORAGE_DELETION_BATCH_SIZE,
  });

  for (const entry of due) {
    try {
      await deleteObject(entry.storage_key);
      // deleteMany, not delete: another instance may have processed the same entry.
      await db.storageDeletion.deleteMany({ where: { storage_key: entry.storage_key } });
    } catch (error) {
      const attempts = entry.attempts + 1;
      const retryDelay = Math.min(2 ** attempts * 60 * 1000, MAX_RETRY_DELAY_MS);
      console.error(
        `[files] could not delete storage object ${entry.storage_key} (attempt ${attempts}):`,
        error
      );

      await db.storageDeletion.updateMany({
        where: { storage_key: entry.storage_key },
        data: {
          attempts,
          last_error: String(error instanceof Error ? error.message : error).slice(0, 1000),
          not_before: new Date(Date.now() + retryDelay),
        },
      });
    }
  }

  return due.length;
}

// For request paths: the delete is already queued, so a failure here must not fail the request.
export async function tryDeleteNow(db: Db, keys: readonly string[]): Promise<void> {
  try {
    await deleteDueObjects(db, keys);
  } catch (error) {
    console.error('[files] immediate storage delete failed; the cleanup job will retry:', error);
  }
}
