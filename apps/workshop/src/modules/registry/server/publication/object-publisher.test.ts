import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  identifyOpeningDirectory,
  openingDirectoryLocator,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  decodeRegistryIndexWire,
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  releaseDocumentWireSchemaV1,
  verifyRegistryCanonicalWireBytes,
  verifyRegistryIndexCanonicalBytes,
  type RegistryAvailablePackageV3,
  type ReleaseDocumentWireV1,
  type VerifiedRegistryCanonicalWireBytes,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';
import type {
  PutWorkshopBlobInput,
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobStorePort,
} from '@/platform/blob';

import {
  REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
  REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
  RegistryImmutableObjectPublicationError,
  publishRegistryIndexObjectV1,
  publishOpeningDirectoryObjectV1,
  publishReleaseDocumentObjectV1,
} from './object-publisher';

const sha = (character: string) => character.repeat(64);
const utf8Encoder = new TextEncoder();
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.publisher_fixture`;
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const releaseVersion = '2.0.0';
const releaseDocumentPathname = asPath(
  `packages/${packageRecordId}/releases/${releaseVersion}/release-document.json`,
);
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';

function asPath(pathname: string): ServerOwnedBlobPathname {
  return pathname as ServerOwnedBlobPathname;
}

function cloneBytes(bytes: Uint8Array): Uint8Array {
  return Uint8Array.from(bytes);
}

async function verifiedIndex(
  input: unknown = { schemaVersion: 1, cardManifests: [], packages: [] },
): Promise<VerifiedRegistryIndex> {
  const bytes = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, input).bytes;
  return verifyRegistryIndexCanonicalBytes(bytes);
}

const releaseDocument = {
  schemaVersion: 1,
  package: {
    type: 'mod',
    id: packageId,
    name: `${publisherId}.publisher_fixture`,
    version: releaseVersion,
    displayName: 'Publisher fixture',
    publisherId,
  },
  summary: 'An authenticated ReleaseDocument fixture',
  tags: ['story'],
  artifact: {
    sha256: sha('b'),
    byteLength: 1_024,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
  entries: {
    [entryId]: {
      type: 'regex',
      defaultEnabled: true,
      content: {
        id: '00000000-0000-4000-8000-000000000001',
        scriptName: 'Publisher fixture',
        disabled: false,
        runOnEdit: false,
        findRegex: 'fixture',
        trimStrings: [],
        replaceString: 'verified',
        placement: [1],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    },
  },
  ordering: {
    worldbookOrder: [],
    regexOrder: [entryId],
    styleOrder: [],
  },
  readme: '# Publisher fixture',
  styles: {},
  assets: {},
} as const;

type ReleaseFixture = Readonly<{
  verifiedDocument: VerifiedRegistryCanonicalWireBytes<ReleaseDocumentWireV1>;
  indexPackage: RegistryAvailablePackageV3;
}>;

async function createReleaseFixture(): Promise<ReleaseFixture> {
  const bytes = encodeRegistryCanonicalJson(
    releaseDocumentWireSchemaV1,
    releaseDocument,
  ).bytes;
  const verifiedDocument = await verifyRegistryCanonicalWireBytes({
    lineage: 'release-document',
    currentSchemaVersion: 1,
    schema: releaseDocumentWireSchemaV1,
    bytes,
    maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  });
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId,
        currentDisplayName: 'Publisher fixture owner',
        currentAvatarUrl: null,
      },
      releases: [{
        version: releaseVersion,
        availability: 'available',
        displayName: releaseDocument.package.displayName,
        summary: releaseDocument.summary,
        tags: releaseDocument.tags,
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 0,
          characterEntries: 0,
          regexEntries: 1,
          styles: 0,
          assets: 0,
        },
        dependencies: releaseDocument.dependencies,
        conflicts: releaseDocument.conflicts,
        thumbnail: null,
        artifact: releaseDocument.artifact,
        releaseDocument: {
          pathname: releaseDocumentPathname,
          sha256: verifiedDocument.identity.sha256,
          byteLength: verifiedDocument.identity.byteLength,
          mediaType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
        },
      }],
    }],
  });
  const indexPackage = index.packages[0];
  if (indexPackage.availability !== 'available') {
    throw new TypeError('Expected an available package fixture');
  }
  return Object.freeze({ verifiedDocument, indexPackage });
}

type StoredObject = Readonly<{
  bytes: Uint8Array;
  metadata: WorkshopBlobMetadata<'public'>;
}>;

function publicUrl(pathname: string): string {
  return `https://workshop-public.example/${pathname}`;
}

function metadataFor(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
  overrides: Partial<WorkshopBlobMetadata<'public'>> = {},
): WorkshopBlobMetadata<'public'> {
  const url = publicUrl(pathname);
  return Object.freeze({
    pathname,
    url,
    downloadUrl: `${url}?download=1`,
    contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
    contentDisposition: 'inline; filename="registry.json"',
    cacheControl: `public, max-age=${REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS}`,
    etag: `etag-${bytes.byteLength}`,
    size: bytes.byteLength,
    uploadedAt: new Date('2026-07-20T00:00:00.000Z'),
    ...overrides,
  });
}

function bodyBytes(input: PutWorkshopBlobInput): Uint8Array {
  if (typeof input.body === 'string') return utf8Encoder.encode(input.body);
  if (Buffer.isBuffer(input.body)) return cloneBytes(input.body);
  if (input.body instanceof ArrayBuffer) return new Uint8Array(input.body);
  throw new TypeError('Test publisher only accepts bounded non-Blob bodies');
}

type PutMode =
  | 'normal'
  | 'lost-response'
  | 'reject'
  | 'wrong-response'
  | 'normalized-write-url';

function createPublicStore(mode: PutMode = 'normal') {
  const objects = new Map<string, StoredObject>();
  const rejection = new Error('provider write failed');
  const put = vi.fn<WorkshopBlobStorePort<'public'>['put']>(async (input) => {
    if (mode === 'reject') throw rejection;
    if (objects.has(input.pathname)) throw rejection;

    const bytes = bodyBytes(input);
    const readbackUrl = mode === 'normalized-write-url'
      ? `https://Workshop-Public.example/${input.pathname}`
      : publicUrl(input.pathname);
    const metadata = metadataFor(input.pathname, bytes, {
      url: readbackUrl,
      downloadUrl: getDownloadUrl(readbackUrl),
    });
    objects.set(input.pathname, Object.freeze({ bytes, metadata }));
    if (mode === 'lost-response') throw rejection;
    if (mode === 'wrong-response') {
      return {
        pathname: `${input.pathname}.tampered`,
        url: metadata.url,
        downloadUrl: metadata.downloadUrl,
        contentType: metadata.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      };
    }
    const writtenUrl = mode === 'normalized-write-url'
      ? publicUrl(input.pathname)
      : metadata.url;
    return {
      pathname: metadata.pathname,
      url: writtenUrl,
      downloadUrl: getDownloadUrl(writtenUrl),
      contentType: metadata.contentType,
      contentDisposition: metadata.contentDisposition,
      etag: metadata.etag,
    };
  });
  const get = vi.fn<WorkshopBlobStorePort<'public'>['get']>(async (pathname) => {
    const object = objects.get(pathname);
    if (!object) return null;
    return Object.freeze({
      metadata: object.metadata,
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(cloneBytes(object.bytes));
          controller.close();
        },
      }),
    });
  });
  const store: WorkshopBlobStorePort<'public'> = Object.freeze({
    access: 'public',
    get,
    head: vi.fn(async (pathname) => objects.get(pathname)?.metadata ?? null),
    put,
    delete: vi.fn(async (pathname) => { objects.delete(pathname); }),
  });
  return Object.freeze({ store, objects, put, get, rejection });
}

function storeObject(
  objects: Map<string, StoredObject>,
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
  metadataOverrides: Partial<WorkshopBlobMetadata<'public'>> = {},
): void {
  objects.set(pathname, Object.freeze({
    bytes: cloneBytes(bytes),
    metadata: metadataFor(pathname, bytes, metadataOverrides),
  }));
}

function indexPathname(
  verified: VerifiedRegistryIndex,
): ServerOwnedBlobPathname {
  return asPath(
    `workshop-static/registry/v1/indexes/${verified.identity.sha256}.json`,
  );
}

describe('Registry immutable canonical object publisher', () => {
  it('reuses an exact opening directory and rejects corrupt immutable bytes', async () => {
    const verifiedDirectory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
    const pathname = asPath(openingDirectoryLocator(verifiedDirectory).pathname);
    const harness = createPublicStore();
    const input = {store: harness.store, pathname, verifiedDirectory};
    expect((await publishOpeningDirectoryObjectV1(input)).disposition).toBe('created');
    expect((await publishOpeningDirectoryObjectV1(input)).disposition).toBe('replayed');
    const bytes = Uint8Array.from(verifiedDirectory.identity.bytes); bytes[0] = 0x20;
    storeObject(harness.objects, pathname, bytes);
    await expect(publishOpeningDirectoryObjectV1(input)).rejects.toMatchObject({reason: 'readback-content-invalid'});
  });

  it('writes the uncompressed canonical Index once and verifies its readback', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();

    const result = await publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    });

    expect(result).toMatchObject({
      kind: 'index',
      disposition: 'created',
      identity: {
        sha256: verified.identity.sha256,
        byteLength: verified.identity.byteLength,
      },
      destination: {
        pathname,
        contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
        byteLength: verified.identity.byteLength,
      },
    });
    expect(harness.put).toHaveBeenCalledOnce();
    const putInput = harness.put.mock.calls[0][0];
    expect(putInput).toMatchObject({
      pathname,
      contentType: REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
      cacheControlMaxAge: REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
      maximumSizeInBytes: verified.identity.byteLength,
    });
    expect(bodyBytes(putInput)).toEqual(verified.identity.bytes);
  });

  it('publishes canonical V1 bytes while retaining the verified current model', async () => {
    const canonical = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1,
      cardManifests: [],
      packages: [],
    });
    const verified = await verifyRegistryIndexCanonicalBytes(canonical.bytes);
    const pathname = indexPathname(verified);
    const harness = createPublicStore();

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).resolves.toMatchObject({
      kind: 'index',
      disposition: 'created',
      identity: { sha256: verified.identity.sha256 },
    });
    expect(verified).toMatchObject({
      sourceSchemaVersion: 1,
      current: { schemaVersion: 3, openingDirectory: null },
    });
    expect(bodyBytes(harness.put.mock.calls[0][0])).toEqual(canonical.bytes);
  });

  it('publishes frozen V2 wire bytes without replacing them with the current model', async () => {
    const frozenBytes = utf8Encoder.encode(
      '{"cardManifests":[],"openingDirectory":{"byteLength":128,'
      + '"pathname":"workshop-static/registry/v1/opening-directories/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json",'
      + '"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packages":[],"schemaVersion":2}',
    );
    const verified = await verifyRegistryIndexCanonicalBytes(frozenBytes);
    const harness = createPublicStore();

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    })).resolves.toMatchObject({ disposition: 'created' });

    expect(verified.sourceSchemaVersion).toBe(2);
    expect(verified.current.schemaVersion).toBe(3);
    expect(bodyBytes(harness.put.mock.calls[0][0])).toEqual(frozenBytes);
  });

  it('rejects copied or proxied capabilities before reading their fields or writing', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();
    let propertyReads = 0;
    const proxy = new Proxy(verified, {
      get() {
        propertyReads += 1;
        throw new TypeError('Untrusted capability property');
      },
    });
    const copied = { ...verified };
    const changedCurrent = {
      ...verified,
      current: { ...verified.current, packages: [] },
      sourceSchemaVersion: 99,
    };

    for (const forged of [copied, changedCurrent, proxy]) {
      await expect(publishRegistryIndexObjectV1({
        store: harness.store,
        pathname: indexPathname(verified),
        verifiedIndex: forged as VerifiedRegistryIndex,
      })).rejects.toMatchObject({ reason: 'invalid-canonical-input' });
    }
    expect(propertyReads).toBe(0);
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.get).not.toHaveBeenCalled();
  });

  it('publishes the original identity after a caller changes an exposed bytes copy', async () => {
    const verified = await verifiedIndex();
    const expectedBytes = verified.identity.bytes;
    verified.identity.bytes.fill(0);
    const harness = createPublicStore();

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    })).resolves.toMatchObject({
      disposition: 'created',
      identity: { sha256: verified.identity.sha256 },
    });
    expect(bodyBytes(harness.put.mock.calls[0][0])).toEqual(expectedBytes);
  });

  it('accepts an exact immutable replay after the provider rejects overwrite', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();
    storeObject(harness.objects, pathname, verified.identity.bytes);

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).resolves.toMatchObject({ disposition: 'replayed' });
    expect(harness.put).toHaveBeenCalledOnce();
    expect(harness.get).toHaveBeenCalledOnce();
  });

  it('accepts provider URLs whose DNS hostname uses mixed case', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();
    const url = `https://Workshop-Public.example/${pathname}`;
    storeObject(harness.objects, pathname, verified.identity.bytes, {
      url,
      downloadUrl: getDownloadUrl(url),
    });

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).resolves.toMatchObject({
      disposition: 'replayed',
      destination: { url },
    });
  });

  it('accepts equivalent provider write and readback URL spellings', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore('normalized-write-url');

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).resolves.toMatchObject({
      disposition: 'created',
      destination: {
        url: `https://Workshop-Public.example/${pathname}`,
      },
    });
    expect(harness.put).toHaveBeenCalledOnce();
    expect(harness.get).toHaveBeenCalledOnce();
  });

  it('recovers a lost PUT response only from an exact verified object', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore('lost-response');

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).resolves.toMatchObject({ disposition: 'replayed' });
    expect(harness.objects.get(pathname)?.bytes).toEqual(verified.identity.bytes);
  });

  it('rethrows the original PUT failure when no immutable object exists', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore('reject');

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    })).rejects.toBe(harness.rejection);
  });

  it('fails closed when the provider conflict resolves to different bytes', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();
    const tampered = cloneBytes(verified.identity.bytes);
    tampered[0] = '['.charCodeAt(0);
    storeObject(harness.objects, pathname, tampered, {
      size: verified.identity.byteLength,
    });

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).rejects.toMatchObject({
      code: 'REGISTRY_IMMUTABLE_OBJECT_PUBLICATION_FAILED',
      reason: 'readback-content-invalid',
    });
  });

  it.each(['normal', 'lost-response'] as const)(
    'rejects corrupt readback after a %s PUT response',
    async (mode) => {
      const verified = await verifiedIndex();
      const harness = createPublicStore(mode);
      harness.get.mockImplementationOnce(async (pathname) => {
        const stored = harness.objects.get(pathname);
        if (!stored) throw new TypeError('Expected the written fixture');
        const bytes = cloneBytes(stored.bytes);
        bytes[0] = '['.charCodeAt(0);
        return {
          metadata: stored.metadata,
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes);
              controller.close();
            },
          }),
        };
      });

      await expect(publishRegistryIndexObjectV1({
        store: harness.store,
        pathname: indexPathname(verified),
        verifiedIndex: verified,
      })).rejects.toMatchObject({ reason: 'readback-content-invalid' });
      expect(harness.put).toHaveBeenCalledOnce();
      expect(harness.get).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ['pathname', { pathname: 'workshop-static/registry/v1/indexes/tampered.json' }],
    ['content type', { contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE }],
    ['byte length', { size: 1 }],
    ['cache policy', { cacheControl: 'public, max-age=60' }],
  ] as const)('rejects tampered readback %s metadata', async (_label, overrides) => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();
    storeObject(harness.objects, pathname, verified.identity.bytes, overrides);

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    })).rejects.toMatchObject({ reason: 'readback-metadata-invalid' });
  });

  it('rejects a tampered successful provider write response without trusting readback', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore('wrong-response');

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    })).rejects.toMatchObject({ reason: 'provider-write-invalid' });
    expect(harness.get).not.toHaveBeenCalled();
  });

  it('rejects noncanonical and oversized purported verified inputs before PUT', async () => {
    const valid = await verifiedIndex();
    const pathname = indexPathname(valid);
    const harness = createPublicStore();
    const noncanonicalBytes = utf8Encoder.encode(
      '{ "cardManifests": [], "packages": [], "schemaVersion": 1 }',
    );
    const noncanonical = {
      sourceSchemaVersion: valid.sourceSchemaVersion,
      current: valid.current,
      identity: {
        canonicalJson: new TextDecoder().decode(noncanonicalBytes),
        bytes: noncanonicalBytes,
        byteLength: noncanonicalBytes.byteLength,
        sha256: sha('1'),
      },
    } as VerifiedRegistryIndex;
    const oversized = {
      sourceSchemaVersion: valid.sourceSchemaVersion,
      current: valid.current,
      identity: {
        canonicalJson: 'private-source-must-never-leak',
        bytes: new Uint8Array(REGISTRY_INDEX_MAX_CANONICAL_BYTES + 1),
        byteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES + 1,
        sha256: sha('2'),
      },
    } as VerifiedRegistryIndex;

    for (const forged of [noncanonical, oversized]) {
      try {
        await publishRegistryIndexObjectV1({
          store: harness.store,
          pathname,
          verifiedIndex: forged,
        });
        throw new Error('Expected forged Registry Index to be rejected');
      } catch (error) {
        expect(error).toBeInstanceOf(RegistryImmutableObjectPublicationError);
        expect((error as Error).message).not.toContain('private-source-must-never-leak');
      }
    }
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('requires the Index pathname to authenticate the exact canonical hash', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();

    await expect(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: asPath(`workshop-static/registry/v1/indexes/${sha('f')}.json`),
      verifiedIndex: verified,
    })).rejects.toMatchObject({ reason: 'unauthenticated-pathname' });
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('publishes a ReleaseDocument only through its exact Index locator', async () => {
    const fixture = await createReleaseFixture();
    const harness = createPublicStore();

    await expect(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: releaseDocumentPathname,
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: fixture.indexPackage,
      releaseVersion,
    })).resolves.toMatchObject({
      kind: 'release-document',
      disposition: 'created',
      destination: { pathname: releaseDocumentPathname },
    });
  });

  it('fails before PUT when ReleaseDocument semantics differ from the Index', async () => {
    const fixture = await createReleaseFixture();
    const harness = createPublicStore();
    const mismatchedPackage = {
      ...fixture.indexPackage,
      releases: fixture.indexPackage.releases.map((release) => ({
        ...release,
        summary: 'Different authenticated summary',
      })),
    } as RegistryAvailablePackageV3;

    await expect(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: releaseDocumentPathname,
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: mismatchedPackage,
      releaseVersion,
    })).rejects.toMatchObject({ reason: 'invalid-canonical-input' });
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('rejects a ReleaseDocument pathname not selected by the Index release', async () => {
    const fixture = await createReleaseFixture();
    const harness = createPublicStore();

    await expect(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: asPath(
        'packages/018f0000-0000-7000-8000-000000000003/releases/2.0.0/release-document.json',
      ),
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: fixture.indexPackage,
      releaseVersion,
    })).rejects.toMatchObject({ reason: 'unauthenticated-pathname' });
    expect(harness.put).not.toHaveBeenCalled();
  });
});
