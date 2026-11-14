import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  downloadRankingPageCodec,
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
  registryDownloadRankingsApiPath,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@daoyuan/registry/domain';
import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import type {
  DownloadRankingService,
  DownloadRankingSnapshotRead,
} from '@daoyuan/registry/server/download-rankings';
import { createRedisArtifactDownloadCounts } from '@daoyuan/registry/server/artifact-download-metrics';
import { createDownloadRankingService } from '@daoyuan/registry/server/download-rankings';
import type { MaterializedRegistryReader } from '@daoyuan/registry/server/materialized/registry-reader';
import { sanitizedWorkshopFailureSchema } from '@daoyuan/workshop-observability/failure/contract';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';
import {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { createDownloadRankingHttpHandlers } from './download-ranking-handler';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.ranking`;
const asOf = '2026-07-24T12:00:00.000Z';
const cache = Object.freeze({
  snapshot: {
    asOf,
    registryIdentity: 'b'.repeat(64),
    rankedPackageIds: [packageId],
    visiblePackageCounts: { [packageId]: 4 },
  },
  sharedMaxAgeSeconds: 11,
  authorityAgeSeconds: 0,
  cacheTag: 'workshop-artifact-download-rankings:v1:preview',
}) satisfies DownloadRankingSnapshotRead;

function createFixture() {
  const service = {
    readPage: vi.fn(async ({ pageNumber, pageSize }) => ({
      data: {
        asOf,
        pn: pageNumber,
        ps: pageSize,
        totalItems: 1,
        items: [{ rank: 1, packageId, downloadCount: 4 }],
      },
      cache,
    })),
    readPackage: vi.fn(async (targetPackageId: string) => ({
      data: { asOf, packageId: targetPackageId, downloadCount: 4 },
      cache,
    })),
    readPackages: vi.fn(async (targetPackageIds: readonly string[]) => ({
      data: {
        asOf,
        items: targetPackageIds.map((targetPackageId) => ({
          packageId: targetPackageId,
          downloadCount: 4,
        })),
      },
      cache,
    })),
  } satisfies DownloadRankingService;
  return {
    service,
    handlers: createDownloadRankingHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      service,
    }),
  };
}

describe('download ranking HTTP handlers', () => {
  it('returns the canonical page Envelope and public propagation headers', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.rankings(new Request(
      `https://workshop.example${registryDownloadRankingsApiPath}?ps=20&pn=2`,
    ));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control'))
      .toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('cloudflare-cdn-cache-control'))
      .toBe('public, s-maxage=11');
    expect(downloadRankingPageCodec.decode(await response.json()).data)
      .toMatchObject({ pn: 2, ps: 20, totalItems: 1 });
  });

  it('uses identical HEAD status/cache semantics without a body', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.rankings(new Request(
      `https://workshop.example${registryDownloadRankingsApiPath}?ps=20&pn=2`,
      { method: 'HEAD' },
    ));
    expect(response.status).toBe(200);
    expect(response.headers.get('cloudflare-cdn-cache-control'))
      .toBe('public, s-maxage=11');
    await expect(response.text()).resolves.toBe('');
  });

  it.each([
    '?ps=20',
    '?pn=1',
    '?ps=020&pn=1',
    '?ps=0&pn=1',
    '?ps=101&pn=1',
    '?ps=20&pn=01',
    '?ps=20&pn=1&sort=total',
    '?ps=20&ps=20&pn=1',
    '?ps=20&pn=900719925474100',
  ])('rejects non-canonical paging %s before reading the service', async (query) => {
    const fixture = createFixture();
    const response = await fixture.handlers.rankings(new Request(
      `https://workshop.example${registryDownloadRankingsApiPath}${query}`,
    ));
    expect(response.status).toBe(400);
    expect(fixture.service.readPage).not.toHaveBeenCalled();
  });

  it('rejects an alias path before reading the service', async () => {
    const fixture = createFixture();
    const response = await fixture.handlers.rankings(new Request(
      `https://workshop.example/workshop/api/registry/downloads//rankings?ps=20&pn=1`,
    ));
    expect(response.status).toBe(400);
    expect(fixture.service.readPage).not.toHaveBeenCalled();
  });

  it('returns a canonical package count and rejects path/query aliases', async () => {
    const fixture = createFixture();
    const canonicalPath = registryPackageDownloadCountApiPath(packageId);
    const response = await fixture.handlers.packageCount(
      new Request(`https://workshop.example${canonicalPath}`),
      Promise.resolve({ packageId }),
    );
    expect(response.status).toBe(200);
    expect(packageDownloadCountCodec.decode(await response.json()).data)
      .toEqual({ asOf, packageId, downloadCount: 4 });

    const query = await fixture.handlers.packageCount(
      new Request(`https://workshop.example${canonicalPath}?period=day`),
      Promise.resolve({ packageId }),
    );
    expect(query.status).toBe(400);

    const alias = await fixture.handlers.packageCount(
      new Request(`https://workshop.example${canonicalPath}/`),
      Promise.resolve({ packageId }),
    );
    expect(alias.status).toBe(400);
  });

  it('returns one canonical count projection for a directory package selection', async () => {
    const fixture = createFixture();
    const secondPackageId = `mod:${publisherId}.second`;
    const pathname = registryPackageDownloadCountsApiUrl([
      secondPackageId,
      packageId,
    ]);
    const response = await fixture.handlers.packageCounts(new Request(
      `https://workshop.example${pathname}`,
    ));

    expect(response.status).toBe(200);
    expect(packageDownloadCountsCodec.decode(await response.json()).data.items)
      .toEqual([
        { packageId, downloadCount: 4 },
        { packageId: secondPackageId, downloadCount: 4 },
      ]);
    expect(fixture.service.readPackages).toHaveBeenCalledWith([
      packageId,
      secondPackageId,
    ]);
  });

  it.each([
    '',
    '?packageId=invalid',
    `?packageId=${encodeURIComponent(packageId)}&packageId=${encodeURIComponent(packageId)}`,
    `?packageId=${encodeURIComponent(packageId)}&extra=1`,
  ])('rejects a non-canonical package count selection %s', async (query) => {
    const fixture = createFixture();
    const response = await fixture.handlers.packageCounts(new Request(
      `https://workshop.example/workshop/api/registry/downloads/counts${query}`,
    ));
    expect(response.status).toBe(400);
    expect(fixture.service.readPackages).not.toHaveBeenCalled();
  });

  it('fails closed before runtime service access when the zone is disabled', async () => {
    const fixture = createFixture();
    const handlers = createDownloadRankingHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      service: fixture.service,
    });
    const response = await handlers.rankings(new Request(
      `https://workshop.example${registryDownloadRankingsApiPath}?ps=20&pn=1`,
    ));
    expect(response.status).toBe(404);
    expect(fixture.service.readPage).not.toHaveBeenCalled();
  });
});

function createAuthorityHandlers(options: Readonly<{
  evaluate: () => Promise<unknown>;
  loadRegistry?: MaterializedRegistryReader;
}>) {
  const identity = 'c'.repeat(64);
  const counts = createRedisArtifactDownloadCounts({
    environment: 'preview',
    redis: { createScript: () => ({ execute: options.evaluate }) },
  });
  const service = createDownloadRankingService({
    environment: 'preview',
    loadRegistry: options.loadRegistry ?? (async () => ({
      descriptor: registrySnapshotDescriptorWireSchemaV1.parse({
        schemaVersion: 1,
        trustDomain: 'preview',
        generation: '42',
        createdAt: '2026-07-20T00:00:00.000Z',
        expiresAt: '2026-07-27T00:00:00.000Z',
        contentBaseUrl: 'https://workshop-content.example/',
        indexPath: `workshop-static/registry/v1/indexes/${identity}.json`,
        indexSha256: identity,
        indexByteLength: 1,
        signature: {
          algorithm: 'Ed25519',
          keyId: 'preview-registry-v1',
          value: 'A'.repeat(86),
        },
      }),
      index: decodeRegistryIndexWire({ schemaVersion: 1, cardManifests: [], packages: [] }),
    })),
    counts,
    cache: { get: async () => null, set: async () => undefined },
    background: { schedule: () => undefined },
    now: () => Date.parse(asOf),
  });
  return createDownloadRankingHttpHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    service,
  });
}

describe('download count failure tracing', () => {
  beforeAll(() => configureWorkshopServerObservability());
  beforeEach(() => {
    installWorkshopFailureReporter((error, context) => (
      reportWorkshopServerFailure(error, 'cloudflare-worker', context, 'test')
    ));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function captureFailures() {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    return () => output.mock.calls.map(([serialized]) => {
      const { exception, ...failure } = JSON.parse(serialized as string) as Record<string, unknown>;
      return { ...sanitizedWorkshopFailureSchema.parse(failure), exception };
    });
  }

  function countsRequest() {
    return new Request(`https://private-host.example${registryPackageDownloadCountsApiUrl([packageId])}`, {
      headers: { authorization: 'Bearer private-token', cookie: 'private-cookie' },
    });
  }

  it('correlates each concurrent HTTP failure to a shared Redis timeout and recovers on the next read', async () => {
    vi.useFakeTimers();
    const failures = captureFailures();
    let rejectSnapshot: ((cause: unknown) => void) | undefined;
    const snapshotRead = new Promise<never>((_resolve, reject) => {
      rejectSnapshot = reject;
    });
    const evaluate = vi.fn<() => Promise<unknown>>()
      .mockReturnValueOnce(snapshotRead)
      .mockResolvedValue(JSON.stringify({
        schemaVersion: 1,
        data: { kind: 'snapshot', redisNowMs: Date.parse(asOf), counts: [] },
      }));
    const handlers = createAuthorityHandlers({ evaluate });
    const pending = Promise.all([
      handlers.packageCounts(countsRequest()),
      handlers.packageCounts(countsRequest()),
    ]);

    await vi.advanceTimersByTimeAsync(0);
    if (!rejectSnapshot) throw new Error('Snapshot read did not start');
    rejectSnapshot(new DOMException('Redis operation timed out', 'TimeoutError'));
    const responses = await pending;
    const logs = failures();

    expect(evaluate).toHaveBeenCalledOnce();
    expect(logs).toHaveLength(2);
    const ids = responses.map((response) => readWorkshopFailureId(response.headers));
    expect(new Set(ids).size).toBe(2);
    for (const response of responses) {
      expect(response.status).toBe(503);
      expect(response.headers.get('cache-control')).toContain('no-store');
      const failure = logs.find(({ failureId }) => failureId === readWorkshopFailureId(response.headers));
      expect(failure).toMatchObject({
        boundary: 'http',
        subsystem: 'registry',
        operation: 'get_package_counts',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
        error: {
          phase: 'download_counts_snapshot',
          classification: 'network_timeout',
          code: 'WORKSHOP_ARTIFACT_REDIS_TIMEOUT',
          durationMs: expect.any(Number),
        },
      });
      expect(JSON.stringify(failure?.exception)).toContain('WORKSHOP_ARTIFACT_REDIS_TIMEOUT');
      expect(await response.json()).toEqual({
        schemaVersion: 1,
        data: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The Workshop Registry is temporarily unavailable',
        },
      });
    }
    // Request credentials never reach failure logs.
    expect(JSON.stringify(logs)).not.toMatch(/private-token|private-cookie/u);

    const recovered = await handlers.packageCounts(countsRequest());
    expect(recovered.status).toBe(200);
    expect(packageDownloadCountsCodec.decode(await recovered.json()).data.items).toEqual([]);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(failures()).toHaveLength(2);
  });

  it('distinguishes Registry failures at the same HTTP reporting boundary and logs the cause', async () => {
    const failures = captureFailures();
    const evaluate = vi.fn(async () => undefined);
    const cause = 'Registry current pointer read failed: https://registry.example/current.json returned 500';
    const handlers = createAuthorityHandlers({
      evaluate,
      loadRegistry: async () => {
        throw Object.assign(new Error(cause), { code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE' });
      },
    });

    const response = await handlers.packageCounts(countsRequest());
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(failures()).toEqual([expect.objectContaining({
      failureId: readWorkshopFailureId(response.headers),
      operation: 'get_package_counts',
      error: expect.objectContaining({
        phase: 'registry_read',
        classification: 'provider_response',
        code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE',
        durationMs: expect.any(Number),
      }),
    })]);
    const logged = JSON.stringify(failures());
    expect(logged).toContain(cause);
    expect(logged).not.toMatch(/private-token|private-cookie/u);
    // The public response never carries the cause.
    expect(await response.text()).not.toMatch(/registry\.example|current pointer|private-token|private-cookie/u);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('reports response validation separately from dependency reads', async () => {
    const failures = captureFailures();
    const fixture = createFixture();
    fixture.service.readPackages.mockResolvedValue({
      cache,
      data: { asOf, items: [{ packageId, downloadCount: -1 }] },
    });

    const response = await fixture.handlers.packageCounts(countsRequest());

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(failures()).toEqual([expect.objectContaining({
      failureId: readWorkshopFailureId(response.headers),
      operation: 'get_package_counts',
      error: expect.objectContaining({
        phase: 'response_projection',
        classification: 'schema_validation',
        durationMs: expect.any(Number),
      }),
    })]);
  });
});
