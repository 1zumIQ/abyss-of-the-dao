import { describe, expect, it, vi } from 'vitest';

import {
  downloadRankingPageCodec,
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
  registryDownloadRankingsApiPath,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@/modules/registry/domain';
import type {
  DownloadRankingService,
  DownloadRankingSnapshotRead,
} from '@/modules/registry/server';

import { createDownloadRankingHttpHandlers } from './download-ranking-handler';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.ranking`;
const asOf = '2026-07-24T12:00:00.000Z';
const cache = Object.freeze({
  snapshot: {
    asOf,
    registryIdentity: 'b'.repeat(64),
    rankedItems: [{ packageId, downloadCount: 4 }],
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
    expect(response.headers.get('vercel-cdn-cache-control'))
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
    expect(response.headers.get('vercel-cdn-cache-control'))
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
