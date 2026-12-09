import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import type { RuntimeCache } from '@daoyuan/cache/contracts';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  downloadRankingSnapshotCodec,
} from '@daoyuan/registry/domain';

import {
  DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS,
  createDownloadRankingService,
} from './download-rankings';
import type { MaterializedRegistrySnapshot } from './materialized/registry-reader';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const alphaPackageId = `mod:${publisherId}.alpha`;
const betaPackageId = `mod:${publisherId}.beta`;
const allYankedPackageId = `mod:${publisherId}.yanked`;
const withdrawnPackageId = `mod:${publisherId}.withdrawn`;
const sha = (character: string) => character.repeat(64);
const authorityNow = Date.parse('2026-07-24T12:00:00.000Z');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function release(
  recordId: string,
  availability: 'available' | 'yanked',
) {
  return {
    version: '1.0.0',
    availability,
    displayName: 'Release 1.0.0',
    summary: 'Download ranking fixture',
    tags: ['story'],
    publishedAt: '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname: `packages/${recordId}/releases/1.0.0/release-document.json`,
      sha256: sha('b'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha('c'),
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    thumbnail: null,
  } as const;
}

function availablePackage(
  packageId: string,
  recordId: string,
  availability: 'available' | 'yanked',
) {
  return {
    packageId,
    type: 'mod',
    availability: 'available',
    publisher: {
      publisherId,
      currentDisplayName: 'Fixture publisher',
      currentAvatarUrl: null,
    },
    releases: [release(recordId, availability)],
  } as const;
}

function registrySnapshot(): MaterializedRegistrySnapshot {
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: [
      availablePackage(
        alphaPackageId,
        '018f0000-0000-7000-8000-000000000001',
        'available',
      ),
      availablePackage(
        betaPackageId,
        '018f0000-0000-7000-8000-000000000002',
        'available',
      ),
      {
        packageId: withdrawnPackageId,
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('d') },
          dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
          conflicts: {},
        }],
      },
      availablePackage(
        allYankedPackageId,
        '018f0000-0000-7000-8000-000000000003',
        'yanked',
      ),
    ],
  });
  const indexSha256 = sha('e');
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 1,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  });
  return Object.freeze({ descriptor, index });
}

function createFixture(options: Readonly<{
  cache?: RuntimeCache;
  cacheValue?: unknown;
  cacheGetError?: Error;
  cacheSetError?: Error;
  now?: () => number;
}> = {}) {
  const snapshot = registrySnapshot();
  const counts = {
    record: vi.fn(),
    readSnapshot: vi.fn(async () => {
      return {
        asOf: new Date(authorityNow).toISOString(),
        counts: new Map([
          [alphaPackageId, 5],
          [betaPackageId, 5],
          [allYankedPackageId, 9],
          [withdrawnPackageId, 100],
        ]),
      };
    }),
  };
  let cacheValue = options.cacheValue;
  const cache = {
    get: vi.fn(options.cache?.get ?? (async () => {
      if (options.cacheGetError) throw options.cacheGetError;
      return cacheValue ?? null;
    })),
    set: vi.fn(options.cache?.set ?? (async (_key, value) => {
      if (options.cacheSetError) throw options.cacheSetError;
      cacheValue = value;
    })),
  };
  const backgroundTasks: Array<() => Promise<void>> = [];
  const loadRegistry = vi.fn(async () => snapshot);
  const readCurrent = vi.fn(async () => ({
    indexSha256: snapshot.descriptor.indexSha256,
    hasVerifiedIndex: false,
    loadSnapshot: loadRegistry,
  }));
  const service = createDownloadRankingService({
    environment: 'preview',
    readCurrent,
    counts,
    cache,
    background: {
      schedule(task) {
        backgroundTasks.push(task);
      },
    },
    now: options.now ?? (() => authorityNow),
  });
  return {
    backgroundTasks,
    cache,
    counts,
    loadRegistry,
    readCurrent,
    service,
    snapshot,
  };
}

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: vi.fn(),
}));
beforeEach(() => { vi.mocked(reportWorkshopFailure).mockClear(); });

describe('download ranking service', () => {
  it('serves pages and counts from a fresh projection for the authenticated Index', async () => {
    const cacheValue = downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow).toISOString(),
      registryIdentity: registrySnapshot().descriptor.indexSha256,
      rankedPackageIds: [alphaPackageId],
      visiblePackageCounts: { [alphaPackageId]: 7 },
    });
    const fixture = createFixture({ cacheValue });
    expect((await fixture.service.readPackage(alphaPackageId)).data.downloadCount).toBe(7);
    expect((await fixture.service.readPackages([alphaPackageId, betaPackageId])).data.items)
      .toEqual([{ packageId: alphaPackageId, downloadCount: 7 }]);
    expect((await fixture.service.readPage({ pageNumber: 1, pageSize: 1 })).data.items)
      .toEqual([{ rank: 1, packageId: alphaPackageId, downloadCount: 7 }]);
    expect(fixture.loadRegistry).not.toHaveBeenCalled();
    expect(fixture.counts.readSnapshot).not.toHaveBeenCalled();

    fixture.snapshot.descriptor.indexSha256 = sha('f');
    expect((await fixture.service.readPackage(alphaPackageId)).data.downloadCount).toBe(5);
    expect(fixture.loadRegistry).toHaveBeenCalledOnce();
    expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce();
  });

  it('preserves a Registry failure and its phase before reading the count authority', async () => {
    const fixture = createFixture();
    const error = Object.assign(new Error('private provider URL and token'), {
      code: 'ECONNRESET',
    });
    fixture.readCurrent.mockRejectedValueOnce(error);

    await expect(fixture.service.readPackages([alphaPackageId])).rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_read', classification: 'network_connection', code: 'ECONNRESET',
      durationMs: expect.any(Number),
    });
    expect(fixture.counts.readSnapshot).not.toHaveBeenCalled();
  });

  it('sorts the current public projection and keeps all-yanked counts off the main ranking', async () => {
    const fixture = createFixture();
    const page = await fixture.service.readPage({
      pageNumber: 1,
      pageSize: 100,
    });

    expect(page.data).toEqual({
      asOf: new Date(authorityNow).toISOString(),
      pn: 1,
      ps: 100,
      totalItems: 2,
      items: [
        { rank: 1, packageId: alphaPackageId, downloadCount: 5 },
        { rank: 2, packageId: betaPackageId, downloadCount: 5 },
      ],
    });
    expect(page.cache.sharedMaxAgeSeconds)
      .toBe(DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS);
    expect(fixture.backgroundTasks).toHaveLength(1);
    await fixture.backgroundTasks[0]?.();
    expect(fixture.cache.set).toHaveBeenCalledWith(
      `workshop:artifact-download-rankings:v1:schema-2:preview:${registrySnapshot().descriptor.indexSha256}`,
      expect.objectContaining({ schemaVersion: 2 }),
      expect.objectContaining({
        ttl: DOWNLOAD_RANKING_MAX_SHARED_AGE_SECONDS,
        tags: ['workshop-artifact-download-rankings:v1:preview'],
      }),
    );
    await expect(fixture.service.readPackage(allYankedPackageId))
      .resolves.toMatchObject({
        data: { packageId: allYankedPackageId, downloadCount: 9 },
      });
    await expect(fixture.service.readPackage(withdrawnPackageId))
      .rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(fixture.service.readPackages([
      alphaPackageId,
      allYankedPackageId,
      withdrawnPackageId,
    ].sort())).resolves.toMatchObject({
      data: {
        items: [
          { packageId: alphaPackageId, downloadCount: 5 },
          { packageId: allYankedPackageId, downloadCount: 9 },
        ].sort((left, right) => left.packageId.localeCompare(right.packageId, 'en')),
      },
    });
  });

  it('serves one decoded current cache snapshot without reading the authority', async () => {
    const registry = registrySnapshot();
    const cached = downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow).toISOString(),
      registryIdentity: registry.descriptor.indexSha256,
      rankedPackageIds: [betaPackageId],
      visiblePackageCounts: {
        [betaPackageId]: 3,
      },
    });
    const fixture = createFixture({ cacheValue: cached });
    const page = await fixture.service.readPage({ pageNumber: 1, pageSize: 1 });

    expect(page.data.items).toEqual([
      { rank: 1, packageId: betaPackageId, downloadCount: 3 },
    ]);
    expect(fixture.counts.readSnapshot).not.toHaveBeenCalled();
    expect(fixture.backgroundTasks).toHaveLength(0);
  });

  it('validates a cached snapshot once and reads the cache again only after it goes stale', async () => {
    const cached = downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow).toISOString(),
      registryIdentity: registrySnapshot().descriptor.indexSha256,
      rankedPackageIds: [betaPackageId],
      visiblePackageCounts: { [betaPackageId]: 3 },
    });
    let nowMs = authorityNow;
    const fixture = createFixture({ cacheValue: cached, now: () => nowMs });

    await fixture.service.readPage({ pageNumber: 1, pageSize: 1 });
    nowMs += 10_000;
    await expect(fixture.service.readPackage(betaPackageId)).resolves.toMatchObject({
      data: { downloadCount: 3 },
      cache: { sharedMaxAgeSeconds: 1 },
    });
    expect(fixture.cache.get).toHaveBeenCalledOnce();

    nowMs += 1;
    await expect(fixture.service.readPackage(betaPackageId)).resolves.toMatchObject({
      data: { downloadCount: 5 },
    });
    expect(fixture.cache.get).toHaveBeenCalledTimes(2);
    expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce();
  });

  it.each([
    ['previous cache shape', {
      schemaVersion: 1,
      data: {
        asOf: new Date(authorityNow).toISOString(),
        registryIdentity: registrySnapshot().descriptor.indexSha256,
        rankedItems: [],
        visiblePackageCounts: {},
      },
    }],
    ['wrong Registry identity', downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow).toISOString(),
      registryIdentity: sha('f'),
      rankedPackageIds: [],
      visiblePackageCounts: {},
    })],
  ])('fails %s closed and reads the durable authority', async (_name, cacheValue) => {
    const fixture = createFixture({ cacheValue });
    await fixture.service.readPage({ pageNumber: 1, pageSize: 1 });
    expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce();
  });

  it('falls through Runtime Cache read/write failures without changing the response', async () => {
    const cacheGetError = new Error('cache get unavailable');
    const cacheSetError = new Error('cache set unavailable');
    const fixture = createFixture({ cacheGetError, cacheSetError });
    const page = await fixture.service.readPage({ pageNumber: 2, pageSize: 1 });
    expect(page.data.items).toEqual([
      { rank: 2, packageId: betaPackageId, downloadCount: 5 },
    ]);
    await expect(fixture.backgroundTasks[0]?.()).resolves.toBeUndefined();
    // The isolate keeps the fresh projection it served.
    await fixture.service.readPackage(betaPackageId);
    expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce();
  });

  it('lets a failure after the cache read reach its caller instead of reporting it as a cache failure', async () => {
    const clockFailure = new TypeError('clock unavailable');
    let reads = 0;
    const fixture = createFixture({
      now: () => {
        reads += 1;
        // The first read decides the isolate's remembered snapshot; the next follows the cache read.
        if (reads === 2) throw clockFailure;
        return authorityNow;
      },
    });

    await expect(fixture.service.readPage({ pageNumber: 1, pageSize: 1 })).rejects.toBe(clockFailure);
    expect(reportWorkshopFailure).not.toHaveBeenCalled();
  });

  it('reports Runtime Cache read and write failures as warnings', async () => {
    const cacheGetError = new Error('cache get unavailable');
    const cacheSetError = new Error('cache set unavailable');
    const fixture = createFixture({ cacheGetError, cacheSetError });
    await fixture.service.readPage({ pageNumber: 2, pageSize: 1 });
    await fixture.backgroundTasks[0]?.();

    expect(vi.mocked(reportWorkshopFailure).mock.calls).toEqual([
      [cacheGetError, expect.objectContaining({ level: 'warning', subsystem: 'registry', operation: 'read_download_rankings_cache' })],
      [cacheSetError, expect.objectContaining({ level: 'warning', subsystem: 'registry', operation: 'write_download_rankings_cache' })],
    ]);
  });

  it.each([
    ['fresh at the last whole shared second', 10_000, false, 1],
    ['inside the final partial shared second', 10_500, true, 0],
    ['at the four-second safety headroom', 11_000, true, 0],
    ['at the complete authority budget', 15_000, true, 0],
    ['future authority timestamp', -1, true, 11],
  ] as const)('%s evaluates freshness after the cache lookup', async (_name, ageMs, misses, ttl) => {
    const cached = downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow).toISOString(),
      registryIdentity: registrySnapshot().descriptor.indexSha256,
      rankedPackageIds: [betaPackageId],
      visiblePackageCounts: { [betaPackageId]: 3 },
    });
    let nowMs = authorityNow + ageMs - 1_000;
    const fixture = createFixture({ now: () => nowMs });
    fixture.cache.get.mockImplementationOnce(async () => {
      nowMs += 1_000;
      return cached;
    });
    const page = await fixture.service.readPage({ pageNumber: 1, pageSize: 1 });
    expect(fixture.counts.readSnapshot).toHaveBeenCalledTimes(misses ? 1 : 0);
    expect(page.cache.sharedMaxAgeSeconds).toBe(ttl);
  });

  it('rejects an internally inconsistent cached ranking and rechecks a changed Registry identity', async () => {
    const cached = {
      schemaVersion: 2,
      data: {
        asOf: new Date(authorityNow).toISOString(),
        registryIdentity: registrySnapshot().descriptor.indexSha256,
        rankedPackageIds: [betaPackageId],
        visiblePackageCounts: { [alphaPackageId]: 99 },
      },
    };
    const fixture = createFixture({ cacheValue: cached });
    await fixture.service.readPackage(betaPackageId);
    expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce();
    fixture.snapshot.descriptor.indexSha256 = sha('f');
    await fixture.service.readPackage(betaPackageId);
    expect(fixture.counts.readSnapshot).toHaveBeenCalledTimes(2);
    expect(fixture.cache.get.mock.calls[0]).not.toEqual(fixture.cache.get.mock.calls[1]);
  });

  it('serves and caches a second request while the first authority read is still pending', async () => {
    const fixture = createFixture();
    let rejectFirst!: (cause: Error) => void;
    fixture.counts.readSnapshot.mockReturnValueOnce(new Promise<never>((_resolve, reject) => {
      rejectFirst = reject;
    }));
    const first = fixture.service.readPage({ pageNumber: 1, pageSize: 1 });
    await vi.waitFor(() => expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce());
    await expect(fixture.service.readPackage(alphaPackageId)).resolves.toMatchObject({
      data: { downloadCount: 5 },
    });

    const canceled = new DOMException('Request canceled', 'AbortError');
    rejectFirst(canceled);
    await expect(first).rejects.toBe(canceled);
    await expect(fixture.service.readPackages([alphaPackageId])).resolves.toMatchObject({
      data: { items: [{ packageId: alphaPackageId, downloadCount: 5 }] },
    });
    expect(fixture.counts.readSnapshot).toHaveBeenCalledTimes(2);
    expect(fixture.cache.get).toHaveBeenCalledTimes(2);
  });

  it('keeps the Redis fill when an older Runtime Cache hit arrives last', async () => {
    const fixture = createFixture();
    const delayedHit = deferred<unknown>();
    fixture.cache.get.mockReturnValueOnce(delayedHit.promise);
    const first = fixture.service.readPackage(alphaPackageId);
    await vi.waitFor(() => expect(fixture.cache.get).toHaveBeenCalledOnce());
    await fixture.service.readPackage(alphaPackageId);
    delayedHit.resolve(downloadRankingSnapshotCodec.encode({
      asOf: new Date(authorityNow - 1).toISOString(),
      registryIdentity: fixture.snapshot.descriptor.indexSha256,
      rankedPackageIds: [alphaPackageId],
      visiblePackageCounts: { [alphaPackageId]: 4 },
    }));

    expect((await first).data.downloadCount).toBe(5);
    expect((await fixture.service.readPackage(alphaPackageId)).data.downloadCount).toBe(5);
  });

  it.each([1_000, 0])('keeps the increment when a Redis reply %i ms older arrives last', async (ageMs) => {
    const fixture = createFixture();
    const older = deferred<Awaited<ReturnType<typeof fixture.counts.readSnapshot>>>();
    fixture.counts.readSnapshot.mockReturnValueOnce(older.promise);
    const first = fixture.service.readPackage(alphaPackageId);
    await vi.waitFor(() => expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce());
    await fixture.service.readPackage(alphaPackageId);
    older.resolve({ asOf: new Date(authorityNow - ageMs).toISOString(), counts: new Map([[alphaPackageId, 4]]) });

    expect((await first).data.downloadCount).toBe(5);
    expect((await fixture.service.readPackage(alphaPackageId)).data.downloadCount).toBe(5);
    expect(fixture.backgroundTasks).toHaveLength(1);
    await fixture.backgroundTasks[0]!();
    const cold = createFixture({ cache: fixture.cache });
    expect((await cold.service.readPackage(alphaPackageId)).data.downloadCount).toBe(5);
    expect(cold.counts.readSnapshot).not.toHaveBeenCalled();
  });

  it('skips the superseded background write and caches the newer count once', async () => {
    const fixture = createFixture();
    const increment = deferred<Awaited<ReturnType<typeof fixture.counts.readSnapshot>>>();
    fixture.counts.readSnapshot.mockReturnValueOnce(increment.promise);
    const second = fixture.service.readPackage(alphaPackageId);
    await vi.waitFor(() => expect(fixture.counts.readSnapshot).toHaveBeenCalledOnce());

    const asOf = new Date(authorityNow).toISOString();
    fixture.counts.readSnapshot.mockResolvedValueOnce({ asOf, counts: new Map([[alphaPackageId, 4]]) });
    await fixture.service.readPackage(alphaPackageId);
    increment.resolve({ asOf, counts: new Map([[alphaPackageId, 5]]) });
    await second;

    await fixture.backgroundTasks[0]!();
    expect(fixture.cache.set).not.toHaveBeenCalled();
    await fixture.backgroundTasks[1]!();
    expect(fixture.cache.set.mock.calls.map(([, envelope]) => envelope)).toMatchObject([
      { data: { visiblePackageCounts: { [alphaPackageId]: 5 } } },
    ]);
  });

  it('rejects unsafe paging before reading Registry or counts', async () => {
    const fixture = createFixture();
    await expect(fixture.service.readPage({
      pageNumber: Number.MAX_SAFE_INTEGER,
      pageSize: 100,
    })).rejects.toBeInstanceOf(TypeError);
    expect(fixture.readCurrent).not.toHaveBeenCalled();
    expect(fixture.counts.readSnapshot).not.toHaveBeenCalled();
  });
});
