import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  decodeRegistryIndexWire,
  type RegistryIndex,
  migrateRegistrySnapshotDescriptorWireToCurrent,
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  decodeReleaseDocumentWire,
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
} from '@daoyuan/domain/registry/release-document';

import {
  WorkshopConsumerReleaseContentCancelledError,
} from './consumer-contracts';
import {
  RELEASE_DOCUMENT_DEADLINE_MS,
  createWorkshopConsumerReleaseContentSession,
} from './consumer-release-content-session';
import type {
  WorkshopConsumerReleaseDocumentFetch,
} from './authenticated-release-document-fetch';
import type {
  WorkshopRegistrySnapshotHandle,
} from './snapshot-client';

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: vi.fn(),
}));

beforeEach(() => vi.mocked(reportWorkshopClientFailure).mockClear());

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const createdAt = Date.parse('2026-07-20T00:00:00.000Z');
const expiresAt = Date.parse('2026-07-27T00:00:00.000Z');
const contentBaseUrl = 'https://workshop-content.example/';
const version = '1.0.0';

const sha = (ordinal: number) => ordinal.toString(16).padStart(64, '0');
const recordId = (ordinal: number) => (
  `018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

type ReleaseFixture = Readonly<{
  packageId: string;
  url: string;
  bytes: Uint8Array;
}>;

type RegistryFixture = Readonly<{
  handle: WorkshopRegistrySnapshotHandle;
  releases: readonly ReleaseFixture[];
}>;

async function registryFixture(
  count: number,
  yankedIndexes: ReadonlySet<number> = new Set(),
  readmeLengths: ReadonlyMap<number, number> = new Map(),
): Promise<RegistryFixture> {
  const releases: ReleaseFixture[] = [];
  const packages = [];
  for (let index = 0; index < count; index += 1) {
    const suffix = String(index).padStart(2, '0');
    const packageId = `mod:${publisherId}.consumer_${suffix}`;
    const currentEntryId = entryId(index + 1);
    const artifactSha256 = sha(index + 1);
    const document = releaseDocumentWireSchemaV1.parse({
      schemaVersion: 1,
      package: {
        type: 'mod',
        id: packageId,
        name: `${publisherId}.consumer_${suffix}`,
        version,
        displayName: `Consumer ${suffix}`,
        publisherId,
      },
      summary: `Consumer summary ${suffix}`,
      tags: ['story'],
      artifact: {
        sha256: artifactSha256,
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      entries: {
        [currentEntryId]: {
          type: 'regex',
          defaultEnabled: true,
          content: {
            id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
            scriptName: `Consumer ${suffix}`,
            disabled: false,
            runOnEdit: false,
            findRegex: `consumer-${suffix}`,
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
        regexOrder: [currentEntryId],
        styleOrder: [],
      },
      readme: `# Consumer ${suffix}${'x'.repeat(readmeLengths.get(index) ?? 0)}`,
      styles: {},
      assets: {},
    });
    const identity = await identifyReleaseDocument(document);
    const pathname =
      `packages/${recordId(index + 1)}/releases/${version}`
      + '/release-document.json';
    const availability = yankedIndexes.has(index) ? 'yanked' : 'available';
    packages.push({
      packageId,
      type: 'mod' as const,
      availability: 'available' as const,
      publisher: {
        publisherId,
        currentDisplayName: 'Consumer publisher',
        currentAvatarUrl: null,
      },
      releases: [{
        version,
        availability,
        displayName: document.package.displayName,
        summary: document.summary,
        tags: document.tags,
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
        dependencies: document.dependencies,
        conflicts: document.conflicts,
        artifact: document.artifact,
        releaseDocument: {
          pathname,
          sha256: identity.sha256,
          byteLength: identity.byteLength,
          mediaType: 'application/json' as const,
        },
        thumbnail: null,
      }],
    });
    releases.push({
      packageId,
      url: `${contentBaseUrl}${pathname}`,
      bytes: identity.bytes,
    });
  }
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages,
  });
  const descriptor = migrateRegistrySnapshotDescriptorWireToCurrent(
    registrySnapshotDescriptorWireSchemaV1.parse({
      schemaVersion: 1,
      trustDomain: 'preview',
      generation: '1',
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
      contentBaseUrl,
      indexPath:
        `workshop-static/registry/v1/indexes/${'f'.repeat(64)}.json`,
      indexSha256: 'f'.repeat(64),
      indexByteLength: 1,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'preview-registry-v1',
        value: 'A'.repeat(86),
      },
    }),
  );
  const handle = Object.freeze({
    identity: Object.freeze({
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    }),
    descriptor,
    index,
    expiresAtEpochMilliseconds: expiresAt,
    copyDescriptorBytes: () => new Uint8Array([1]),
    copyIndexBytes: () => new Uint8Array([2]),
    isFreshAt: (observedAt: number) => (
      observedAt >= createdAt && observedAt < expiresAt
    ),
    assertFreshAt(observedAt: number): void {
      if (observedAt < createdAt || observedAt >= expiresAt) {
        throw new Error('snapshot expired');
      }
    },
  }) satisfies WorkshopRegistrySnapshotHandle;
  return { handle, releases };
}

function exactJsonResponse(bytes: Uint8Array): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(bytes.byteLength),
    },
  });
}

function fixtureFetch(
  fixture: RegistryFixture,
): ReturnType<typeof vi.fn<WorkshopConsumerReleaseDocumentFetch>> {
  const byUrl = new Map(fixture.releases.map((release) => [
    release.url,
    release.bytes,
  ]));
  return vi.fn(async (input) => {
    const url = input.toString();
    const bytes = byUrl.get(url);
    if (!bytes) return new Response(null, { status: 404 });
    return exactJsonResponse(bytes);
  });
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes),
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function handleWithReleaseLocator(
  fixture: RegistryFixture,
  sha256: string,
  byteLength: number,
): WorkshopRegistrySnapshotHandle {
  const index: RegistryIndex = {
    ...fixture.handle.index,
    packages: fixture.handle.index.packages.map((workshopPackage) => (
      workshopPackage.availability === 'withdrawn'
        ? workshopPackage
        : {
            ...workshopPackage,
            releases: workshopPackage.releases.map((release) => ({
              ...release,
              releaseDocument: {
                ...release.releaseDocument,
                sha256,
                byteLength,
              },
            })),
          }
    )),
  };
  return Object.freeze({ ...fixture.handle, index });
}

describe('Workshop consumer ReleaseDocument session', () => {
  it('singleflights one exact pinned locator and preserves authenticated fetch', async () => {
    const fixture = await registryFixture(1);
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });

    const first = session.open(fixture.releases[0].packageId, version);
    const second = session.open(fixture.releases[0].packageId, version);
    expect(fetchDocument).toHaveBeenCalledTimes(1);
    expect(fetchDocument).toHaveBeenCalledWith(
      fixture.releases[0].url,
      expect.objectContaining({
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        headers: { Accept: 'application/json' },
        signal: expect.any(AbortSignal),
      }),
    );

    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    const [firstOverview, secondOverview] = await Promise.all([first, second]);
    expect(firstOverview).toBe(secondOverview);
    expect(firstOverview).toMatchObject({
      packageId: fixture.releases[0].packageId,
      version,
      availability: 'available',
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({
      kind: 'entries',
      projection: { totalCount: 1 },
    });
  });

  it('searches verified entry labels through the existing document cache', async () => {
    const fixture = await registryFixture(1);
    const release = fixture.releases[0];
    const fetchDocument = vi.fn(async () => exactJsonResponse(release.bytes));
    const session = createWorkshopConsumerReleaseContentSession({ handle: fixture.handle, fetch: fetchDocument, now: () => createdAt + 1 });
    const signal = new AbortController().signal;
    expect(await session.matchesEntries(release.packageId, version, 'CONSUMER', signal)).toBe(true);
    expect(await session.matchesEntries(release.packageId, version, 'verified', signal)).toBe(false);
    expect(fetchDocument).toHaveBeenCalledTimes(1);
    session.dispose();
    await expect(session.matchesEntries(release.packageId, version, 'CONSUMER', signal)).rejects.toThrow();
  });

  it('lets one singleflight consumer abort without cancelling the other', async () => {
    const fixture = await registryFixture(1);
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = session.open(fixture.releases[0].packageId, version, {
      signal: firstController.signal,
    });
    const second = session.open(fixture.releases[0].packageId, version, {
      signal: secondController.signal,
    });

    firstController.abort();
    await expect(first).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    await expect(second).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  });

  it('aborts the shared fetch only after its final consumer leaves, then retries', async () => {
    const fixture = await registryFixture(1);
    let underlyingSignal: AbortSignal | undefined;
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockImplementationOnce(async (_input, init) => {
        underlyingSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          underlyingSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      })
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = session.open(fixture.releases[0].packageId, version, {
      signal: firstController.signal,
    });
    const second = session.open(fixture.releases[0].packageId, version, {
      signal: secondController.signal,
    });

    firstController.abort();
    await expect(first).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    expect(underlyingSignal?.aborted).toBe(false);
    secondController.abort();
    await expect(second).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    expect(underlyingSignal?.aborted).toBe(true);

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
    expect(reportWorkshopClientFailure).not.toHaveBeenCalled();
  });

  it('rejects tampered bytes without caching and retries valid bytes', async () => {
    const fixture = await registryFixture(1);
    const tampered = Uint8Array.from(fixture.releases[0].bytes);
    tampered[tampered.byteLength - 2] ^= 1;
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockResolvedValueOnce(exactJsonResponse(tampered))
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID' });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
  });

  it('rejects authenticated unknown schemas and mismatched release facts', async () => {
    const fixture = await registryFixture(1);
    const unknownSchema = new TextEncoder().encode('{"schemaVersion":99}');
    const schemaHandle = handleWithReleaseLocator(
      fixture,
      await sha256Hex(unknownSchema),
      unknownSchema.byteLength,
    );
    const schemaSession = createWorkshopConsumerReleaseContentSession({
      handle: schemaHandle,
      fetch: async () => exactJsonResponse(unknownSchema),
      now: () => createdAt + 1,
    });
    await expect(schemaSession.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID' });
    await expect(schemaSession.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });

    const decoded = releaseDocumentWireSchemaV1.parse(JSON.parse(
      new TextDecoder().decode(fixture.releases[0].bytes),
    ));
    const mismatchedIdentity = await identifyReleaseDocument({
      ...decoded,
      summary: 'Authenticated bytes with mismatched duplicated Index facts',
    });
    const identityHandle = handleWithReleaseLocator(
      fixture,
      mismatchedIdentity.sha256,
      mismatchedIdentity.byteLength,
    );
    const identitySession = createWorkshopConsumerReleaseContentSession({
      handle: identityHandle,
      fetch: async () => exactJsonResponse(mismatchedIdentity.bytes),
      now: () => createdAt + 1,
    });
    await expect(identitySession.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID' });
    await expect(identitySession.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });

  it('keeps cached content readable after expiry and rejects uncached fetches', async () => {
    const fixture = await registryFixture(2);
    let now = expiresAt - 60_000;
    const fetchDocument = fixtureFetch(fixture);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => now,
    });
    await session.open(fixture.releases[0].packageId, version);
    const aborted = new AbortController();
    aborted.abort();
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
      { signal: aborted.signal },
    )).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );

    now = expiresAt;
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'readme', offset: 0 },
    )).resolves.toMatchObject({ kind: 'readme' });
    await expect(session.open(
      fixture.releases[1].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'SNAPSHOT_EXPIRED' });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  });

  it('does not commit an in-flight document that reaches signed expiry', async () => {
    const fixture = await registryFixture(1);
    let now = expiresAt - 60_000;
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => now,
    });
    const opening = session.open(fixture.releases[0].packageId, version);

    now = expiresAt;
    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    await expect(opening).rejects.toMatchObject({
      workerCode: 'SNAPSHOT_EXPIRED',
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });

  it('aborts a hung fetch at exact signed expiry with the expiry state', async () => {
    vi.useFakeTimers();
    try {
      const fixture = await registryFixture(1);
      let now = expiresAt - 1_000;
      const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
        async (_input, init) => new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        }),
      );
      const session = createWorkshopConsumerReleaseContentSession({
        handle: fixture.handle,
        fetch: fetchDocument,
        now: () => now,
      });
      const opening = session.open(fixture.releases[0].packageId, version);
      const expired = expect(opening).rejects.toMatchObject({
        workerCode: 'SNAPSHOT_EXPIRED',
      });

      now = expiresAt;
      await vi.advanceTimersByTimeAsync(1_000);
      await expired;
      expect(fetchDocument).toHaveBeenCalledTimes(1);
      await expect(session.query(
        fixture.releases[0].packageId,
        version,
        { kind: 'entries', offset: 0 },
      )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases a stalled slot at 30 seconds and retries the failed fetch', async () => {
    const fixture = await registryFixture(1);
    const deadlines: Array<() => void> = [];
    const scheduleTimeout = vi.fn((callback: () => void) => {
      deadlines.push(callback);
      return 1 as unknown as ReturnType<typeof setTimeout>;
    });
    const cancelTimeout = vi.fn();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockImplementationOnce(async (_input, init) => (
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        })
      ))
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
      scheduleTimeout,
      cancelTimeout,
    });
    const first = session.open(fixture.releases[0].packageId, version);
    expect(scheduleTimeout).toHaveBeenCalledWith(
      expect.any(Function),
      RELEASE_DOCUMENT_DEADLINE_MS,
    );

    deadlines[0]();
    await expect(first).rejects.toMatchObject({
      workerCode: 'RELEASE_DOCUMENT_INVALID',
      diagnostic: {
        stage: 'fetch', documentBytes: fixture.releases[0].bytes.byteLength,
        pendingDocumentCount: 1, cachedDocumentCount: 0,
        deadlineMs: RELEASE_DOCUMENT_DEADLINE_MS,
      },
    });
    expect(reportWorkshopClientFailure).toHaveBeenCalledTimes(1);
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
    expect(cancelTimeout).toHaveBeenCalled();
  });

  it('reports one shared failure with the original transport cause and known workload', async () => {
    const fixture = await registryFixture(1);
    const workshopPackage = fixture.handle.index.packages[0];
    if (workshopPackage.availability !== 'available') throw new Error('Expected available package fixture');
    workshopPackage.releases[0].counts.openingPresets = 3;
    const transport = new TypeError('Network connection lost');
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: async () => { throw transport; },
      now: () => createdAt + 1,
    });
    const results = await Promise.allSettled([
      session.open(fixture.releases[0].packageId, version),
      session.open(fixture.releases[0].packageId, version),
    ]);
    expect(results[0]).toMatchObject({ status: 'rejected', reason: {
      cause: { cause: { cause: transport } },
      diagnostic: {
        stage: 'fetch', packageId: fixture.releases[0].packageId, version,
        documentBytes: fixture.releases[0].bytes.byteLength,
        entryCount: 1, styleCount: 0, assetCount: 0,
        worldbookEntryCount: 0, characterEntryCount: 0, regexEntryCount: 1, openingPresetCount: 3,
        pendingDocumentCount: 1, pendingBytes: fixture.releases[0].bytes.byteLength,
        cachedDocumentCount: 0, cachedBytes: 0,
      },
    } });
    expect(reportWorkshopClientFailure).toHaveBeenCalledTimes(1);
    expect(reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.objectContaining({ workerCode: 'RELEASE_DOCUMENT_INVALID' }),
      { subsystem: 'registry', operation: 'load_release_document' },
    );
  });

  it('reads both available and yanked exact releases from the pinned Index', async () => {
    const fixture = await registryFixture(2, new Set([1]));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({ availability: 'available' });
    await expect(session.open(
      fixture.releases[1].packageId,
      version,
    )).resolves.toMatchObject({ availability: 'yanked' });
  });

  it('enforces six distinct pending documents and the shared closure byte budget', async () => {
    const fixture = await registryFixture(7);
    // Five such documents fit the shared closure budget and a sixth cannot.
    const documentCap = Math.floor(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / 5);
    const largeIndex: RegistryIndex = {
      ...fixture.handle.index,
      packages: fixture.handle.index.packages.map((workshopPackage) => (
        workshopPackage.availability === 'withdrawn'
          ? workshopPackage
          : {
              ...workshopPackage,
              releases: workshopPackage.releases.map((release) => ({
                ...release,
                releaseDocument: {
                  ...release.releaseDocument,
                  byteLength: documentCap,
                },
              })),
            }
      )),
    };
    const largeHandle: WorkshopRegistrySnapshotHandle = Object.freeze({
      ...fixture.handle,
      index: largeIndex,
    });
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('aborted', 'AbortError')),
          { once: true },
        );
      }),
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: largeHandle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    // Five reservations at the per-document cap fill the shared byte budget, so
    // the sixth is refused before any fetch.
    const controllers = Array.from({ length: 6 }, () => new AbortController());
    const opening = fixture.releases.slice(0, 5).map((release, index) => (
      session.open(release.packageId, version, {
        signal: controllers[index].signal,
      })
    ));

    await expect(session.open(
      fixture.releases[5].packageId,
      version,
      { signal: controllers[5].signal },
    )).rejects.toMatchObject({
      workerCode: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    });
    expect(fetchDocument).toHaveBeenCalledTimes(5);
    controllers.forEach((controller) => controller.abort());
    await Promise.allSettled(opening);

    const normalFixture = await registryFixture(7);
    const pendingFetch = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('aborted', 'AbortError')),
          { once: true },
        );
      }),
    );
    const pendingSession = createWorkshopConsumerReleaseContentSession({
      handle: normalFixture.handle,
      fetch: pendingFetch,
      now: () => createdAt + 1,
    });
    const pendingControllers = Array.from(
      { length: 6 },
      () => new AbortController(),
    );
    const six = normalFixture.releases.slice(0, 6).map((release, index) => (
      pendingSession.open(release.packageId, version, {
        signal: pendingControllers[index].signal,
      })
    ));
    await expect(pendingSession.open(
      normalFixture.releases[6].packageId,
      version,
    )).rejects.toMatchObject({
      workerCode: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    });
    expect(pendingFetch).toHaveBeenCalledTimes(6);
    pendingControllers.forEach((controller) => controller.abort());
    await Promise.allSettled(six);
  });

  it('evicts cached LRU bytes before reserving the shared closure byte budget', async () => {
    // Five such documents fit the shared closure budget and a sixth cannot.
    const documentCap = Math.floor(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / 5);
    const fixture = await registryFixture(
      6,
      new Set(),
      new Map([
        [0, 6 * 1_024 * 1_024],
        ...Array.from({ length: 5 }, (_, index) => (
          [index + 1, documentCap - (128 * 1_024)] as const
        )),
      ]),
    );
    const reservedIndex: RegistryIndex = {
      ...fixture.handle.index,
      packages: fixture.handle.index.packages.map((workshopPackage) => (
        workshopPackage.availability === 'withdrawn'
          ? workshopPackage
          : {
              ...workshopPackage,
              releases: workshopPackage.releases.map((release) => ({
                ...release,
                releaseDocument: workshopPackage.packageId
                  === fixture.releases[0].packageId
                  ? release.releaseDocument
                  : {
                      ...release.releaseDocument,
                      byteLength: documentCap - (128 * 1_024),
                    },
              })),
            }
      )),
    };
    const handle: WorkshopRegistrySnapshotHandle = Object.freeze({
      ...fixture.handle,
      index: reservedIndex,
    });
    const controllers = Array.from({ length: 5 }, () => new AbortController());
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (input, init) => {
        if (input.toString() === fixture.releases[0].url) {
          return exactJsonResponse(fixture.releases[0].bytes);
        }
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      },
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    await session.open(fixture.releases[0].packageId, version);

    const pending = fixture.releases.slice(1).map((release, index) => (
      session.open(release.packageId, version, {
        signal: controllers[index].signal,
      })
    ));
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    expect(fetchDocument).toHaveBeenCalledTimes(6);
    controllers.forEach((controller) => controller.abort());
    await Promise.allSettled(pending);
  });

  it('uses a four-document LRU and clears active work on disposal', async () => {
    const fixture = await registryFixture(5);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });
    for (const release of fixture.releases) {
      await session.open(release.packageId, version);
    }
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    await expect(session.query(
      fixture.releases[4].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({ kind: 'entries' });

    const pendingFixture = await registryFixture(1);
    let capturedSignal: AbortSignal | undefined;
    const pendingSession = createWorkshopConsumerReleaseContentSession({
      handle: pendingFixture.handle,
      fetch: async (_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      },
      now: () => createdAt + 1,
    });
    const opening = pendingSession.open(
      pendingFixture.releases[0].packageId,
      version,
    );
    pendingSession.dispose();
    expect(capturedSignal?.aborted).toBe(true);
    await expect(opening).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
  });

  it('touches a queried document before selecting the next LRU victim', async () => {
    const fixture = await registryFixture(5);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });
    for (const release of fixture.releases.slice(0, 4)) {
      await session.open(release.packageId, version);
    }
    await session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    );
    await session.open(fixture.releases[4].packageId, version);

    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({ kind: 'entries' });
    await expect(session.query(
      fixture.releases[1].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });
});


it('reads opening details from the verified cached release without confusing runtime entry IDs', async () => {
  const fixture = await registryFixture(1);
  const release = fixture.releases[0];
  const document = decodeReleaseDocumentWire(JSON.parse(new TextDecoder().decode(release.bytes)));
  const sharedId = entryId(1);
  document.openingPresets = {
    [sharedId]: { displayName: '狐族开局', scope: 'partial', values: { protagonist: { race: '狐族' } } },
  };
  document.ordering.openingPresetOrder = [sharedId];
  // The read model carries every current ordering, so it identifies as a current-version document.
  const identity = await identifyReleaseDocument({ ...document, contentVersion: 2 });
  const pinned = handleWithReleaseLocator(fixture, identity.sha256, identity.byteLength);
  const handle = { ...pinned, index: { ...pinned.index, packages: pinned.index.packages.map((pkg) => (
    pkg.availability === 'withdrawn' ? pkg : { ...pkg, releases: pkg.releases.map((item) => ({ ...item, counts: { ...item.counts, openingPresets: 1 } })) }
  )) } };
  const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(async () => exactJsonResponse(identity.bytes));
  const session = createWorkshopConsumerReleaseContentSession({ handle, fetch: fetchDocument, now: () => createdAt + 1 });
  try {
    await expect(session.open(release.packageId, version)).resolves.toMatchObject({ openingPresets: [{ entryId: sharedId, displayName: '狐族开局' }] });
    await expect(session.query(release.packageId, version, { kind: 'entry-detail', entryId: sharedId, offset: 0, collection: 'opening-presets' })).resolves.toMatchObject({
      projection: { presentation: 'opening-preset', preset: document.openingPresets[sharedId] },
    });
    await expect(session.query(release.packageId, version, { kind: 'entry-detail', entryId: sharedId, offset: 0 })).resolves.toMatchObject({
      projection: { presentation: 'source', kind: 'regex' },
    });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  } finally { session.dispose(); }
});

describe('search completion and cache eviction', () => {
  it('returns every verified search result when six simultaneous loads exceed the four-document LRU', async () => {
    const fixture = await registryFixture(6);
    const digest = nativeSubtleForTest().digest.bind(nativeSubtleForTest());
    const completions: (() => void)[] = [];
    const digestSpy = vi.spyOn(nativeSubtleForTest(), 'digest').mockImplementation(async (...args) => {
      const result = await digest(...args);
      return new Promise<ArrayBuffer>(resolve => {
        completions.push(() => resolve(result));
        if (completions.length === 6) completions.forEach(complete => complete());
      });
    });
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle, now: () => createdAt + 1,
      fetch: async (url) => exactJsonResponse(fixture.releases.find(release => release.url === String(url))!.bytes),
    });
    try {
      expect(await Promise.all(fixture.releases.map(release => session.matchesEntries(release.packageId, version, 'CONSUMER', new AbortController().signal)))).toEqual(Array(6).fill(true));
    } finally { digestSpy.mockRestore(); session.dispose(); }
  });
});
