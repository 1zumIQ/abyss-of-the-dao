import 'server-only';

import { createHash } from 'node:crypto';

import {
  BlobPreconditionFailedError,
  getDownloadUrl,
} from '@vercel/blob';

import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
} from '@/platform/blob';

export type PublicationBlobIdentity = Readonly<{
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

export type PublicationPublicBlobDestination = Readonly<{
  pathname: ServerOwnedBlobPathname;
  url: string;
  downloadUrl: string;
  etag: string;
  contentType: string;
  byteLength: number;
}>;

export type PublicationPrivateBlobDestination = Readonly<{
  pathname: ServerOwnedBlobPathname;
  /** Stable provider object metadata; never a signed read capability. */
  url: string;
  etag: string;
  contentType: string;
  byteLength: number;
}>;

export type VerifiedPublicationBlob = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata;
}>;

export type VerifiedPublicationPublicBlob = VerifiedPublicationBlob & Readonly<{
  destination: PublicationPublicBlobDestination;
}>;

export type VerifiedPublicationPrivateBlob = VerifiedPublicationBlob & Readonly<{
  destination: PublicationPrivateBlobDestination;
}>;

export type PublicationObjectStorageErrorCode =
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
  try {
    const parsed = new URL(url);
    const parsedDownload = new URL(downloadUrl);
    return url === identity.url
      && downloadUrl === identity.downloadUrl
      && parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname === `/${identity.pathname}`
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.toString() === url
      && parsedDownload.toString() === downloadUrl
      && getDownloadUrl(url) === downloadUrl;
  } catch {
    return false;
  }
}

function privateObjectUrlMatches(url: string, pathname: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname === `/${pathname}`
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.toString() === url;
  } catch {
    return false;
  }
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

export type PutImmutablePublicationObjectInput = Readonly<{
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
        body: Buffer.from(bytes),
        contentType: input.identity.contentType,
        cacheControlMaxAge: input.cacheControlMaxAge,
        maximumSizeInBytes: input.identity.byteLength,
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

  const verified = await readAndVerify(input.store, input.identity, input.signal);
  if (verified.metadata.etag !== existing.etag) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  await input.validate?.(verified.bytes, verified.metadata);
  return Object.freeze({
    ...verified,
    destination: Object.freeze({
      pathname: input.identity.pathname,
      url: input.identity.url,
      downloadUrl: input.identity.downloadUrl,
      etag: verified.metadata.etag,
      contentType: input.identity.contentType,
      byteLength: input.identity.byteLength,
    }),
  });
}

export type PutImmutablePrivatePublicationObjectInput = Readonly<{
  store: WorkshopBlobStorePort<'private'>;
  identity: PublicationBlobIdentity;
  body: Exclude<WorkshopBlobBody, Blob>;
  cacheControlMaxAge: number;
  signal?: AbortSignal;
  validate?: (
    bytes: Uint8Array,
    metadata: WorkshopBlobMetadata<'private'>,
  ) => void | Promise<void>;
}>;

/**
 * Idempotently creates and fully reads back one private artifact. The stable
 * provider URL is retained only as server-side object metadata; no delegation
 * or presigned read capability is created by publication.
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
        body: Buffer.from(bytes),
        contentType: input.identity.contentType,
        cacheControlMaxAge: input.cacheControlMaxAge,
        maximumSizeInBytes: input.identity.byteLength,
        signal: input.signal,
      });
      if (
        written.pathname !== input.identity.pathname
        || written.contentType !== input.identity.contentType
        || !privateObjectUrlMatches(written.url, input.identity.pathname)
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
    || !privateObjectUrlMatches(existing.url, input.identity.pathname)
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT', {
      cause: writeFailure,
    });
  }

  const verified = await readAndVerify(input.store, input.identity, input.signal);
  if (
    verified.metadata.etag !== existing.etag
    || !privateObjectUrlMatches(verified.metadata.url, input.identity.pathname)
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  await input.validate?.(
    verified.bytes,
    verified.metadata as WorkshopBlobMetadata<'private'>,
  );
  return Object.freeze({
    ...verified,
    destination: Object.freeze({
      pathname: input.identity.pathname,
      url: verified.metadata.url,
      etag: verified.metadata.etag,
      contentType: input.identity.contentType,
      byteLength: input.identity.byteLength,
    }),
  });
}

export type DeleteVerifiedPublicationObjectResult = Readonly<{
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
    if (error instanceof BlobPreconditionFailedError) {
      throw new PublicationObjectStorageError('OBJECT_DELETE_RACE', { cause: error });
    }
    throw error;
  }
  if (await input.store.head(input.identity.pathname, { signal: input.signal }) !== null) {
    throw new PublicationObjectStorageError('OBJECT_DELETE_UNCONFIRMED');
  }
  return Object.freeze({ changed: true });
}
