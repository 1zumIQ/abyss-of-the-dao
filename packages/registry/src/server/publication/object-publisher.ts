import { openingDirectorySchemaV1 } from '@daoyuan/domain/opening/directory';
import 'server-only';

import {
  PublicationObjectStorageError,
  verifyPublicationObjectStream,
} from '@daoyuan/publication/server/object-storage';

import {
  registryReleaseDocumentPathnameSchemaV1,
  assertReleaseDocumentMatchesIndexReleaseV1,
  type VerifiedRegistryIndex,
  encodeRegistryCanonicalJson,
  type RegistryCanonicalIdentity,
  type RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import { registryIndexPathnameV1, registryIndexPathnameSchemaV1 } from '@daoyuan/domain/registry/authority';
import { verifyOpeningDirectoryCanonicalBytes, openingDirectoryLocator, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import {
  isCanonicalWorkshopPublicUrlPair,
} from '@daoyuan/domain/assets/object-url';
import {
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobRead,
  type WorkshopBlobStorePort,
  type WorkshopPublicBlobWrite,
} from '@daoyuan/blob/workshop';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { isProjectedReleaseDocument, type ProjectedReleaseDocument } from './projected-document';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

export const REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS = 31_536_000;
export const REGISTRY_CANONICAL_JSON_CONTENT_TYPE = 'application/json' as const;

type RegistryPublishedObjectKind = 'index' | 'release-document' | 'opening-directory';

type RegistryImmutableObjectPublicationFailure =
  | 'invalid-canonical-input'
  | 'unauthenticated-pathname'
  | 'provider-write-invalid'
  | 'readback-missing'
  | 'readback-metadata-invalid'
  | 'readback-content-invalid';

/** Safe for persistence and logs: no pathname, source value, or provider body is embedded. */
export class RegistryImmutableObjectPublicationError extends Error {
  readonly _tag = 'RegistryImmutableObjectPublicationError';
  readonly code = 'REGISTRY_IMMUTABLE_OBJECT_PUBLICATION_FAILED' as const;

  constructor(readonly reason: RegistryImmutableObjectPublicationFailure, options?: ErrorOptions) {
    super(`Registry immutable object publication failed: ${reason}`, options);
    this.name = 'RegistryImmutableObjectPublicationError';
  }
}

type RegistryImmutableObjectDestinationV1 = Readonly<{
  pathname: ServerOwnedBlobPathname;
  url: string;
  downloadUrl: string;
  etag: string;
  contentType: typeof REGISTRY_CANONICAL_JSON_CONTENT_TYPE;
  byteLength: number;
  cacheControl: string;
}>;

type PublishedRegistryImmutableObjectV1 = Readonly<{
  kind: RegistryPublishedObjectKind;
  disposition: 'created' | 'replayed';
  identity: Readonly<{
    sha256: string;
    byteLength: number;
  }>;
  destination: RegistryImmutableObjectDestinationV1;
}>;

type PublishRegistryIndexObjectV1Input = Readonly<{
  store: WorkshopBlobStorePort<'public'>;
  pathname: ServerOwnedBlobPathname;
  verifiedIndex: VerifiedRegistryIndex;
  signal?: AbortSignal;
}>;

type PublishReleaseDocumentObjectV1Input = Readonly<{
  store: WorkshopBlobStorePort<'public'>;
  pathname: ServerOwnedBlobPathname;
  /** Sealed by the projector in this invocation; only that exact value is accepted. */
  verifiedDocument: ProjectedReleaseDocument;
  /** The exact package projection from the pinned Index being published. */
  indexPackage: RegistryAvailablePackageV6;
  releaseVersion: string;
  signal?: AbortSignal;
}>;

type PreparedRegistryObjectV1 = Readonly<{
  kind: RegistryPublishedObjectKind;
  pathname: ServerOwnedBlobPathname;
  identity: RegistryCanonicalIdentity;
}>;

function fail(reason: RegistryImmutableObjectPublicationFailure, cause?: unknown): never {
  throw new RegistryImmutableObjectPublicationError(reason, { cause });
}

function prepareRegistryIndex(
  input: PublishRegistryIndexObjectV1Input,
): PreparedRegistryObjectV1 {
  try {
    // The verifier owns immutable bytes/current in this realm. Blob readback
    // remains a separate untrusted boundary and is always verified below.
    const verified = input.verifiedIndex;

    const pathname = registryIndexPathnameSchemaV1.parse(input.pathname);
    if (pathname !== registryIndexPathnameV1(verified.identity.sha256)) {
      return fail('unauthenticated-pathname');
    }
    const authenticatedPathname = pathname as ServerOwnedBlobPathname;
    return Object.freeze({
      kind: 'index',
      pathname: authenticatedPathname,
      identity: verified.identity,
    });
  } catch (error) {
    if (error instanceof RegistryImmutableObjectPublicationError) throw error;
    return fail('invalid-canonical-input', error);
  }
}

function prepareReleaseDocument(
  input: PublishReleaseDocumentObjectV1Input,
): PreparedRegistryObjectV1 {
  try {
    const projected = input.verifiedDocument;
    // The projector sealed this frozen wire with the canonical bytes and
    // identity it encoded, so neither is parsed, encoded or hashed again.
    // A copy or a forged value is not that result and is refused.
    if (!isProjectedReleaseDocument(projected)) return fail('invalid-canonical-input');

    const linkage = assertReleaseDocumentMatchesIndexReleaseV1(
      input.indexPackage,
      input.releaseVersion,
      projected.wire,
    );
    // Provider readback proves equality with these bytes by streaming their
    // length and SHA-256; it does not reparse the complete document.
    if (linkage.release.releaseDocument.sha256 !== projected.identity.sha256
      || linkage.release.releaseDocument.byteLength !== projected.identity.byteLength) {
      return fail('invalid-canonical-input');
    }
    const pathname = registryReleaseDocumentPathnameSchemaV1.parse(input.pathname);
    if (pathname !== linkage.release.releaseDocument.pathname) {
      return fail('unauthenticated-pathname');
    }
    const authenticatedPathname = pathname as ServerOwnedBlobPathname;
    return Object.freeze({
      kind: 'release-document',
      pathname: authenticatedPathname,
      identity: projected.identity,
    });
  } catch (error) {
    if (error instanceof RegistryImmutableObjectPublicationError) throw error;
    return fail('invalid-canonical-input', error);
  }
}

function writeMatches(
  write: WorkshopPublicBlobWrite,
  pathname: ServerOwnedBlobPathname,
): boolean {
  return write.pathname === pathname
    && write.contentType === REGISTRY_CANONICAL_JSON_CONTENT_TYPE
    && typeof write.etag === 'string'
    && write.etag.length > 0
    && isCanonicalWorkshopPublicUrlPair(write.url, write.downloadUrl, pathname);
}

function cacheControlMatches(cacheControl: string): boolean {
  return cacheControl === (
    `public, max-age=${REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS}`
  );
}

function sameUrl(left: string, right: string): boolean {
  try {
    return new URL(left).href === new URL(right).href;
  } catch {
    return false;
  }
}

function metadataMatches(
  metadata: WorkshopBlobMetadata<'public'>,
  prepared: PreparedRegistryObjectV1,
  written: WorkshopPublicBlobWrite | undefined,
): boolean {
  const { pathname, identity } = prepared;
  return metadata.pathname === pathname
    && metadata.contentType === REGISTRY_CANONICAL_JSON_CONTENT_TYPE
    && metadata.size === identity.byteLength
    && cacheControlMatches(metadata.cacheControl)
    && typeof metadata.contentDisposition === 'string'
    && metadata.contentDisposition.length > 0
    && typeof metadata.etag === 'string'
    && metadata.etag.length > 0
    && metadata.uploadedAt instanceof Date
    && Number.isFinite(metadata.uploadedAt.getTime())
    && isCanonicalWorkshopPublicUrlPair(metadata.url, metadata.downloadUrl, pathname)
    && (
      written === undefined
      || (
        sameUrl(metadata.url, written.url)
        && sameUrl(metadata.downloadUrl, written.downloadUrl)
        && metadata.etag === written.etag
        && metadata.contentDisposition === written.contentDisposition
      )
    );
}

function cancelQuietly(stream: ReadableStream<Uint8Array>): Effect.Effect<void> {
  // The stable publication failure remains authoritative if cleanup also fails.
  return Effect.ignore(portStep(() => stream.cancel()));
}

const verifyReadback = Effect.fn('registry.publication.verify-readback')(function* (
  object: WorkshopBlobRead<'public'>,
  prepared: PreparedRegistryObjectV1,
  written: WorkshopPublicBlobWrite | undefined,
): Effect.fn.Return<RegistryImmutableObjectDestinationV1, unknown> {
  if (!metadataMatches(object.metadata, prepared, written)) {
    yield* cancelQuietly(object.stream);
    return fail('readback-metadata-invalid');
  }

  // Admission already enforces the lineage cap. Readback is bounded by the
  // exact admitted length, which is at least as strict as that cap.
  yield* verifyPublicationObjectStream(object.stream, prepared.identity).pipe(
    Effect.catchDefect(Effect.fail),
    // Only a read that proves other bytes or another length is an integrity
    // failure. An interrupted transfer proves nothing about the object, so it
    // keeps its own (retryable) classification and a later exact read can pass.
    Effect.mapError((error) => (
      error instanceof PublicationObjectStorageError
      && error.code === 'OBJECT_IDENTITY_CONFLICT'
    ) ? new RegistryImmutableObjectPublicationError('readback-content-invalid', { cause: error }) : error),
  );

  return Object.freeze({
    pathname: prepared.pathname,
    url: object.metadata.url,
    downloadUrl: object.metadata.downloadUrl,
    etag: object.metadata.etag,
    contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
    byteLength: prepared.identity.byteLength,
    cacheControl: object.metadata.cacheControl,
  });
});

const publishPreparedObject = Effect.fn('registry.publication.publish-prepared-object')(function* (
  store: WorkshopBlobStorePort<'public'>,
  prepared: PreparedRegistryObjectV1,
  signal: AbortSignal | undefined,
): Effect.fn.Return<PublishedRegistryImmutableObjectV1, unknown> {
  const put = yield* Effect.result(portStep(() => {
    // identity.bytes already returns an owned copy. Share its backing buffer
    // with the upload body rather than copying that entire document again.
    const bytes = prepared.identity.bytes;
    return store.put({
      pathname: prepared.pathname,
      body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
      cacheControlMaxAge: REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
      maximumSizeInBytes: prepared.identity.byteLength,
      waitForCompletion: true,
      signal,
    });
  }));
  // A failed or uncertain PUT may still have stored the object: the readback decides.
  const written = Result.isSuccess(put) ? put.success : undefined;
  const putFailure = Result.isSuccess(put) ? undefined : put.failure instanceof Error
    ? put.failure
    : new Error('Registry immutable Blob write failed', { cause: put.failure });

  if (written !== undefined && !writeMatches(written, prepared.pathname)) {
    return fail('provider-write-invalid');
  }

  // Both a successful PUT and an uncertain/overwriting PUT use one fresh GET.
  // A missing object preserves the original PUT error on the recovery path.
  const object = yield* awaitPort(store.get(prepared.pathname, { signal, bodyTimeoutMs: 45_000 }));
  if (object === null) {
    // The provider's own failure, which a retry may settle: it stays declared, not a defect.
    if (putFailure !== undefined) return yield* Effect.fail(putFailure);
    return fail('readback-missing');
  }
  const destination = yield* verifyReadback(object, prepared, written);
  return Object.freeze({
    kind: prepared.kind,
    disposition: putFailure === undefined ? 'created' : 'replayed',
    identity: Object.freeze({
      sha256: prepared.identity.sha256,
      byteLength: prepared.identity.byteLength,
    }),
    destination,
  });
});

/** Writes the exact uncompressed, canonical, hash-addressed Registry Index. */
export const publishRegistryIndexObjectV1 = Effect.fn('registry.publication.publish-registry-index-object-v1')(function* (
  input: PublishRegistryIndexObjectV1Input,
): Effect.fn.Return<PublishedRegistryImmutableObjectV1, unknown> {
  const prepared = prepareRegistryIndex(input);
  return yield* publishPreparedObject(input.store, prepared, input.signal);
});

/**
 * Writes one canonical ReleaseDocument only after the pinned Index authenticates
 * both its pathname and full duplicated release semantics.
 */
export const publishReleaseDocumentObjectV1 = Effect.fn('registry.publication.publish-release-document-object-v1')(function* (
  input: PublishReleaseDocumentObjectV1Input,
): Effect.fn.Return<PublishedRegistryImmutableObjectV1, unknown> {
  const prepared = prepareReleaseDocument(input);
  return yield* publishPreparedObject(input.store, prepared, input.signal);
});

/** The directory is written and read back before its locator enters the sealed Index. */
export const publishOpeningDirectoryObjectV1 = Effect.fn('registry.publication.publish-opening-directory-object-v1')(function* (input: Readonly<{
  store: WorkshopBlobStorePort<'public'>; pathname: ServerOwnedBlobPathname; verifiedDirectory: VerifiedOpeningDirectoryV1; signal?: AbortSignal;
}>): Effect.fn.Return<PublishedRegistryImmutableObjectV1, unknown> {
  const verified = yield* awaitPort(verifyOpeningDirectoryCanonicalBytes(input.verifiedDirectory.identity.bytes, input.verifiedDirectory.identity));
  if (openingDirectoryLocator(verified).pathname !== input.pathname) return fail('unauthenticated-pathname');
  if (encodeRegistryCanonicalJson(openingDirectorySchemaV1, input.verifiedDirectory.wire).canonicalJson !== verified.identity.canonicalJson) return fail('invalid-canonical-input');
  return yield* publishPreparedObject(input.store, { kind: 'opening-directory', pathname: input.pathname, identity: verified.identity }, input.signal);
});
