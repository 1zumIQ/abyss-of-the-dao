import { openingDirectorySchemaV1 } from '@daoyuan/domain/opening/directory';
import 'server-only';

import { createHash } from 'node:crypto';
import { verifyPublicationObjectStream } from '@daoyuan/publication/server/object-storage';

import {
  registryIndexPathnameSchemaV1,
  registryReleaseDocumentPathnameSchemaV1,
  assertReleaseDocumentMatchesIndexReleaseV1,
  type VerifiedRegistryIndex,
  encodeRegistryCanonicalJson,
  type RegistryCanonicalIdentity,
  type VerifiedRegistryCanonicalWireBytes,
  type RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import { registryIndexPathnameV1 } from '@daoyuan/domain/registry/authority';
import { verifyOpeningDirectoryCanonicalBytes, openingDirectoryLocator, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import {
  releaseDocumentPersistedWireSchema,
  type ReleaseDocumentPersistedWire,
} from '@daoyuan/domain/registry/release-document';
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
import { encodeProjectedReleaseDocument } from './projected-document';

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
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<ReleaseDocumentPersistedWire>;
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

function canonicalIdentityMatches(
  expected: Readonly<{ identity: RegistryCanonicalIdentity }>,
  actual: Readonly<{ identity: RegistryCanonicalIdentity }>,
): boolean {
  return expected.identity.sha256 === actual.identity.sha256
    && expected.identity.byteLength === actual.identity.byteLength;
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
    const supplied = input.verifiedDocument;
    const projected = encodeProjectedReleaseDocument(releaseDocumentPersistedWireSchema.parse(supplied.wire));
    const suppliedBytes = supplied.identity.bytes;
    if (
      !canonicalIdentityMatches(supplied, projected)
      || suppliedBytes.byteLength !== projected.identity.byteLength
      || createHash('sha256').update(suppliedBytes).digest('hex') !== projected.identity.sha256
    ) {
      return fail('invalid-canonical-input');
    }

    const linkage = assertReleaseDocumentMatchesIndexReleaseV1(
      input.indexPackage,
      input.releaseVersion,
      projected.wire,
    );
    // Re-encoding the strict wire and checking both identities proves its byte
    // closure without retaining a second JSON.parse of every large entry.
    // Provider readback proves equality with these validated bytes by streaming
    // their length and SHA-256; it does not reparse the complete document.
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

async function cancelQuietly(stream: ReadableStream<Uint8Array>): Promise<void> {
  try {
    await stream.cancel();
  } catch {
    // The stable publication failure remains authoritative if cleanup also fails.
  }
}

async function verifyReadback(
  object: WorkshopBlobRead<'public'>,
  prepared: PreparedRegistryObjectV1,
  written: WorkshopPublicBlobWrite | undefined,
): Promise<RegistryImmutableObjectDestinationV1> {
  if (!metadataMatches(object.metadata, prepared, written)) {
    await cancelQuietly(object.stream);
    return fail('readback-metadata-invalid');
  }

  try {
    // Admission already enforces the lineage cap. Readback is bounded by the
    // exact admitted length, which is at least as strict as that cap.
    await verifyPublicationObjectStream(object.stream, prepared.identity);
  } catch (error) {
    return fail('readback-content-invalid', error);
  }

  return Object.freeze({
    pathname: prepared.pathname,
    url: object.metadata.url,
    downloadUrl: object.metadata.downloadUrl,
    etag: object.metadata.etag,
    contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
    byteLength: prepared.identity.byteLength,
    cacheControl: object.metadata.cacheControl,
  });
}

async function publishPreparedObject(
  store: WorkshopBlobStorePort<'public'>,
  prepared: PreparedRegistryObjectV1,
  signal: AbortSignal | undefined,
): Promise<PublishedRegistryImmutableObjectV1> {
  let written: WorkshopPublicBlobWrite | undefined;
  let putFailure: Error | undefined;
  try {
    // identity.bytes already returns an owned copy. Share its backing buffer
    // with the upload body rather than copying that entire document again.
    const bytes = prepared.identity.bytes;
    written = await store.put({
      pathname: prepared.pathname,
      body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
      cacheControlMaxAge: REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
      maximumSizeInBytes: prepared.identity.byteLength,
      waitForCompletion: true,
      signal,
    });
  } catch (error) {
    putFailure = error instanceof Error
      ? error
      : new Error('Registry immutable Blob write failed', { cause: error });
  }

  if (written !== undefined && !writeMatches(written, prepared.pathname)) {
    return fail('provider-write-invalid');
  }

  // Both a successful PUT and an uncertain/overwriting PUT use one fresh GET.
  // A missing object preserves the original PUT error on the recovery path.
  const object = await store.get(prepared.pathname, { signal, bodyTimeoutMs: 45_000 });
  if (object === null) {
    if (putFailure !== undefined) throw putFailure;
    return fail('readback-missing');
  }
  const destination = await verifyReadback(object, prepared, written);
  return Object.freeze({
    kind: prepared.kind,
    disposition: putFailure === undefined ? 'created' : 'replayed',
    identity: Object.freeze({
      sha256: prepared.identity.sha256,
      byteLength: prepared.identity.byteLength,
    }),
    destination,
  });
}

/** Writes the exact uncompressed, canonical, hash-addressed Registry Index. */
export async function publishRegistryIndexObjectV1(
  input: PublishRegistryIndexObjectV1Input,
): Promise<PublishedRegistryImmutableObjectV1> {
  const prepared = prepareRegistryIndex(input);
  return publishPreparedObject(input.store, prepared, input.signal);
}

/**
 * Writes one canonical ReleaseDocument only after the pinned Index authenticates
 * both its pathname and full duplicated release semantics.
 */
export async function publishReleaseDocumentObjectV1(
  input: PublishReleaseDocumentObjectV1Input,
): Promise<PublishedRegistryImmutableObjectV1> {
  const prepared = prepareReleaseDocument(input);
  return publishPreparedObject(input.store, prepared, input.signal);
}

/** The directory is written and read back before its locator enters the sealed Index. */
export async function publishOpeningDirectoryObjectV1(input: Readonly<{
  store: WorkshopBlobStorePort<'public'>; pathname: ServerOwnedBlobPathname; verifiedDirectory: VerifiedOpeningDirectoryV1; signal?: AbortSignal;
}>): Promise<PublishedRegistryImmutableObjectV1> {
  const verified = await verifyOpeningDirectoryCanonicalBytes(input.verifiedDirectory.identity.bytes, input.verifiedDirectory.identity);
  if (openingDirectoryLocator(verified).pathname !== input.pathname) return fail('unauthenticated-pathname');
  if (encodeRegistryCanonicalJson(openingDirectorySchemaV1, input.verifiedDirectory.wire).canonicalJson !== verified.identity.canonicalJson) return fail('invalid-canonical-input');
  return publishPreparedObject(input.store, { kind: 'opening-directory', pathname: input.pathname, identity: verified.identity }, input.signal);
}
