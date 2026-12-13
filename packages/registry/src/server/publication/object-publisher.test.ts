import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';

import { describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';

import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  RegistryIndexSchemaVersion,
  decodeRegistryIndexWire,
  registryIndexWireSchemaV1,
  type RegistryAvailablePackageV6,
  encodeRegistryCanonicalJson,
  identifyRegistryCanonicalJson,
  verifyRegistryIndexCanonicalBytes,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { releaseDocumentWireSchemaV1 } from '@daoyuan/domain/registry/release-document';
import type {
  PutWorkshopBlobInput,
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobBodyTimeoutError } from '@daoyuan/blob/workshop/server/errors';

import {
  REGISTRY_CANONICAL_JSON_CONTENT_TYPE,
  REGISTRY_IMMUTABLE_OBJECT_CACHE_MAX_AGE_SECONDS,
  publishRegistryIndexObjectV1,
  publishOpeningDirectoryObjectV1,
  publishReleaseDocumentObjectV1,
} from './object-publisher';
import { encodeProjectedReleaseDocument, type ProjectedReleaseDocument } from './projected-document';
import { runPromise } from '@daoyuan/effect-kit/run';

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
  verifiedDocument: ProjectedReleaseDocument;
  indexPackage: RegistryAvailablePackageV6;
}>;

function createReleaseFixture(): ReleaseFixture {
  const verifiedDocument = encodeProjectedReleaseDocument(releaseDocumentWireSchemaV1.parse(releaseDocument));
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
    expect((await runPromise(publishOpeningDirectoryObjectV1(input))).disposition).toBe('created');
    expect((await runPromise(publishOpeningDirectoryObjectV1(input))).disposition).toBe('replayed');
    const bytes = Uint8Array.from(verifiedDirectory.identity.bytes); bytes[0] = 0x20;
    storeObject(harness.objects, pathname, bytes);
    await expect(runPromise(publishOpeningDirectoryObjectV1(input))).rejects.toMatchObject({reason: 'readback-content-invalid'});
  });

  it('writes the uncompressed canonical Index once and verifies its readback', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();

    const result = await runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }));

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
    expect(bodyBytes(putInput)).toEqual(utf8Encoder.encode(
      '{"cardManifests":[],"packages":[],"schemaVersion":1}',
    ));
    expect(verified).toMatchObject({
      sourceSchemaVersion: 1,
      current: { schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null },
    });
  });

  it('publishes frozen V2 wire bytes without replacing them with the current model', async () => {
    const frozenBytes = utf8Encoder.encode(
      '{"cardManifests":[],"openingDirectory":{"byteLength":128,'
      + '"pathname":"workshop-static/registry/v1/opening-directories/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json",'
      + '"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packages":[],"schemaVersion":2}',
    );
    const verified = await verifyRegistryIndexCanonicalBytes(frozenBytes);
    const harness = createPublicStore();

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    }))).resolves.toMatchObject({ disposition: 'created' });

    expect(verified.sourceSchemaVersion).toBe(2);
    expect(verified.current.schemaVersion).toBe(RegistryIndexSchemaVersion);
    expect(bodyBytes(harness.put.mock.calls[0][0])).toEqual(frozenBytes);
  });

  it('accepts an exact immutable replay after the provider rejects overwrite', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore();
    storeObject(harness.objects, pathname, verified.identity.bytes);

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).resolves.toMatchObject({ disposition: 'replayed' });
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

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).resolves.toMatchObject({
      disposition: 'replayed',
      destination: { url },
    });
  });

  it('accepts equivalent provider write and readback URL spellings', async () => {
    const verified = await verifiedIndex();
    const pathname = indexPathname(verified);
    const harness = createPublicStore('normalized-write-url');

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).resolves.toMatchObject({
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

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).resolves.toMatchObject({ disposition: 'replayed' });
    expect(harness.objects.get(pathname)?.bytes).toEqual(verified.identity.bytes);
  });

  it('preserves the original PUT failure when no immutable object exists', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore('reject');

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    }))).rejects.toBe(harness.rejection);

    const providerFailure = { code: 'R2_UNAVAILABLE', retryable: true };
    harness.put.mockRejectedValueOnce(providerFailure);
    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    }))).rejects.toMatchObject({ cause: providerFailure });
  });

  it('reports missing readback after a successful PUT', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();
    harness.get.mockResolvedValueOnce(null);
    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store, pathname: indexPathname(verified), verifiedIndex: verified,
    }))).rejects.toMatchObject({ reason: 'readback-missing' });
  });

  it.each([
    ['etag', { etag: 'replaced-object' }],
    ['content disposition', { contentDisposition: 'attachment' }],
  ])('binds successful readback %s to the PUT response', async (_label, changed) => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();
    const get = harness.store.get;
    const store = { ...harness.store, get: async (...args: Parameters<typeof get>) => {
      const object = await get(...args);
      if (object === null) throw new Error('Expected the written object');
      return { ...object, metadata: { ...object.metadata, ...changed } };
    } };
    await expect(runPromise(publishRegistryIndexObjectV1({
      store, pathname: indexPathname(verified), verifiedIndex: verified,
    }))).rejects.toMatchObject({ reason: 'readback-metadata-invalid' });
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

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).rejects.toMatchObject({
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

      await expect(runPromise(publishRegistryIndexObjectV1({
        store: harness.store,
        pathname: indexPathname(verified),
        verifiedIndex: verified,
      }))).rejects.toMatchObject({ reason: 'readback-content-invalid' });
      expect(harness.put).toHaveBeenCalledOnce();
      expect(harness.get).toHaveBeenCalledOnce();
    },
  );

  it('rethrows an interrupted readback as its transfer failure, not an integrity failure', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();
    const interrupted = new WorkshopBlobBodyTimeoutError(45_000);
    harness.get.mockImplementationOnce(async (pathname) => {
      const stored = harness.objects.get(pathname);
      if (!stored) throw new TypeError('Expected the written fixture');
      let delivered = false;
      return {
        metadata: stored.metadata,
        stream: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (delivered) {
              controller.error(interrupted);
              return;
            }
            delivered = true;
            controller.enqueue(stored.bytes.slice(0, 1));
          },
        }),
      };
    });

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    }))).rejects.toBe(interrupted);
  });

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

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname,
      verifiedIndex: verified,
    }))).rejects.toMatchObject({ reason: 'readback-metadata-invalid' });
  });

  it('rejects a tampered successful provider write response without trusting readback', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore('wrong-response');

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: indexPathname(verified),
      verifiedIndex: verified,
    }))).rejects.toMatchObject({ reason: 'provider-write-invalid' });
    expect(harness.get).not.toHaveBeenCalled();
  });

  it('requires the Index pathname to authenticate the exact canonical hash', async () => {
    const verified = await verifiedIndex();
    const harness = createPublicStore();

    await expect(runPromise(publishRegistryIndexObjectV1({
      store: harness.store,
      pathname: asPath(`workshop-static/registry/v1/indexes/${sha('f')}.json`),
      verifiedIndex: verified,
    }))).rejects.toMatchObject({ reason: 'unauthenticated-pathname' });
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('publishes a ReleaseDocument only through its exact Index locator', async () => {
    const fixture = createReleaseFixture();
    const harness = createPublicStore();

    await expect(runPromise(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: releaseDocumentPathname,
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: fixture.indexPackage,
      releaseVersion,
    }))).resolves.toMatchObject({
      kind: 'release-document',
      disposition: 'created',
      destination: { pathname: releaseDocumentPathname },
    });
  });

  it('uploads the projector\'s sealed canonical bytes and keeps its wire immutable', async () => {
    const fixture = createReleaseFixture();
    const harness = createPublicStore();
    const canonical = await identifyRegistryCanonicalJson(releaseDocumentWireSchemaV1, releaseDocument);

    expect(() => { (fixture.verifiedDocument.wire as { summary: string }).summary = 'Changed after sealing'; })
      .toThrow(TypeError);
    const published = await runPromise(publishReleaseDocumentObjectV1({
      store: harness.store, pathname: releaseDocumentPathname,
      verifiedDocument: fixture.verifiedDocument, indexPackage: fixture.indexPackage, releaseVersion,
    }));

    expect(published.identity).toEqual({ sha256: canonical.sha256, byteLength: canonical.byteLength });
    expect(harness.objects.get(releaseDocumentPathname)?.bytes).toEqual(canonical.bytes);
  });

  it('refuses a copy of the projector result that carries other bytes before upload', async () => {
    const fixture = createReleaseFixture();
    const bytes = fixture.verifiedDocument.identity.bytes;
    bytes[0] = 0x20;
    const harness = createPublicStore();
    await expect(runPromise(publishReleaseDocumentObjectV1({
      store: harness.store, pathname: releaseDocumentPathname,
      verifiedDocument: { ...fixture.verifiedDocument, identity: { ...fixture.verifiedDocument.identity, bytes } },
      indexPackage: fixture.indexPackage, releaseVersion,
    }))).rejects.toMatchObject({ reason: 'invalid-canonical-input' });
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.objects.size).toBe(0);
  });

  it('fails closed when ReleaseDocument readback differs from the sealed bytes', async () => {
    const fixture = createReleaseFixture();
    const input = {
      pathname: releaseDocumentPathname, verifiedDocument: fixture.verifiedDocument,
      indexPackage: fixture.indexPackage, releaseVersion,
    };
    const corrupt = fixture.verifiedDocument.identity.bytes;
    corrupt[0] = 0x20;
    const corrupted = createPublicStore();
    storeObject(corrupted.objects, releaseDocumentPathname, corrupt);
    await expect(runPromise(publishReleaseDocumentObjectV1({ ...input, store: corrupted.store })))
      .rejects.toMatchObject({ reason: 'readback-content-invalid' });

    const mislabeled = createPublicStore();
    storeObject(mislabeled.objects, releaseDocumentPathname, fixture.verifiedDocument.identity.bytes, {
      cacheControl: 'public, max-age=60',
    });
    await expect(runPromise(publishReleaseDocumentObjectV1({ ...input, store: mislabeled.store })))
      .rejects.toMatchObject({ reason: 'readback-metadata-invalid' });
  });

  it('fails before PUT when ReleaseDocument semantics differ from the Index', async () => {
    const fixture = createReleaseFixture();
    const harness = createPublicStore();
    const mismatchedPackage = {
      ...fixture.indexPackage,
      releases: fixture.indexPackage.releases.map((release) => ({
        ...release,
        summary: 'Different authenticated summary',
      })),
    } as RegistryAvailablePackageV6;

    await expect(runPromise(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: releaseDocumentPathname,
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: mismatchedPackage,
      releaseVersion,
    }))).rejects.toMatchObject({ reason: 'invalid-canonical-input' });
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('rejects a ReleaseDocument pathname not selected by the Index release', async () => {
    const fixture = createReleaseFixture();
    const harness = createPublicStore();

    await expect(runPromise(publishReleaseDocumentObjectV1({
      store: harness.store,
      pathname: asPath(
        'packages/018f0000-0000-7000-8000-000000000003/releases/2.0.0/release-document.json',
      ),
      verifiedDocument: fixture.verifiedDocument,
      indexPackage: fixture.indexPackage,
      releaseVersion,
    }))).rejects.toMatchObject({ reason: 'unauthenticated-pathname' });
    expect(harness.put).not.toHaveBeenCalled();
  });
});
