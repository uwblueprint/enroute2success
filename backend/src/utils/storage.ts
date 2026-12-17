// Storage provider (AWS S3). This is the only module that imports the AWS SDK, so swapping
// providers means rewriting this file and nothing else. Objects are addressed by storage key
// (their path in the bucket), never by URL.
//
// Configuration (environment):
//   S3_BUCKET   bucket name (required)
//   AWS_REGION  bucket region (required)
//   Credentials come from the AWS default provider chain (AWS_ACCESS_KEY_ID /
//   AWS_SECRET_ACCESS_KEY locally, an IAM role when deployed).
//
// The bucket must stay private (block public access) and its CORS rules must allow `POST`
// from the frontend origin, because the browser sends the upload straight to S3.
//
// Key layout: browsers upload to `uploads/<file id>`; confirmed files are copied to
// `files/<random id>`, which no presigned URL can write to.

import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export class StorageConfigError extends Error {
  constructor(variable: string) {
    super(`Storage is not configured: ${variable} is not set`);
    this.name = 'StorageConfigError';
  }
}

export type PresignedUpload = {
  url: string;
  fields: Record<string, string>;
  expiresAt: Date;
};

export type StoredObjectInfo = {
  sizeBytes: number;
  contentType: string | null;
  // Identifies this exact version of the object. Reads and copies can be pinned to it.
  etag: string;
};

// The object changed (or was removed) since its ETag was read.
export class StorageObjectChangedError extends Error {
  constructor() {
    super('The stored object changed');
    this.name = 'StorageObjectChangedError';
  }
}

type StorageConfig = { client: S3Client; bucket: string };

let cached: StorageConfig | undefined;

export function isStorageConfigured(): boolean {
  return Boolean(process.env.S3_BUCKET?.trim() && process.env.AWS_REGION?.trim());
}

// Read lazily so the server can start (and unrelated tests run) without S3 configured.
function getConfig(): StorageConfig {
  if (cached) {
    return cached;
  }

  const bucket = process.env.S3_BUCKET?.trim();
  const region = process.env.AWS_REGION?.trim();

  if (!bucket) {
    throw new StorageConfigError('S3_BUCKET');
  }

  if (!region) {
    throw new StorageConfigError('AWS_REGION');
  }

  cached = { client: new S3Client({ region }), bucket };
  return cached;
}

// Presigned POST (not PUT) so S3 itself enforces the size range and content type.
// The client must send `fields` as form fields, then the file as the last field named `file`.
export async function createUploadTarget(params: {
  key: string;
  contentType: string;
  maxBytes: number;
  expiresInSeconds: number;
}): Promise<PresignedUpload> {
  const { client, bucket } = getConfig();

  const { url, fields } = await createPresignedPost(client, {
    Bucket: bucket,
    Key: params.key,
    Fields: { 'Content-Type': params.contentType },
    Conditions: [
      ['content-length-range', 1, params.maxBytes],
      ['eq', '$Content-Type', params.contentType],
    ],
    Expires: params.expiresInSeconds,
  });

  return { url, fields, expiresAt: new Date(Date.now() + params.expiresInSeconds * 1000) };
}

// Returns null when the object does not exist.
export async function getObjectInfo(key: string): Promise<StoredObjectInfo | null> {
  const { client, bucket } = getConfig();

  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return {
      sizeBytes: head.ContentLength ?? 0,
      contentType: head.ContentType ?? null,
      etag: head.ETag ?? '',
    };
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }

    throw error;
  }
}

// Reads the first `length` bytes of the version identified by `etag`.
export async function readObjectStart(
  key: string,
  etag: string,
  length: number
): Promise<Uint8Array> {
  const { client, bucket } = getConfig();

  try {
    const object = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        IfMatch: etag,
        Range: `bytes=0-${length - 1}`,
      })
    );
    return (await object.Body?.transformToByteArray()) ?? new Uint8Array();
  } catch (error) {
    throw isChanged(error) ? new StorageObjectChangedError() : error;
  }
}

// Server-side copy of the version identified by `etag`. Metadata (Content-Type) is kept.
export async function copyObject(params: {
  sourceKey: string;
  etag: string;
  destinationKey: string;
}): Promise<void> {
  const { client, bucket } = getConfig();

  try {
    await client.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: params.destinationKey,
        CopySource: `${bucket}/${encodeURIComponent(params.sourceKey).replace(/%2F/g, '/')}`,
        CopySourceIfMatch: params.etag,
      })
    );
  } catch (error) {
    throw isChanged(error) ? new StorageObjectChangedError() : error;
  }
}

export async function createDownloadUrl(params: {
  key: string;
  downloadName: string;
  expiresInSeconds: number;
}): Promise<string> {
  const { client, bucket } = getConfig();

  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: params.key,
      ResponseContentDisposition: contentDisposition(params.downloadName),
    }),
    { expiresIn: params.expiresInSeconds }
  );
}

// S3 treats deleting a missing key as success, so this is safe to retry.
export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = getConfig();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

function errorDetails(error: unknown): { name?: string; status?: number } {
  if (typeof error !== 'object' || error === null) {
    return {};
  }

  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return { name, status: $metadata?.httpStatusCode };
}

function isNotFound(error: unknown): boolean {
  const { name, status } = errorDetails(error);
  return name === 'NotFound' || name === 'NoSuchKey' || status === 404;
}

// A failed If-Match is 412; a missing source is 404.
function isChanged(error: unknown): boolean {
  const { name, status } = errorDetails(error);
  return name === 'PreconditionFailed' || status === 412 || isNotFound(error);
}

// Always `attachment` so uploaded HTML or SVG is downloaded, never rendered on the bucket origin.
function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(filename)}`;
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}
