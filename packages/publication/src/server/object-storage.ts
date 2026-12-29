import 'server-only';

import { createHash } from 'node:crypto';

import {
  isCanonicalWorkshopPrivateObjectUrl,
  isCanonicalWorkshopPublicUrlPair,
} from '@daoyuan/domain/assets/object-url';
import {
  readVerifiedWorkshopBlob,
  type ServerOwnedBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobAccess,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import type { PublicationResolvedAssetSource } from './persistence';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

/**
 * The identity a ledger, plan or cleanup item already decoded, or the digest
 * and length of bytes in hand. These operations verify provider metadata and
 * bytes against it; they do not re-validate its fields.
 */
type PublicationBlobContentIdentity = Readonly<{
  pathname: ServerOwnedBlobPathname;
  sha256: string;
  byteLength: number;
  contentType: string;
  etag?: string;
}>;

export type PublicationPublicBlobIdentity = PublicationBlobContentIdentity & Readonly<{
  /** The public release object's URL. */
  url: string;
  /** Canonically derived from `url` with only `download=1`. */
  downloadUrl: string;
}>;

/** A public release object names both URLs; a private source names neither. */
type PublicationBlobIdentity<Access extends WorkshopBlobAccess = WorkshopBlobAccess> =
  Access extends 'public' ? PublicationPublicBlobIdentity
    : PublicationBlobContentIdentity & Readonly<{ url?: undefined; downloadUrl?: undefined }>;

/** The bytes read from storage and the content digest verified against them. */
export type VerifiedPublicationBlob = Readonly<{
  bytes: Buffer;
  sha256: string;
}>;

type PublicationObjectStorageErrorCode =
  | 'OBJECT_NOT_FOUND'
  | 'OBJECT_IDENTITY_CONFLICT'
  | 'OBJECT_DELETE_RACE'
  | 'OBJECT_DELETE_UNCONFIRMED';

/** Which part of the stored object differs from its ledger. */
export type PublicationObjectMismatch =
  | 'pathname-mismatch'
  | 'content-type-mismatch'
  | 'byte-length-mismatch'
  | 'etag-mismatch'
  | 'url-mismatch'
  | 'digest-mismatch';

export class PublicationObjectStorageError extends Error {
  readonly _tag = 'PublicationObjectStorageError';
  readonly reason?: PublicationObjectMismatch;

  constructor(
    readonly code: PublicationObjectStorageErrorCode,
    options?: ErrorOptions & Readonly<{ reason?: PublicationObjectMismatch }>,
  ) {
    super({
      OBJECT_NOT_FOUND: 'Publication Blob object is unavailable',
      OBJECT_IDENTITY_CONFLICT: 'Publication Blob object identity conflicts with its ledger',
      OBJECT_DELETE_RACE: 'Publication Blob object changed before cleanup',
      OBJECT_DELETE_UNCONFIRMED: 'Publication Blob cleanup could not be confirmed',
    }[code], options);
    this.name = 'PublicationObjectStorageError';
    if (options?.reason !== undefined) this.reason = options.reason;
  }
}

function identityConflict(reason: PublicationObjectMismatch, cause?: unknown): PublicationObjectStorageError {
  return new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT', { reason, cause });
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Verifies an immutable object's exact bytes without retaining its body. */
export const verifyPublicationObjectStream = Effect.fn('publication.verify-publication-object-stream')(function* (
  stream: ReadableStream<Uint8Array>,
  identity: Readonly<{ sha256: string; byteLength: number }>,
): Effect.fn.Return<void, unknown> {
  const reader = stream.getReader();
  const hash = createHash('sha256');
  let length = 0;
  yield* Effect.gen(function* () {
    for (;;) {
      const { done, value } = yield* awaitPort(reader.read());
      if (done) break;
      length += value.byteLength;
      if (length > identity.byteLength) return yield* Effect.fail(identityConflict('byte-length-mismatch'));
      hash.update(value);
    }
    if (length !== identity.byteLength) return yield* Effect.fail(identityConflict('byte-length-mismatch'));
    if (hash.digest('hex') !== identity.sha256) return yield* Effect.fail(identityConflict('digest-mismatch'));
  }).pipe(
    // The read's own failure is the outcome; a cancel that also fails has nothing to add.
    Effect.onError(() => Effect.ignore(portStep(() => reader.cancel()))),
    Effect.ensuring(Effect.sync(() => reader.releaseLock())),
  );
});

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

function metadataMismatch(
  metadata: WorkshopBlobMetadata,
  identity: PublicationBlobIdentity,
): PublicationObjectMismatch | null {
  if (metadata.pathname !== identity.pathname) return 'pathname-mismatch';
  if (metadata.contentType !== identity.contentType) return 'content-type-mismatch';
  if (metadata.size !== identity.byteLength) return 'byte-length-mismatch';
  if (identity.etag !== undefined && metadata.etag !== identity.etag) return 'etag-mismatch';
  if (hasCompletePublicIdentity(identity) && (
    metadata.downloadUrl === undefined || !publicUrlMatches(metadata.url, metadata.downloadUrl, identity)
  )) return 'url-mismatch';
  return null;
}

/** What differs between a stored object and the identity it was written under; a private one keeps its canonical URL. */
export function storedObjectMismatch(
  metadata: WorkshopBlobMetadata,
  identity: PublicationBlobIdentity,
): PublicationObjectMismatch | null {
  return metadataMismatch(metadata, identity)
    ?? (hasCompletePublicIdentity(identity) || isCanonicalWorkshopPrivateObjectUrl(metadata.url, identity.pathname)
      ? null
      : 'url-mismatch');
}

/** Stops reading an object whose metadata already refused it; that refusal is the outcome, whatever the cancel does. */
function discardBody(stream: ReadableStream<Uint8Array>): Effect.Effect<void> {
  // A failed cancel leaves nothing of the caller's to release.
  return Effect.ignore(portStep(() => stream.cancel()));
}

/**
 * Reads the exact object version `identity` names, such as a frozen private or
 * inherited source, and verifies its metadata and bytes. The GET carries the
 * metadata a HEAD would, so one request proves both.
 */
export const readVerifiedPublicationSource = Effect.fn('publication.read-verified-publication-source')(function* (
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity & Readonly<{ etag: string }>,
  signal?: AbortSignal,
): Effect.fn.Return<VerifiedPublicationBlob, unknown> {
  const object = yield* awaitPort(store.get(identity.pathname, {
    signal,
    bodyTimeoutMs: 45_000,
  }));
  if (object === null) {
    return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_NOT_FOUND'));
  }
  const mismatch = metadataMismatch(object.metadata, identity);
  if (mismatch !== null) {
    yield* discardBody(object.stream);
    return yield* Effect.fail(identityConflict(mismatch));
  }
  const bytes = yield* readVerifiedWorkshopBlob(object, identity);
  if (bytes === null) return yield* Effect.fail(identityConflict('digest-mismatch'));
  return Object.freeze({ bytes, sha256: identity.sha256 });
});

/**
 * Planning bound both objects to one image identity. When the target
 * survived a lost ledger write, verify its bytes for the decoder and check
 * the frozen source version without transferring the same image twice.
 */
export const readPublicationImage = Effect.fn('publication.read-image')(function* (
  platform: WorkshopBlobPlatformPort,
  source: PublicationResolvedAssetSource,
  destination: PublicationPublicBlobIdentity,
) {
  const store = source.access === 'private' ? platform.privateStore : platform.publicStore;
  const frozen = {
    pathname: source.pathname,
    etag: source.etag,
    sha256: source.metadata.sha256,
    byteLength: source.metadata.byteLength,
    contentType: source.metadata.mimeType,
  };
  const found = yield* awaitPort(platform.publicStore.head(destination.pathname));
  if (!found) {
    const image = yield* readVerifiedPublicationSource(store, frozen);
    return { image, found };
  }
  const mismatch = storedObjectMismatch(found, destination);
  if (mismatch) return yield* Effect.fail(identityConflict(mismatch));
  const original = store === platform.publicStore && frozen.pathname === destination.pathname
    ? found
    : yield* awaitPort<WorkshopBlobMetadata | null>(store.head(frozen.pathname));
  if (!original) return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_NOT_FOUND'));
  const drift = metadataMismatch(original, frozen);
  if (drift) return yield* Effect.fail(identityConflict(drift));
  const image = yield* readVerifiedPublicationSource(platform.publicStore, { ...destination, etag: found.etag });
  return { image, found };
});

/** Check a stored version without allocating a second buffer for the body. */
export const verifyStoredPublicationObject = Effect.fn('publication.verify-stored-object')(function* (
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity & Readonly<{ etag: string }>,
  signal?: AbortSignal,
) {
  const readback = yield* awaitPort(store.get(identity.pathname, { signal, bodyTimeoutMs: 45_000 }));
  if (readback === null) return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_NOT_FOUND'));
  const mismatch = storedObjectMismatch(readback.metadata, identity);
  if (mismatch !== null) {
    yield* discardBody(readback.stream);
    return yield* Effect.fail(identityConflict(mismatch));
  }
  yield* verifyPublicationObjectStream(readback.stream, identity);
  return readback.metadata;
});

type ImmutableWrite<Access extends WorkshopBlobAccess> = Readonly<{
  store: WorkshopBlobStorePort<Access>;
  identity: PublicationBlobIdentity<Access>;
  body: Exclude<WorkshopBlobBody, Blob>;
  /** A preceding image read can already have established absence. PUT remains create-only. */
  head?: null;
}> & Pick<PutWorkshopBlobInput, 'cacheControlMaxAge' | 'signal'>;

function bodyBytes(body: WorkshopBlobBody): Uint8Array {
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Publication immutable writes require bounded in-memory bytes');
}

/**
 * An immutable PUT can lose its response, so only a GET of the exact object
 * establishes success: its ETag must be the one the PUT returned or, when an
 * object was already there or the response was lost, the one a HEAD found. The
 * caller keeps the input bytes stable until readback settles, so even a large
 * archive needs no second buffer.
 */
const writeAndVerify = Effect.fn('publication.write-and-verify')(function* <Access extends WorkshopBlobAccess>(
  { store, identity, body, signal, cacheControlMaxAge, head }: ImmutableWrite<Access>,
) {
  const bytes = bodyBytes(body);
  if (bytes.byteLength !== identity.byteLength) return yield* Effect.fail(identityConflict('byte-length-mismatch'));
  if (sha256(bytes) !== identity.sha256) return yield* Effect.fail(identityConflict('digest-mismatch'));
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { pathname, contentType, byteLength } = identity;
  const found = head === undefined ? yield* awaitPort(store.head(pathname, { signal })) : head;
  const write = found === null ? yield* Effect.result(Effect.gen(function* () {
    const written = yield* portStep(() => store.put({
      pathname,
      body: buffer,
      contentType,
      cacheControlMaxAge,
      maximumSizeInBytes: byteLength,
      waitForCompletion: true,
      signal,
    }));
    const urlMatches = hasCompletePublicIdentity(identity)
      ? 'downloadUrl' in written && publicUrlMatches(written.url, written.downloadUrl, identity)
      : isCanonicalWorkshopPrivateObjectUrl(written.url, pathname);
    if (written.pathname !== pathname) return yield* Effect.fail(identityConflict('pathname-mismatch'));
    if (written.contentType !== contentType) return yield* Effect.fail(identityConflict('content-type-mismatch'));
    if (!urlMatches) return yield* Effect.fail(identityConflict('url-mismatch'));
    return written.etag;
  })) : null;
  let storedEtag: string;
  if (write !== null && Result.isSuccess(write)) {
    storedEtag = write.success;
  } else {
    const writeFailure = write?.failure;
    const existing = found ?? (yield* awaitPort(store.head(pathname, { signal })));
    if (existing === null) {
      const message = store.access === 'private'
        ? 'Private publication Blob write failed before the object became visible'
        : 'Publication Blob write failed before the object became visible';
      // A lost write is the storage provider's failure, which a retry may
      // settle, so it stays declared rather than becoming a defect.
      return yield* Effect.fail(new Error(message, { cause: writeFailure }));
    }
    const existingMismatch = storedObjectMismatch(existing, identity);
    if (existingMismatch !== null) return yield* Effect.fail(identityConflict(existingMismatch, writeFailure));
    storedEtag = existing.etag;
  }
  const { url, etag } = yield* verifyStoredPublicationObject(store, { ...identity, etag: storedEtag }, signal);
  return { pathname, url, etag, contentType, byteLength };
});

/** Returns where the verified public object is stored, with its public download URL. */
export const putImmutablePublicationObject = Effect.fn('publication.put-immutable-publication-object')(function* (
  input: ImmutableWrite<'public'>,
) {
  return Object.freeze({
    ...yield* writeAndVerify(input),
    downloadUrl: input.identity.downloadUrl,
  });
});

/** Returns where the verified private object is stored, never a signed read capability. */
export const putImmutablePrivatePublicationObject = Effect.fn('publication.put-immutable-private-publication-object')(function* (
  input: ImmutableWrite<'private'>,
) {
  return Object.freeze(yield* writeAndVerify(input));
});

type DeleteVerifiedPublicationObjectResult = Readonly<{
  changed: boolean;
}>;

/** Conditionally deletes only bytes that still match the cleanup ledger. */
export const deleteVerifiedPublicationObject = Effect.fn('publication.delete-verified-publication-object')(function* (input: Readonly<{
  store: WorkshopBlobStorePort;
  identity: PublicationBlobIdentity;
  /** The exact version this delivery already hashed before freezing its destination. */
  verifiedEtag?: string;
  signal?: AbortSignal;
}>): Effect.fn.Return<DeleteVerifiedPublicationObjectResult, unknown> {
  const head = yield* awaitPort(input.store.head(input.identity.pathname, { signal: input.signal }));
  if (head === null) return Object.freeze({ changed: false });
  const mismatch = metadataMismatch(head, input.identity);
  if (mismatch !== null) return yield* Effect.fail(identityConflict(mismatch));
  if (head.etag !== input.verifiedEtag) {
    yield* verifyStoredPublicationObject(input.store, { ...input.identity, etag: head.etag }, input.signal);
  }
  yield* portStep(() => input.store.delete(input.identity.pathname, {
    signal: input.signal,
    ifMatch: head.etag,
  })).pipe(Effect.mapError((error) => error instanceof WorkshopBlobPreconditionFailedError
    ? new PublicationObjectStorageError('OBJECT_DELETE_RACE', { cause: error })
    : error));
  if ((yield* awaitPort(input.store.head(input.identity.pathname, { signal: input.signal }))) !== null) {
    return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_DELETE_UNCONFIRMED'));
  }
  return Object.freeze({ changed: true });
});
