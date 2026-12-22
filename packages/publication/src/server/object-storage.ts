import 'server-only';

import { createHash } from 'node:crypto';

import {
  isCanonicalWorkshopPrivateObjectUrl,
  isCanonicalWorkshopPublicUrlPair,
} from '@daoyuan/domain/assets/object-url';
import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobAccess,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';
import * as Effect from 'effect/Effect';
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

type VerifiedPublicationBlob = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata;
}>;

type PublicationObjectStorageErrorCode =
  | 'OBJECT_NOT_FOUND'
  | 'OBJECT_IDENTITY_CONFLICT'
  | 'OBJECT_DELETE_RACE'
  | 'OBJECT_DELETE_UNCONFIRMED';

export class PublicationObjectStorageError extends Error {
  readonly _tag = 'PublicationObjectStorageError';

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
      if (length > identity.byteLength) return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT'));
      hash.update(value);
    }
    if (length !== identity.byteLength || hash.digest('hex') !== identity.sha256) {
      return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT'));
    }
  }).pipe(
    Effect.catchDefect(Effect.fail),
    // The read's own failure is the outcome; a cancel that also fails has nothing to add.
    Effect.tapError(() => Effect.ignore(portStep(() => reader.cancel()))),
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

const readAndVerify = Effect.fn('publication.read-and-verify')(function* (
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity,
  signal?: AbortSignal,
): Effect.fn.Return<VerifiedPublicationBlob, unknown> {
  const object = yield* awaitPort(store.get(identity.pathname, {
    signal,
    bodyTimeoutMs: 45_000,
  }));
  if (object === null) {
    throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  }
  if (!metadataMatches(object.metadata, identity)) {
    yield* awaitPort(object.stream.cancel());
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const bytes = yield* awaitPort(readWorkshopBlobWithinLimit(object, identity.byteLength));
  if (bytes.byteLength !== identity.byteLength || sha256(bytes) !== identity.sha256) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return Object.freeze({ bytes, metadata: object.metadata });
});

/** Reads a frozen private/inherited source and verifies its complete identity. */
export const readVerifiedPublicationSource = Effect.fn('publication.read-verified-publication-source')(function* (
  store: WorkshopBlobStorePort,
  identity: PublicationBlobIdentity,
  signal?: AbortSignal,
): Effect.fn.Return<VerifiedPublicationBlob, unknown> {
  const head = yield* awaitPort(store.head(identity.pathname, { signal }));
  if (head === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  if (!metadataMatches(head, identity)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const verified = yield* readAndVerify(store, identity, signal);
  if (verified.metadata.etag !== head.etag) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return verified;
});

type ImmutableWrite<Access extends WorkshopBlobAccess> = Readonly<{
  store: WorkshopBlobStorePort<Access>;
  identity: PublicationBlobIdentity<Access>;
  body: Exclude<WorkshopBlobBody, Blob>;
}> & Pick<PutWorkshopBlobInput, 'cacheControlMaxAge' | 'signal'>;

function bodyBytes(body: WorkshopBlobBody): Uint8Array {
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Publication immutable writes require bounded in-memory bytes');
}

/**
 * An immutable PUT can lose its response. Only a fresh HEAD and GET of the
 * exact object can establish success. The caller keeps the input bytes stable
 * until readback settles, so even a large archive needs no second buffer.
 */
const writeAndVerify = Effect.fn('publication.write-and-verify')(function* <Access extends WorkshopBlobAccess>(
  { store, identity, body, signal, cacheControlMaxAge }: ImmutableWrite<Access>,
) {
  const bytes = bodyBytes(body);
  if (bytes.byteLength !== identity.byteLength || sha256(bytes) !== identity.sha256) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { pathname, contentType, byteLength } = identity;
  const matches = (metadata: WorkshopBlobMetadata) => metadataMatches(metadata, identity)
    && (hasCompletePublicIdentity(identity) || isCanonicalWorkshopPrivateObjectUrl(metadata.url, pathname));
  let existing = yield* awaitPort(store.head(pathname, { signal }));
  let writeFailure: unknown;
  if (existing === null) {
    yield* Effect.gen(function* () {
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
      if (written.pathname !== pathname || written.contentType !== contentType || !urlMatches) {
        return yield* Effect.fail(new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT'));
      }
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => Effect.sync(() => { writeFailure = error; })),
    );
    existing = yield* awaitPort(store.head(pathname, { signal }));
    if (existing === null && writeFailure !== undefined) {
      const message = store.access === 'private'
        ? 'Private publication Blob write failed before the object became visible'
        : 'Publication Blob write failed before the object became visible';
      // A lost write is the storage provider's failure, which a retry may
      // settle, so it stays declared rather than becoming a defect.
      return yield* Effect.fail(new Error(message, { cause: writeFailure }));
    }
    if (existing === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  }
  if (!matches(existing)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT', { cause: writeFailure });
  }
  const readback = yield* awaitPort(store.get(pathname, { signal, bodyTimeoutMs: 45_000 }));
  if (readback === null) throw new PublicationObjectStorageError('OBJECT_NOT_FOUND');
  if (!matches(readback.metadata) || readback.metadata.etag !== existing.etag) {
    yield* awaitPort(readback.stream.cancel());
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  yield* verifyPublicationObjectStream(readback.stream, identity);
  const { url, etag } = readback.metadata;
  return {
    bytes: buffer,
    metadata: readback.metadata,
    destination: { pathname, url, etag, contentType, byteLength },
  };
});

/** Public objects retain the bytes and the verified public download URL. */
export const putImmutablePublicationObject = Effect.fn('publication.put-immutable-publication-object')(function* (
  input: ImmutableWrite<'public'>,
) {
  const { bytes, metadata, destination } = yield* writeAndVerify(input);
  return Object.freeze({
    bytes,
    metadata,
    destination: Object.freeze({ ...destination, downloadUrl: input.identity.downloadUrl }),
  });
});

/** A private artifact retains only server metadata, never bytes or a signed read capability. */
export const putImmutablePrivatePublicationObject = Effect.fn('publication.put-immutable-private-publication-object')(function* (
  input: ImmutableWrite<'private'>,
) {
  const { metadata, destination } = yield* writeAndVerify(input);
  return Object.freeze({ metadata, destination: Object.freeze(destination) });
});

type DeleteVerifiedPublicationObjectResult = Readonly<{
  changed: boolean;
}>;

/** Conditionally deletes only bytes that still match the cleanup ledger. */
export const deleteVerifiedPublicationObject = Effect.fn('publication.delete-verified-publication-object')(function* (input: Readonly<{
  store: WorkshopBlobStorePort;
  identity: PublicationBlobIdentity;
  signal?: AbortSignal;
}>): Effect.fn.Return<DeleteVerifiedPublicationObjectResult, unknown> {
  const head = yield* awaitPort(input.store.head(input.identity.pathname, { signal: input.signal }));
  if (head === null) return Object.freeze({ changed: false });
  if (!metadataMatches(head, input.identity)) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  const verified = yield* readAndVerify(input.store, {
    ...input.identity,
    etag: head.etag,
  }, input.signal);
  yield* portStep(() => input.store.delete(input.identity.pathname, {
    signal: input.signal,
    ifMatch: verified.metadata.etag,
  })).pipe(Effect.mapError((error) => error instanceof WorkshopBlobPreconditionFailedError
    ? new PublicationObjectStorageError('OBJECT_DELETE_RACE', { cause: error })
    : error));
  if ((yield* awaitPort(input.store.head(input.identity.pathname, { signal: input.signal }))) !== null) {
    throw new PublicationObjectStorageError('OBJECT_DELETE_UNCONFIRMED');
  }
  return Object.freeze({ changed: true });
});
