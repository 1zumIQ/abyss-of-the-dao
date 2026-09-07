import { openingDirectorySchemaV1 } from '@daoyuan/catalog/opening/directory';
import 'server-only';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  verifyOpeningDirectoryCanonicalBytes,
  openingDirectoryLocator,
  type VerifiedOpeningDirectoryV1,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  assertReleaseDocumentMatchesIndexReleaseV1,
  encodeRegistryCanonicalJson,
  registryIndexPathnameSchemaV1,
  registryIndexCurrentSchema,
  registryReleaseDocumentPathnameSchemaV1,
  releaseDocumentPersistedWireSchema,
  verifyRegistryIndexCanonicalBytes,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  type RegistryCanonicalIdentity,
  type RegistryAvailablePackageV2,
  type ReleaseDocument,
  type ReleaseDocumentPersistedWire,
  type VerifiedRegistryCanonicalWireBytes,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';
import {
  isCanonicalWorkshopPublicUrlPair,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobStorePort,
  type WorkshopPublicBlobWrite,
} from '@/platform/blob';

export const REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS = 31_536_000;
export const REGISTRY_CANONICAL_JSON_CONTENT_TYPE = 'application/json' as const;

type RegistryPublishedObjectKind = 'index' | 'release-document' | 'opening-directory';

export type RegistryImmutableObjectPublicationFailure =
  | 'invalid-canonical-input'
  | 'unauthenticated-pathname'
  | 'provider-write-invalid'
  | 'readback-missing'
  | 'readback-metadata-invalid'
  | 'readback-content-invalid';

/** Safe for persistence and logs: no pathname, source value, or provider body is embedded. */
export class RegistryImmutableObjectPublicationError extends Error {
  readonly code = 'REGISTRY_IMMUTABLE_OBJECT_PUBLICATION_FAILED' as const;

  constructor(readonly reason: RegistryImmutableObjectPublicationFailure) {
    super(`Registry immutable object publication failed: ${reason}`);
    this.name = 'RegistryImmutableObjectPublicationError';
  }
}

export type RegistryImmutableObjectDestinationV1 = Readonly<{
  pathname: ServerOwnedBlobPathname;
  url: string;
  downloadUrl: string;
  etag: string;
  contentType: typeof REGISTRY_CANONICAL_JSON_CONTENT_TYPE;
  byteLength: number;
  cacheControl: string;
}>;

export type PublishedRegistryImmutableObjectV1 = Readonly<{
  kind: RegistryPublishedObjectKind;
  disposition: 'created' | 'replayed';
  identity: Readonly<{
    sha256: string;
    byteLength: number;
  }>;
  destination: RegistryImmutableObjectDestinationV1;
}>;

export type PublishRegistryIndexObjectV1Input = Readonly<{
  store: WorkshopBlobStorePort<'public'>;
  pathname: ServerOwnedBlobPathname;
  verifiedIndex: VerifiedRegistryIndex;
  signal?: AbortSignal;
}>;

export type PublishReleaseDocumentObjectV1Input = Readonly<{
  store: WorkshopBlobStorePort<'public'>;
  pathname: ServerOwnedBlobPathname;
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<ReleaseDocumentPersistedWire>;
  /** The exact package projection from the pinned Index being published. */
  indexPackage: RegistryAvailablePackageV2;
  releaseVersion: string;
  signal?: AbortSignal;
}>;

type PreparedRegistryIndexObjectV1 = Readonly<{
  kind: 'index';
  pathname: ServerOwnedBlobPathname;
  verified: VerifiedRegistryIndex;
  maximumReadBytes: number;
  verifyReadback: (
    bytes: Uint8Array,
  ) => Promise<VerifiedRegistryIndex>;
}>;

type PreparedReleaseDocumentObjectV1 = Readonly<{
  kind: 'release-document';
  pathname: ServerOwnedBlobPathname;
  verified: VerifiedRegistryCanonicalWireBytes<ReleaseDocument>;
  maximumReadBytes: number;
  verifyReadback: (
    bytes: Uint8Array,
  ) => Promise<VerifiedRegistryCanonicalWireBytes<ReleaseDocument>>;
}>;

type PreparedRegistryObjectV1 =
  | PreparedRegistryIndexObjectV1
  | PreparedReleaseDocumentObjectV1
  | Readonly<{ kind: 'opening-directory'; pathname: ServerOwnedBlobPathname; verified: VerifiedOpeningDirectoryV1; maximumReadBytes: number; verifyReadback: (bytes: Uint8Array) => Promise<VerifiedOpeningDirectoryV1> }>;

function fail(reason: RegistryImmutableObjectPublicationFailure): never {
  throw new RegistryImmutableObjectPublicationError(reason);
}

function canonicalIdentityMatches(
  expected: Readonly<{ identity: RegistryCanonicalIdentity }>,
  actual: Readonly<{ identity: RegistryCanonicalIdentity }>,
): boolean {
  return expected.identity.sha256 === actual.identity.sha256
    && expected.identity.byteLength === actual.identity.byteLength
    && expected.identity.canonicalJson === actual.identity.canonicalJson;
}

async function prepareRegistryIndex(
  input: PublishRegistryIndexObjectV1Input,
): Promise<PreparedRegistryObjectV1> {
  try {
    const supplied = input.verifiedIndex;
    const verified = await verifyRegistryIndexCanonicalBytes(
      supplied.identity.bytes,
      supplied.identity,
    );
    const suppliedCurrent = encodeRegistryCanonicalJson(
      registryIndexCurrentSchema,
      supplied.current,
    );
    const verifiedCurrent = encodeRegistryCanonicalJson(
      registryIndexCurrentSchema,
      verified.current,
    );
    if (
      !canonicalIdentityMatches(supplied, verified)
      || supplied.sourceSchemaVersion !== verified.sourceSchemaVersion
      || suppliedCurrent.canonicalJson !== verifiedCurrent.canonicalJson
    ) {
      return fail('invalid-canonical-input');
    }

    const pathname = registryIndexPathnameSchemaV1.parse(input.pathname);
    if (
      pathname
      !== `workshop-static/registry/v1/indexes/${verified.identity.sha256}.json`
    ) {
      return fail('unauthenticated-pathname');
    }
    const authenticatedPathname = pathname as ServerOwnedBlobPathname;
    return Object.freeze({
      kind: 'index',
      pathname: authenticatedPathname,
      verified,
      maximumReadBytes: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
      verifyReadback: (bytes: Uint8Array) => verifyRegistryIndexCanonicalBytes(
        bytes,
        verified.identity,
      ),
    });
  } catch (error) {
    if (error instanceof RegistryImmutableObjectPublicationError) throw error;
    return fail('invalid-canonical-input');
  }
}

async function prepareReleaseDocument(
  input: PublishReleaseDocumentObjectV1Input,
): Promise<PreparedRegistryObjectV1> {
  try {
    const supplied = input.verifiedDocument;
    const verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      input.indexPackage,
      input.releaseVersion,
      supplied.identity.bytes,
    );
    const suppliedWire = encodeRegistryCanonicalJson(
      releaseDocumentPersistedWireSchema,
      supplied.wire,
    );
    if (
      !canonicalIdentityMatches(supplied, verified)
      || suppliedWire.canonicalJson !== verified.identity.canonicalJson
    ) {
      return fail('invalid-canonical-input');
    }

    const linkage = assertReleaseDocumentMatchesIndexReleaseV1(
      input.indexPackage,
      input.releaseVersion,
      supplied.wire,
    );
    const pathname = registryReleaseDocumentPathnameSchemaV1.parse(input.pathname);
    if (pathname !== linkage.release.releaseDocument.pathname) {
      return fail('unauthenticated-pathname');
    }
    const authenticatedPathname = pathname as ServerOwnedBlobPathname;
    return Object.freeze({
      kind: 'release-document',
      pathname: authenticatedPathname,
      verified,
      maximumReadBytes: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
      verifyReadback: (bytes: Uint8Array) => (
        verifyReleaseDocumentBytesAgainstIndexReleaseV1(
          linkage.package,
          linkage.release.version,
          bytes,
        )
      ),
    });
  } catch (error) {
    if (error instanceof RegistryImmutableObjectPublicationError) throw error;
    return fail('invalid-canonical-input');
  }
}

function publicUrlMatchesPathname(
  url: string,
  downloadUrl: string,
  pathname: ServerOwnedBlobPathname,
): boolean {
  return isCanonicalWorkshopPublicUrlPair(url, downloadUrl, pathname);
}

function writeMatches(
  write: WorkshopPublicBlobWrite,
  pathname: ServerOwnedBlobPathname,
): boolean {
  return write.pathname === pathname
    && write.contentType === REGISTRY_CANONICAL_JSON_CONTENT_TYPE
    && typeof write.etag === 'string'
    && write.etag.length > 0
    && publicUrlMatchesPathname(write.url, write.downloadUrl, pathname);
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
  const { pathname, verified } = prepared;
  return metadata.pathname === pathname
    && metadata.contentType === REGISTRY_CANONICAL_JSON_CONTENT_TYPE
    && metadata.size === verified.identity.byteLength
    && cacheControlMatches(metadata.cacheControl)
    && typeof metadata.contentDisposition === 'string'
    && metadata.contentDisposition.length > 0
    && typeof metadata.etag === 'string'
    && metadata.etag.length > 0
    && metadata.uploadedAt instanceof Date
    && Number.isFinite(metadata.uploadedAt.getTime())
    && publicUrlMatchesPathname(metadata.url, metadata.downloadUrl, pathname)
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
  store: WorkshopBlobStorePort<'public'>,
  prepared: PreparedRegistryObjectV1,
  written: WorkshopPublicBlobWrite | undefined,
  signal: AbortSignal | undefined,
): Promise<RegistryImmutableObjectDestinationV1> {
  const object = await store.get(prepared.pathname, {
    signal,
    bodyTimeoutMs: 45_000,
  });
  if (object === null) return fail('readback-missing');
  if (!metadataMatches(object.metadata, prepared, written)) {
    await cancelQuietly(object.stream);
    return fail('readback-metadata-invalid');
  }

  try {
    const bytes = await readWorkshopBlobWithinLimit(
      object,
      prepared.maximumReadBytes,
    );
    const verifiedReadback = await prepared.verifyReadback(bytes);
    if (!canonicalIdentityMatches(prepared.verified, verifiedReadback)) {
      return fail('readback-content-invalid');
    }
  } catch (error) {
    if (error instanceof RegistryImmutableObjectPublicationError) throw error;
    return fail('readback-content-invalid');
  }

  return Object.freeze({
    pathname: prepared.pathname,
    url: object.metadata.url,
    downloadUrl: object.metadata.downloadUrl,
    etag: object.metadata.etag,
    contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
    byteLength: prepared.verified.identity.byteLength,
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
    written = await store.put({
      pathname: prepared.pathname,
      body: Buffer.from(prepared.verified.identity.bytes),
      contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
      cacheControlMaxAge: REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
      maximumSizeInBytes: prepared.verified.identity.byteLength,
      signal,
    });
  } catch (error) {
    putFailure = error instanceof Error
      ? error
      : new Error('Registry immutable Blob write failed');
  }

  if (written !== undefined && !writeMatches(written, prepared.pathname)) {
    return fail('provider-write-invalid');
  }

  if (putFailure !== undefined) {
    const existing = await store.get(prepared.pathname, {
      signal,
      bodyTimeoutMs: 45_000,
    });
    if (existing === null) throw putFailure;
    // Verify through the same single read, without a racy HEAD or second GET.
    if (!metadataMatches(existing.metadata, prepared, undefined)) {
      await cancelQuietly(existing.stream);
      return fail('readback-metadata-invalid');
    }
    try {
      const bytes = await readWorkshopBlobWithinLimit(
        existing,
        prepared.maximumReadBytes,
      );
      const verifiedReadback = await prepared.verifyReadback(bytes);
      if (!canonicalIdentityMatches(prepared.verified, verifiedReadback)) {
        return fail('readback-content-invalid');
      }
    } catch (error) {
      if (error instanceof RegistryImmutableObjectPublicationError) throw error;
      return fail('readback-content-invalid');
    }
    return Object.freeze({
      kind: prepared.kind,
      disposition: 'replayed',
      identity: Object.freeze({
        sha256: prepared.verified.identity.sha256,
        byteLength: prepared.verified.identity.byteLength,
      }),
      destination: Object.freeze({
        pathname: prepared.pathname,
        url: existing.metadata.url,
        downloadUrl: existing.metadata.downloadUrl,
        etag: existing.metadata.etag,
        contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
        byteLength: prepared.verified.identity.byteLength,
        cacheControl: existing.metadata.cacheControl,
      }),
    });
  }

  const destination = await verifyReadback(store, prepared, written, signal);
  return Object.freeze({
    kind: prepared.kind,
    disposition: 'created',
    identity: Object.freeze({
      sha256: prepared.verified.identity.sha256,
      byteLength: prepared.verified.identity.byteLength,
    }),
    destination,
  });
}

/** Writes the exact uncompressed, canonical, hash-addressed Registry Index. */
export async function publishRegistryIndexObjectV1(
  input: PublishRegistryIndexObjectV1Input,
): Promise<PublishedRegistryImmutableObjectV1> {
  const prepared = await prepareRegistryIndex(input);
  return publishPreparedObject(input.store, prepared, input.signal);
}

/**
 * Writes one canonical ReleaseDocument only after the pinned Index authenticates
 * both its pathname and full duplicated release semantics.
 */
export async function publishReleaseDocumentObjectV1(
  input: PublishReleaseDocumentObjectV1Input,
): Promise<PublishedRegistryImmutableObjectV1> {
  const prepared = await prepareReleaseDocument(input);
  return publishPreparedObject(input.store, prepared, input.signal);
}

/** The directory is written and read back before its locator enters the sealed Index. */
export async function publishOpeningDirectoryObjectV1(input: Readonly<{
  store: WorkshopBlobStorePort<'public'>; pathname: ServerOwnedBlobPathname; verifiedDirectory: VerifiedOpeningDirectoryV1; signal?: AbortSignal;
}>): Promise<PublishedRegistryImmutableObjectV1> {
  const verified = await verifyOpeningDirectoryCanonicalBytes(input.verifiedDirectory.identity.bytes, input.verifiedDirectory.identity);
  if (openingDirectoryLocator(verified).pathname !== input.pathname) return fail('unauthenticated-pathname');
  if (encodeRegistryCanonicalJson(openingDirectorySchemaV1, input.verifiedDirectory.wire).canonicalJson !== verified.identity.canonicalJson) return fail('invalid-canonical-input');
  return publishPreparedObject(input.store, { kind: 'opening-directory', pathname: input.pathname, verified, maximumReadBytes: OPENING_DIRECTORY_MAX_CANONICAL_BYTES, verifyReadback: bytes => verifyOpeningDirectoryCanonicalBytes(bytes, verified.identity) }, input.signal);
}
