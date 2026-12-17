// File records and permissions. Provider (S3) calls are delegated to ../utils/storage.
//
// Lifecycle:
//   1. requestFileUpload: a `pending` row and a presigned POST to `uploads/<file id>`.
//   2. The browser POSTs the file to S3.
//   3. confirmFileUpload: checks size, type and content, then copies the object to
//      `files/<random id>`, which no presigned URL can write to, and marks the row `ready`.
// Objects are never deleted without first being queued in `storage_deletions`, and upload keys
// are only deleted after their POST URL has expired (see storageDeletionService and
// fileCleanup). Pending rows that are never confirmed are removed by `removeAbandonedUploads`.

import { randomUUID } from 'node:crypto';
import { Prisma, Role } from '../../generated/client';
import type { File, PrismaClient } from '../../generated/client';
import { staffRoles, type AuthenticatedUser } from '../utils/auth';
import {
  ALLOWED_MIME_TYPES,
  downloadNameFor,
  matchesFileSignature,
  SIGNATURE_BYTES,
  stripUnsafeNameCharacters,
} from '../utils/fileTypes';
import {
  copyObject,
  createDownloadUrl,
  createUploadTarget,
  getObjectInfo,
  readObjectStart,
  StorageObjectChangedError,
} from '../utils/storage';
import {
  queueStorageDeletions,
  tryDeleteNow,
  type StorageDeletionRequest,
} from './storageDeletionService';

export { ALLOWED_MIME_TYPES };

export const FILE_NAME_MAX_LENGTH = 255;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Per-user limits. Pending uploads count toward stored bytes at their declared size.
export const MAX_PENDING_UPLOADS_PER_USER = 5;
export const MAX_STORED_BYTES_PER_USER = 500 * 1024 * 1024;

const UPLOAD_URL_TTL_SECONDS = 5 * 60;
const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;
// A POST that starts just before its URL expires can still be arriving afterwards, so upload
// keys are deleted only this long after expiry.
const UPLOAD_GRACE_MS = 10 * 60 * 1000;
// A pending file is abandoned this long after its upload URL expired. Until then the client can
// still confirm it.
const ABANDONED_AFTER_MS = 60 * 60 * 1000;
const ABANDONED_BATCH_SIZE = 100;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Works with the normal client or a transaction client, so feature tickets can call
// these helpers inside their own transaction.
type Db = PrismaClient | Prisma.TransactionClient;

export class FileNotFoundError extends Error {
  constructor() {
    super('File not found');
    this.name = 'FileNotFoundError';
  }
}

export class FileValidationError extends Error {
  constructor(
    message: string,
    readonly field: string
  ) {
    super(message);
    this.name = 'FileValidationError';
  }
}

// The upload is missing or failed verification. The file stays (or is returned to) non-`ready`.
export class FileUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileUploadError';
  }
}

export class FileNotReadyError extends Error {
  constructor() {
    super('File upload has not been confirmed');
    this.name = 'FileNotReadyError';
  }
}

export class FileQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileQuotaError';
  }
}

export class FileInUseError extends Error {
  constructor() {
    super('This file is attached to other records and cannot be deleted or reused');
    this.name = 'FileInUseError';
  }
}

export type PendingFileUpload = {
  file: File;
  uploadUrl: string;
  uploadFields: Record<string, string>;
  expiresAt: Date;
};

// The key the browser uploads to. Derived from the file ID, so it is known even after the
// row's `storage_key` moves to the confirmed copy.
export function uploadKeyFor(fileId: string): string {
  return `uploads/${fileId}`;
}

// Step 1 of the upload flow. Callers validate the input against the limits first (see
// fileResolvers). Creates a `pending` record owned by the uploader and returns a
// presigned POST target. S3 itself rejects bodies that are empty, larger than `sizeBytes`, or
// sent with a different Content-Type. Throws `FileQuotaError` when the uploader is over a
// per-user limit.
export async function createPendingFile(
  prisma: Db,
  uploaderId: string,
  input: { originalName: string; mimeType: string; sizeBytes: number }
): Promise<PendingFileUpload> {
  const originalName = normalizeOriginalName(input.originalName);
  const mimeType = input.mimeType.trim().toLowerCase();
  const { sizeBytes } = input;

  // The key is random and never contains the user's filename.
  const id = randomUUID();
  const storageKey = uploadKeyFor(id);

  // Signed before the transaction so credential lookups don't hold the uploader lock.
  const target = await createUploadTarget({
    key: storageKey,
    contentType: mimeType,
    maxBytes: sizeBytes,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  });

  const file = await withUploaderLock(prisma, uploaderId, async (tx) => {
    await assertWithinQuota(tx, uploaderId, sizeBytes);

    return tx.file.create({
      data: {
        id,
        original_name: originalName,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        storage_key: storageKey,
        uploader_id: uploaderId,
        upload_expires_at: target.expiresAt,
      },
    });
  });

  return { file, uploadUrl: target.url, uploadFields: target.fields, expiresAt: target.expiresAt };
}

// Step 3. Only the uploader can confirm. The record becomes `ready` only if the object exists,
// its real size and type (as stored by S3, not as claimed by the client) pass the limits, and
// its first bytes match that type. The checked version is then copied to a key that presigned
// URLs cannot reach, so later POSTs to the upload key cannot change a confirmed file.
export async function confirmUpload(
  prisma: PrismaClient,
  uploaderId: string,
  fileId: string
): Promise<File> {
  const file = await findOwnedFile(prisma, uploaderId, fileId);

  if (file.status === 'ready') {
    return file;
  }

  const uploadKey = uploadKeyFor(file.id);
  const object = await getObjectInfo(uploadKey);

  if (!object) {
    // Keep the record so the client can finish uploading and confirm again.
    throw new FileUploadError('The file has not been uploaded');
  }

  const storageKey = `files/${randomUUID()}`;

  try {
    let failure = verifyObject(file, object);

    if (!failure) {
      const start = await readObjectStart(uploadKey, object.etag, SIGNATURE_BYTES);

      if (!matchesFileSignature(file.mime_type, start)) {
        failure = 'The file content does not match its type';
      }
    }

    if (failure) {
      // Remove what was uploaded so an invalid object cannot linger or be confirmed later.
      await removeFile(prisma, file);
      throw new FileUploadError(failure);
    }

    // Pinned to the checked version: fails if the object was replaced since the checks.
    await copyObject({ sourceKey: uploadKey, etag: object.etag, destinationKey: storageKey });
  } catch (error) {
    if (error instanceof StorageObjectChangedError) {
      throw new FileUploadError('The upload changed while it was being checked. Confirm again');
    }

    throw error;
  }

  const confirmed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.file.updateMany({
      where: { id: file.id, status: 'pending' },
      data: { status: 'ready', size_bytes: object.sizeBytes, storage_key: storageKey },
    });

    // The upload key stays writable until its URL expires, so it is deleted after that. If
    // the row was confirmed or deleted concurrently, this attempt's copy is unreferenced.
    await queueStorageDeletions(tx, [
      { key: uploadKey, notBefore: uploadCleanupTime(file) },
      ...(count === 0 ? [{ key: storageKey }] : []),
    ]);

    return count === 1;
  });

  if (!confirmed) {
    await tryDeleteNow(prisma, [storageKey]);
  }

  // When another request confirmed it first, this returns that result; when the file was
  // deleted meanwhile, it throws `FileNotFoundError`.
  return findOwnedFile(prisma, uploaderId, fileId);
}

// Returns a fresh signed download URL, or null while the file is not `ready`. This does not
// check permissions: call `requireFileAccess` first.
export async function generateURL(prisma: Db, fileId: string): Promise<string | null> {
  const file = await prisma.file.findUnique({ where: { id: assertUuid(fileId) } });

  if (!file) {
    throw new FileNotFoundError();
  }

  if (file.status !== 'ready') {
    return null;
  }

  return createDownloadUrl({
    key: file.storage_key,
    downloadName: downloadNameFor(file.original_name, file.mime_type),
    expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
  });
}

// Deletes the storage object and the database record. Allowed for the uploader and admins.
// Anyone else gets "not found", and attached files are refused with `FileInUseError`.
export async function deleteFile(
  prisma: PrismaClient,
  caller: AuthenticatedUser,
  fileId: string
): Promise<File> {
  const file = await prisma.file.findUnique({ where: { id: assertUuid(fileId) } });

  if (!file || (file.uploader_id !== caller.userId && caller.role !== Role.ADMIN)) {
    throw new FileNotFoundError();
  }

  return removeFile(prisma, file);
}

// Use before attaching a file to a feature: the file must exist, be `ready`, belong to the
// requesting user, and not be attached already. Returns the file.
export async function validateFile(prisma: Db, uploaderId: string, fileId: string): Promise<File> {
  const file = await findOwnedFile(prisma, uploaderId, fileId);

  if (file.status !== 'ready') {
    throw new FileNotReadyError();
  }

  if (await isFileAttached(prisma, file.id)) {
    throw new FileInUseError();
  }

  return file;
}

// A file is attached once it has recipients. When a feature table gains a file FK
// (e.g. feedback.file_id), add its check here so `validateFile` and `deleteFile` see it too.
export async function isFileAttached(prisma: Db, fileId: string): Promise<boolean> {
  const recipients = await prisma.fileRecipient.count({ where: { file_id: fileId } });
  return recipients > 0;
}

// Throws `FileNotFoundError` unless the caller is staff, the uploader, or manages a student who
// is a recipient of the file. Reads the database on every call (not the JWT's activeStudentId),
// so a guardian can open any managed student's file. "Forbidden" and "missing" are the same
// error, so file IDs cannot be probed.
export async function requireFileAccess(
  prisma: Db,
  caller: AuthenticatedUser,
  fileId: string
): Promise<File> {
  const id = assertUuid(fileId);
  const isStaff = (staffRoles as readonly Role[]).includes(caller.role);

  const file = await prisma.file.findFirst({
    where: isStaff
      ? { id }
      : {
          id,
          OR: [
            { uploader_id: caller.userId },
            { recipients: { some: { student: { manager_id: caller.userId } } } },
          ],
        },
  });

  if (!file) {
    throw new FileNotFoundError();
  }

  return file;
}

// The one call feature tickets make when attaching a file. Safe to repeat for the same student.
export async function grantFileRecipients(
  prisma: Db,
  fileId: string,
  studentIds: readonly number[]
): Promise<void> {
  const ids = [...new Set(studentIds)];

  if (ids.length === 0) {
    return;
  }

  try {
    await prisma.fileRecipient.createMany({
      data: ids.map((student_id) => ({ file_id: assertUuid(fileId), student_id })),
      skipDuplicates: true,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      throw new FileValidationError('File or student does not exist', 'studentIds');
    }

    throw error;
  }
}

async function findOwnedFile(prisma: Db, uploaderId: string, fileId: string): Promise<File> {
  const file = await prisma.file.findFirst({
    where: { id: assertUuid(fileId), uploader_id: uploaderId },
  });

  if (!file) {
    throw new FileNotFoundError();
  }

  return file;
}

// Removes pending files whose upload URL expired more than an hour ago without a confirmation,
// one batch at a time. Returns how many candidates were processed. Run by the cleanup job.
export async function removeAbandonedUploads(prisma: PrismaClient): Promise<number> {
  const cutoff = new Date(Date.now() - ABANDONED_AFTER_MS);
  const files = await prisma.file.findMany({
    where: { status: 'pending', upload_expires_at: { lt: cutoff }, recipients: { none: {} } },
    orderBy: { upload_expires_at: 'asc' },
    take: ABANDONED_BATCH_SIZE,
  });

  if (files.length === 0) {
    return 0;
  }

  await prisma.$transaction(async (tx) => {
    await tx.file.deleteMany({
      where: { id: { in: files.map((f) => f.id) }, status: 'pending', recipients: { none: {} } },
    });

    // A file confirmed in the meantime keeps its new key. Its upload key was already copied
    // and is past its grace period, so deleting it is safe either way.
    await queueStorageDeletions(tx, files.flatMap(storageDeletionsFor));
  });

  await tryDeleteNow(
    prisma,
    files.flatMap((f) => storageDeletionsFor(f).map((request) => request.key))
  );
  return files.length;
}

// Deletes the record and queues its objects for deletion in one transaction, then tries the
// storage delete right away. If a feature still references the file the delete fails and the
// objects are kept. If storage is down, the queued deletes are retried by the cleanup job, so
// neither an orphaned object nor a record pointing at nothing is left behind.
async function removeFile(prisma: PrismaClient, file: File): Promise<File> {
  const deletions = storageDeletionsFor(file);
  let removed: boolean;

  try {
    removed = await prisma.$transaction(async (tx) => {
      // Matching `storage_key` makes sure the keys queued below are the row's current ones.
      const { count } = await tx.file.deleteMany({
        where: { id: file.id, storage_key: file.storage_key, recipients: { none: {} } },
      });

      if (count === 0) {
        return false;
      }

      await queueStorageDeletions(tx, deletions);
      return true;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      throw new FileInUseError();
    }

    throw error;
  }

  if (!removed) {
    const current = await prisma.file.findUnique({ where: { id: file.id } });

    if (!current) {
      throw new FileNotFoundError();
    }

    // Confirmed while this request was running: remove the confirmed version instead.
    if (current.storage_key !== file.storage_key) {
      return removeFile(prisma, current);
    }

    throw new FileInUseError();
  }

  await tryDeleteNow(
    prisma,
    deletions.map((request) => request.key)
  );
  return file;
}

function storageDeletionsFor(file: File): StorageDeletionRequest[] {
  const uploadKey = uploadKeyFor(file.id);
  const requests: StorageDeletionRequest[] = [
    { key: uploadKey, notBefore: uploadCleanupTime(file) },
  ];

  if (file.storage_key !== uploadKey) {
    requests.push({ key: file.storage_key });
  }

  return requests;
}

function uploadCleanupTime(file: File): Date {
  return new Date(file.upload_expires_at.getTime() + UPLOAD_GRACE_MS);
}

// Serializes quota checks per uploader, so parallel requests cannot all pass the same check.
async function withUploaderLock<T>(
  prisma: Db,
  uploaderId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const run = async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`files:${uploaderId}`}, 0))`;
    return fn(tx);
  };

  return '$transaction' in prisma ? prisma.$transaction(run) : run(prisma);
}

async function assertWithinQuota(
  tx: Prisma.TransactionClient,
  uploaderId: string,
  sizeBytes: number
): Promise<void> {
  const inFlight = await tx.file.count({
    where: { uploader_id: uploaderId, status: 'pending', upload_expires_at: { gt: new Date() } },
  });

  if (inFlight >= MAX_PENDING_UPLOADS_PER_USER) {
    throw new FileQuotaError(
      `You can have at most ${MAX_PENDING_UPLOADS_PER_USER} uploads in progress. Finish or wait for them first`
    );
  }

  const stored = await tx.file.aggregate({
    where: { uploader_id: uploaderId },
    _sum: { size_bytes: true },
  });

  if ((stored._sum.size_bytes ?? 0) + sizeBytes > MAX_STORED_BYTES_PER_USER) {
    throw new FileQuotaError(
      `Your files can use at most ${MAX_STORED_BYTES_PER_USER / (1024 * 1024)} MB. Delete some files first`
    );
  }
}

function verifyObject(
  file: File,
  object: { sizeBytes: number; contentType: string | null }
): string | null {
  if (object.sizeBytes <= 0) {
    return 'The uploaded file is empty';
  }

  if (object.sizeBytes > MAX_FILE_BYTES) {
    return `Files can be at most ${MAX_FILE_BYTES / (1024 * 1024)} MB`;
  }

  if (object.sizeBytes > file.size_bytes) {
    return 'The uploaded file is larger than declared';
  }

  if (object.contentType?.toLowerCase() !== file.mime_type) {
    return 'The uploaded file type does not match the requested type';
  }

  return null;
}

function normalizeOriginalName(value: string): string {
  // Keep only the last path segment and drop control and bidi-override characters.
  const name = stripUnsafeNameCharacters(value).split(/[\\/]/).pop()!.trim();

  if (name.length === 0) {
    throw new FileValidationError('originalName cannot be empty', 'originalName');
  }

  return name;
}

// A malformed ID can never match a row, so report it the same way as a missing file.
function assertUuid(value: string): string {
  if (!UUID_PATTERN.test(value)) {
    throw new FileNotFoundError();
  }

  return value;
}
