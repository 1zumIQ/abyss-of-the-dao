import 'server-only';

import { createHash } from 'node:crypto';

import {
  isCanonicalWorkshopPrivateObjectUrl,
  isCanonicalWorkshopPublicUrlPair,
} from '@daoyuan/domain/assets/object-url';
import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import {
  WorkshopBlobPreconditionFailedError,
} from '@daoyuan/blob/workshop/server';

type PublicationBlobIdentity = Readonly<{
  pathname: ServerOwnedBlobPathname;
  sha256: string;
  byteLength: number;
  contentType: string;
  etag?: string;
  /** Required for public release objects, omitted for private sources. */
  url?: string;
  /** Canonically derived from `url` with only `download=1`. */
  downloadUrl?: string;
}>;

export type PublicationPublicBlobIdentity = PublicationBlobIdentity & Readonly<{
  url: string;
  downloadUrl: string;
}>;

type PublicationPublicBlobDestination = Readonly<{
  pathname: ServerOwnedBlobPathname;
  url: string;
  downloadUrl: string;
  etag: string;
  contentType: string;
  byteLength: number;
}>;

type PublicationPrivateBlobDestination = Readonly<{
  pathname: ServerOwnedBlobPathname;
  /** Stable provider object metadata; never a signed read capability. */
  url: string;
  etag: string;
  contentType: string;
  byteLength: number;
}>;

type VerifiedPublicationBlob = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata;
}>;

type VerifiedPublicationPublicBlob = VerifiedPublicationBlob & Readonly<{
  destination: PublicationPublicBlobDestination;
}>;

type VerifiedPublicationPrivateBlob = Readonly<{
  metadata: WorkshopBlobMetadata<'private'>;
  destination: PublicationPrivateBlobDestination;
}>;

type PublicationObjectStorageErrorCode =
  | 'OBJECT_NOT_FOUND'
  | 'OBJECT_IDENTITY_CONFLICT'
  | 'OBJECT_DELETE_RACE'
  | 'OBJECT_DELETE_UNCONFIRMED';

export class PublicationObjectStorageError extends Error {
  constructor(
    readonly code: PublicationObjectStorageErrorCode,
    options?: ErrorOptions,
  ) {
    super({
      OBJECT_NOT_FOUND: 'Publication Blob object is unavailable',
      OBJECT_IDENTITY_CONFLICT: 'Publication Blob object identity conflicts with its ledger',
      OBJECT_DELETE_RACE: 'Publication Blob object changed before cleanup',
      OBJECT_DELETE_UNCONFIRMED: 'Publication Blob cleanup could not be confirmed',
    }[code], options);
    this.name = 'PublicationObjectStorageError';
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Verifies an immutable object's exact bytes without retaining its body. */
export async function verifyPublicationObjectStream(
  stream: ReadableStream<Uint8Array>,
  identity: Readonly<{ sha256: string; byteLength: number }>,
): Promise<void> {
  const reader = stream.getReader();
  const hash = createHash('sha256');
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > identity.byteLength) throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
      hash.update(value);
    }
    if (length !== identity.byteLength || hash.digest('hex') !== identity.sha256) {
      throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function hasCompletePublicIdentity(
  identity: PublicationBlobIdentity,
): identity is PublicationPublicBlobIdentity {
  return identity.url !== undefined && identity.downloadUrl !== undefined;
}

function publicUrlMatches(
  url: string,
  downloadUrl: string,
  identity: PublicationPublicBlobIdentity,
): boolean {
  return url === identity.url
    && downloadUrl === identity.downloadUrl
    && isCanonicalWorkshopPublicUrlPair(url, downloadUrl, identity.pathname);
}

function metadataMatches(
  metadata: WorkshopBlobMetadata,
  identity: PublicationBlobIdentity,
): boolean {
  return metadata.pathname === identity.pathname
    && metadata.contentType === identity.contentType
    && metadata.size === identity.byteLength
    && (identity.etag === undefined || metadata.etag === identity.etag)
    && (
      !hasCompletePublicIdentity(identity)
      || (
        metadata.downloadUrl !== undefined
        && publicUrlMatches(metadata.url, metadata.downloadUrl, identity)
      )
    );
}

function requireIdentity(identity: PublicationBlobIdentity): void {
  if (
    !/^[0-9a-f]{64}$/u.test(identity.sha256)
    || !Number.isSafeInteger(identity.byteLength)
    || identity.byteLength <= 0
    || identity.contentType.length === 0
    || ((identity.url === undefined) !== (identity.downloadUrl === undefined))
    || (
      hasCompletePublicIdentity(identity)
      && !publicUrlMatches(identity.url, identity.downloadUrl, identity)
    )
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
}

async function readAndVerify(
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity,
  signal?: AbortSignal,
): Promise<VerifiedPublicationBlob> {
  const object = await store.get(identity.pathname, {
    signal,
    bodyTimeoutMs: 45_000,
  });
  if (object === null) {
    throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  }
  if (!metadataMatches(object.metadata, identity)) {
    await object.stream.cancel();
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const bytes = await readWorkshopBlobWithinLimit(object, identity.byteLength);
  if (bytes.byteLength !== identity.byteLength || sha256(bytes) !== identity.sha256) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return Object.freeze({ bytes, metadata: object.metadata });
}

/** Reads a frozen private/inherited source and verifies its complete identity. */
export async function readVerifiedPublicationSource(
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity,
  signal?: AbortSignal,
): Promise<VerifiedPublicationBlob> {
  requireIdentity(identity);
  const head = await store.head(identity.pathname, { signal });
  if (head === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  if (!metadataMatches(head, identity)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const verified = await readAndVerify(store, identity, signal);
  if (verified.metadata.etag !== head.etag) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return verified;
}

type PutImmutablePublicationObjectInput = Readonly<{
  store: WorkshopBlobStorePort<'public'>;
  identity: PublicationPublicBlobIdentity;
  body: Exclude<WorkshopBlobBody, Blob>;
  cacheControlMaxAge: number;
  signal?: AbortSignal;
  validate?: (
    bytes: Uint8Array,
    metadata: WorkshopBlobMetadata,
  ) => void | Promise<void>;
}>;

function bodyBytes(body: WorkshopBlobBody): Uint8Array {
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Publication immutable writes require bounded in-memory bytes');
}

/**
 * Idempotently creates an immutable public object and verifies provider
 * readback. A lost PUT response is accepted only when the exact object exists.
 * The body is shared with the store and must not change until this settles.
 */
export async function putImmutablePublicationObject(
  input: PutImmutablePublicationObjectInput,
): Promise<VerifiedPublicationPublicBlob> {
  requireIdentity(input.identity);
  const bytes = bodyBytes(input.body);
  if (
    bytes.byteLength !== input.identity.byteLength
    || sha256(bytes) !== input.identity.sha256
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }

  let existing = await input.store.head(input.identity.pathname, { signal: input.signal });
  let writeFailure: unknown;
  if (existing === null) {
    try {
      const written = await input.store.put({
        pathname: input.identity.pathname,
        body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        contentType: input.identity.contentType,
        cacheControlMaxAge: input.cacheControlMaxAge,
        maximumSizeInBytes: input.identity.byteLength,
        waitForCompletion: true,
        signal: input.signal,
      });
      if (
        written.pathname !== input.identity.pathname
        || written.contentType !== input.identity.contentType
        || !publicUrlMatches(written.url, written.downloadUrl, input.identity)
      ) {
        throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
      }
    } catch (error) {
      writeFailure = error;
    }
    existing = await input.store.head(input.identity.pathname, { signal: input.signal });
    if (existing === null && writeFailure !== undefined) {
      throw new Error('Publication Blob write failed before the object became visible', {
        cause: writeFailure,
      });
    }
    if (existing === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  }
  if (!metadataMatches(existing, input.identity)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT', {
      cause: writeFailure,
    });
  }

  const readback = await input.store.get(input.identity.pathname, {
    signal: input.signal,
    bodyTimeoutMs: 45_000,
  });
  if (readback === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  if (
    !metadataMatches(readback.metadata, input.identity)
    || readback.metadata.etag !== existing.etag
  ) {
    await readback.stream.cancel();
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  await verifyPublicationObjectStream(readback.stream, input.identity);
  // Exact readback hash/length equality lets image decoding reuse the frozen
  // input instead of retaining a second complete image for every parallel step.
  await input.validate?.(bytes, readback.metadata);
  return Object.freeze({
    bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    metadata: readback.metadata,
    destination: Object.freeze({
      pathname: input.identity.pathname,
      url: input.identity.url,
      downloadUrl: input.identity.downloadUrl,
      etag: readback.metadata.etag,
      contentType: input.identity.contentType,
      byteLength: input.identity.byteLength,
    }),
  });
}

type PutImmutablePrivatePublicationObjectInput = Readonly<{
  store: WorkshopBlobStorePort<'private'>;
  identity: PublicationBlobIdentity;
  body: Exclude<WorkshopBlobBody, Blob>;
  cacheControlMaxAge: number;
  signal?: AbortSignal;
}>;

/**
 * Idempotently creates and streams back one already hostile-reader-verified
 * artifact. Exact hash/length equality carries that admission through readback;
 * it needs neither a second archive buffer nor another content parse. The stable
 * provider URL is retained only as server-side object metadata; no delegation
 * or presigned read capability is created by publication. The body is shared
 * with the store without a copy and must not change until this settles.
 */
export async function putImmutablePrivatePublicationObject(
  input: PutImmutablePrivatePublicationObjectInput,
): Promise<VerifiedPublicationPrivateBlob> {
  requireIdentity(input.identity);
  if (input.identity.url !== undefined || input.identity.downloadUrl !== undefined) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const bytes = bodyBytes(input.body);
  if (
    bytes.byteLength !== input.identity.byteLength
    || sha256(bytes) !== input.identity.sha256
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }

  let existing = await input.store.head(input.identity.pathname, { signal: input.signal });
  let writeFailure: unknown;
  if (existing === null) {
    try {
      const written = await input.store.put({
        pathname: input.identity.pathname,
        // Artifacts can reach the archive budget, so the write shares these bytes;
        // the body contract below makes changing them while pending a caller error.
        body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        contentType: input.identity.contentType,
        cacheControlMaxAge: input.cacheControlMaxAge,
        maximumSizeInBytes: input.identity.byteLength,
        waitForCompletion: true,
        signal: input.signal,
      });
      if (
        written.pathname !== input.identity.pathname
        || written.contentType !== input.identity.contentType
        || !isCanonicalWorkshopPrivateObjectUrl(written.url, input.identity.pathname)
      ) {
        throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
      }
    } catch (error) {
      writeFailure = error;
    }
    existing = await input.store.head(input.identity.pathname, { signal: input.signal });
    if (existing === null && writeFailure !== undefined) {
      throw new Error('Private publication Blob write failed before the object became visible', {
        cause: writeFailure,
      });
    }
    if (existing === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  }
  if (
    !metadataMatches(existing, input.identity)
    || !isCanonicalWorkshopPrivateObjectUrl(existing.url, input.identity.pathname)
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT', {
      cause: writeFailure,
    });
  }

  const verified = await input.store.get(input.identity.pathname, { signal: input.signal, bodyTimeoutMs: 45_000 });
  if (verified === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  if (
    !metadataMatches(verified.metadata, input.identity)
    || verified.metadata.etag !== existing.etag
    || !isCanonicalWorkshopPrivateObjectUrl(
      verified.metadata.url,
      input.identity.pathname,
    )
  ) {
    await verified.stream.cancel();
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  await verifyPublicationObjectStream(verified.stream, input.identity);
  return Object.freeze({
    metadata: verified.metadata,
    destination: Object.freeze({
      pathname: input.identity.pathname,
      url: verified.metadata.url,
      etag: verified.metadata.etag,
      contentType: input.identity.contentType,
      byteLength: input.identity.byteLength,
    }),
  });
}

type DeleteVerifiedPublicationObjectResult = Readonly<{
  changed: boolean;
}>;

/** Conditionally deletes only bytes that still match the cleanup ledger. */
export async function deleteVerifiedPublicationObject(input: Readonly<{
  store: WorkshopBlobStorePort;
  identity: PublicationBlobIdentity;
  signal?: AbortSignal;
}>): Promise<DeleteVerifiedPublicationObjectResult> {
  requireIdentity(input.identity);
  const head = await input.store.head(input.identity.pathname, { signal: input.signal });
  if (head === null) return Object.freeze({ changed: false });
  if (!metadataMatches(head, input.identity)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const verified = await readAndVerify(input.store, {
    ...input.identity,
    etag: head.etag,
  }, input.signal);
  try {
    await input.store.delete(input.identity.pathname, {
      signal: input.signal,
      ifMatch: verified.metadata.etag,
    });
  } catch (error) {
    if (error instanceof WorkshopBlobPreconditionFailedError) {
      throw new PublicationObjectStorageError('OBJECT_DELETE_RACE', { cause: error });
    }
    throw error;
  }
  if (await input.store.head(input.identity.pathname, { signal: input.signal }) !== null) {
    throw new PublicationObjectStorageError('OBJECT_DELETE_UNCONFIRMED');
  }
  return Object.freeze({ changed: true });
}
