// Background job that removes abandoned uploads and retries queued storage deletes. It runs in
// every server instance. Each step is idempotent, so overlapping runs across instances are safe.

import type { PrismaClient } from '../../generated/client';
import { isStorageConfigured } from '../utils/storage';
import { removeAbandonedUploads } from './fileService';
import { deleteDueObjects, STORAGE_DELETION_BATCH_SIZE } from './storageDeletionService';

const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 30 * 1000;
// Upper bound on batches per step and run, so one run cannot loop forever.
const MAX_BATCHES = 20;

export async function runFileCleanup(prisma: PrismaClient): Promise<void> {
  let abandoned = 0;
  let deletes = 0;

  for (let i = 0; i < MAX_BATCHES; i++) {
    const count = await removeAbandonedUploads(prisma);
    abandoned += count;

    if (count === 0) {
      break;
    }
  }

  for (let i = 0; i < MAX_BATCHES; i++) {
    const count = await deleteDueObjects(prisma);
    deletes += count;

    if (count < STORAGE_DELETION_BATCH_SIZE) {
      break;
    }
  }

  if (abandoned > 0 || deletes > 0) {
    console.log(`[files] cleanup: ${abandoned} abandoned uploads, ${deletes} storage deletes`);
  }
}

// Starts the periodic job. Returns a function that stops it.
export function startFileCleanup(prisma: PrismaClient): () => void {
  if (!isStorageConfigured()) {
    console.warn('[files] S3 is not configured, so the file cleanup job is not running');
    return () => {};
  }

  let running = false;

  const run = async () => {
    if (running) {
      return;
    }

    running = true;

    try {
      await runFileCleanup(prisma);
    } catch (error) {
      console.error('[files] cleanup failed:', error);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(run, FIRST_RUN_DELAY_MS);
  const interval = setInterval(run, INTERVAL_MS);
  first.unref();
  interval.unref();

  return () => {
    clearTimeout(first);
    clearInterval(interval);
  };
}
