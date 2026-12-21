import { describe, expect, it, vi } from 'vitest';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { WORKSHOP_FAILURE_ID_HEADER } from '@daoyuan/workshop-observability/support';
import { capturedWorkshopFailures } from '@daoyuan/workshop-observability/testing';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { workshopRegistryPublicCacheTag, type RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import { RegistryCursorDigestFailed } from '@daoyuan/registry/domain';
import { readFailureKind } from '@daoyuan/monitoring/failure-phase';
import {
  registryReleaseReadmeRawApiPath,
} from '@daoyuan/registry/domain/routes';
import {
  type PackageListResponseDataV1,
  type PublicExactReleaseDetail,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseData,
} from '@daoyuan/registry/domain/contracts';

import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';
import { createWorkshopRegistryHeadHandler } from './head';
import { inexactZoneFlagEnvironment } from '@/app/workshop/api/_lib/__tests__/handler-http';

import {
  environment, publisherId, packageId, version, exactRelease, listData, latestPackage, releaseHistory, releaseReadme, releaseEntries, releaseAssets, releaseRelations, publisherDetail, publisherPackages, serviceWith, request, packageParams, releaseParams, publisherParams
} from './__tests__/registry-fixture';

const FAILURE_ID_HEADERS = [FAILURE_ID_HEADER, WORKSHOP_FAILURE_ID_HEADER].map((name) => name.toLowerCase());

/** A response's headers apart from its failure IDs, which name each request's own record. */
function headersWithoutFailureIds(response: Response): Record<string, string> {
  return Object.fromEntries([...response.headers].filter(([name]) => !FAILURE_ID_HEADERS.includes(name)));
}

function failureIds(response: Response): readonly (string | null)[] {
  return [response.headers.get(FAILURE_ID_HEADER), response.headers.get(WORKSHOP_FAILURE_ID_HEADER)];
}

type RegistryHandlers = ReturnType<typeof createWorkshopRegistryHttpHandlers>;
const packagePath = `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`;
const releasePath = `${packagePath}/releases/${version}`;
const publisherPath = `/workshop/api/registry/publishers/${publisherId}`;
const packageScope = { kind: 'package', packageId } as const;
const releaseScope = { kind: 'release-availability', packageId, version } as const;
const publisherScope = { kind: 'publisher-profile', publisherId } as const;

/** Every public Registry read with the cache partitions its response depends on. */
const publicReadCases: readonly (readonly [
  name: string,
  call: (handlers: RegistryHandlers) => Promise<Response>,
  scopes: readonly RegistryPublicCacheScope[],
])[] = [
  ['listPackages', (handlers) => handlers.listPackages(request('/workshop/api/registry/packages?query=winter&limit=5')), [{ kind: 'directory' }]],
  ['getLatestPackage', (handlers) => handlers.getLatestPackage(request(packagePath), packageParams), [packageScope, { kind: 'package-summary', packageId }]],
  ['getReleaseHistory', (handlers) => handlers.getReleaseHistory(request(`${packagePath}/releases`), packageParams), [packageScope, { kind: 'package-history', packageId }]],
  ['getExactRelease', (handlers) => handlers.getExactRelease(request(releasePath), releaseParams), [packageScope, releaseScope]],
  ['getReleaseReadme', (handlers) => handlers.getReleaseReadme(request(`${releasePath}/readme`), releaseParams), [packageScope]],
  ['getReleaseReadmeRaw', (handlers) => handlers.getReleaseReadmeRaw(request(`${releasePath}/readme/raw`), releaseParams), [packageScope]],
  ['getReleaseEntries', (handlers) => handlers.getReleaseEntries(request(`${releasePath}/entries`), releaseParams), [packageScope]],
  ['getReleaseAssets', (handlers) => handlers.getReleaseAssets(request(`${releasePath}/assets`), releaseParams), [packageScope]],
  ['getReleaseRelations', (handlers) => handlers.getReleaseRelations(request(`${releasePath}/relations`), releaseParams), [packageScope, releaseScope]],
  ['getPublisher', (handlers) => handlers.getPublisher(request(publisherPath), publisherParams), [publisherScope]],
  ['listPublisherPackages', (handlers) => handlers.listPublisherPackages(request(`${publisherPath}/packages`), publisherParams), [publisherScope, { kind: 'publisher-packages', publisherId }]],
  ['listTargets', (handlers) => handlers.listTargets(request('/workshop/api/registry/targets?query=core')), [{ kind: 'targets' }]],
];

describe('Workshop Registry HTTP handlers', () => {
  it.each(publicReadCases)(
    'fails %s closed before resolving services unless the zone is exact true',
    async (_name, call) => {
      const getRequestService = vi.fn<() => WorkshopRegistryRouteService>();
      const handlers = createWorkshopRegistryHttpHandlers({
        environment: inexactZoneFlagEnvironment,
        getRequestService,
      });

      const response = await call(handlers);

      expect(response.status).toBe(404);
      expect(getRequestService).not.toHaveBeenCalled();
    },
  );

  it('fails closed before parsing a strict query when the zone is disabled', async () => {
    const getRequestService = vi.fn<() => WorkshopRegistryRouteService>();
    const handlers = createWorkshopRegistryHttpHandlers({
      environment: inexactZoneFlagEnvironment,
      getRequestService,
    });

    const listResponse = await handlers.listPackages(request(
      '/workshop/api/registry/packages?unknown=value',
    ));

    expect(listResponse.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('returns normalized V1 package lists with thumbnails and stripped fields', async () => {
    const listPackages = vi.fn<WorkshopRegistryRouteService['listPackages']>(
      async () => ({
        ...listData(),
        internalCount: 1,
        items: [{ ...listData().items[0], packageRecordId: 'private' }],
      } as unknown as PackageListResponseDataV1),
    );
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ listPackages }),
    });
    const response = await handlers.listPackages(request(
      '/workshop/api/registry/packages?query=%20winter%20&type=dlc&limit=10',
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(listPackages).toHaveBeenCalledWith({
      schemaVersion: 1,
      data: { query: 'winter', type: 'dlc', tag: null, cursor: null, limit: 10 },
    });
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: listData(),
    });
  });

  it('serves latest, history, exact, publisher, publisher packages, and stripped targets', async () => {
    const listTargets = vi.fn<WorkshopRegistryRouteService['listTargets']>(
      async () => ({
        targets: [{
          kind: 'core',
          targetId: 'daoyuan.core',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }],
        nextCursor: null,
        databaseCursor: 'private',
      } as RegistryTargetsResponseData),
    );
    const listPublisherPackages = vi.fn<WorkshopRegistryRouteService['listPublisherPackages']>(
      async () => publisherPackages(),
    );
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ listTargets, listPublisherPackages }),
    });

    const responses = await Promise.all([
      handlers.getLatestPackage(request(
        packagePath,
      ), packageParams),
      handlers.getReleaseHistory(request(
        `${packagePath}/releases`,
      ), packageParams),
      handlers.getExactRelease(request(
        releasePath,
      ), releaseParams),
      handlers.getPublisher(request(
        publisherPath,
      ), publisherParams),
      handlers.listPublisherPackages(request(
        `${publisherPath}/packages?query=snow&limit=5`,
      ), publisherParams),
      handlers.listTargets(request('/workshop/api/registry/targets?query=core')),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200, 200]);
    await expect(responses[0].json()).resolves.toEqual({
      schemaVersion: 4,
      data: latestPackage(),
    });
    await expect(responses[1].json()).resolves.toEqual({
      schemaVersion: 1,
      data: releaseHistory(),
    });
    await expect(responses[2].json()).resolves.toEqual({
      schemaVersion: 4,
      data: exactRelease(),
    });
    await expect(responses[3].json()).resolves.toEqual({
      schemaVersion: 1,
      data: publisherDetail(),
    });
    await expect(responses[4].json()).resolves.toEqual({
      schemaVersion: 1,
      data: publisherPackages(),
    });
    expect(listTargets).toHaveBeenCalledWith({
      schemaVersion: 1,
      data: { query: 'core', cursor: null, limit: 20 },
    } satisfies RegistryTargetsQueryV1);
    expect(listPublisherPackages).toHaveBeenCalledWith(publisherId, {
      schemaVersion: 1,
      data: { query: 'snow', cursor: null, limit: 5 },
    });
    await expect(responses[5].json()).resolves.toEqual({
      schemaVersion: 2,
      data: {
        targets: [{
          kind: 'core',
          targetId: 'daoyuan.core',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }],
        nextCursor: null,
      },
    });
  });

  it('serves yanked history read-only and an all-yanked package shell', async () => {
    const yankedRelease = {
      ...exactRelease(),
      availability: 'yanked' as const,
      artifact: { ...exactRelease().artifact, downloadUrl: null },
    };
    const yankedRelations = {
      ...releaseRelations(),
      availability: 'yanked' as const,
      completeArtifactUrl: null,
    };
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getLatestPackage: async () => ({
          ...latestPackage(),
          latestRelease: null,
        }),
        getExactRelease: async () => yankedRelease,
        getReleaseRelations: async () => yankedRelations,
      }),
    });
    const [latest, exact, relations] = await Promise.all([
      handlers.getLatestPackage(request(packagePath), packageParams),
      handlers.getExactRelease(
        request(releasePath),
        releaseParams,
      ),
      handlers.getReleaseRelations(
        request(`${releasePath}/relations`),
        releaseParams,
      ),
    ]);

    expect([latest.status, exact.status, relations.status]).toEqual([200, 200, 200]);
    await expect(latest.json()).resolves.toMatchObject({
      schemaVersion: 4,
      data: { latestRelease: null },
    });
    await expect(exact.json()).resolves.toEqual({
      schemaVersion: 4,
      data: yankedRelease,
    });
    await expect(relations.json()).resolves.toEqual({
      schemaVersion: 2,
      data: yankedRelations,
    });
  });

  it('serves independently bounded release sections from the exact release identity', async () => {
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith(),
    });
    const sections = [
      [handlers.getReleaseReadme, `${releasePath}/readme`, 1, releaseReadme()],
      [handlers.getReleaseEntries, `${releasePath}/entries`, 4, releaseEntries()],
      [handlers.getReleaseAssets, `${releasePath}/assets`, 1, releaseAssets()],
      [handlers.getReleaseRelations, `${releasePath}/relations`, 2, releaseRelations()],
    ] as const;

    for (const [handler, path, schemaVersion, data] of sections) {
      const response = await handler(request(path), releaseParams);
      const expected = JSON.stringify({ schemaVersion, data });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-length')).toBe(String(
        Buffer.byteLength(expected, 'utf8'),
      ));
      await expect(response.text()).resolves.toBe(expected);
    }
  });

  it('serves a legal 2 MiB README as raw Markdown without constructing JSON or HTML', async () => {
    const readme = '界'.repeat(Math.floor((2 * 1024 * 1024) / 3));
    const getReleaseReadmeSource = vi.fn<
      WorkshopRegistryRouteService['getReleaseReadmeSource']
    >(async () => ({ packageId, version, readme }));
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ getReleaseReadmeSource }),
    });
    const path = registryReleaseReadmeRawApiPath(packageId, version);
    const head = createWorkshopRegistryHeadHandler(handlers.getReleaseReadmeRaw);

    const response = await handlers.getReleaseReadmeRaw(request(path), releaseParams);
    const headResponse = await head(request(path, 'HEAD'), releaseParams);
    const byteLength = Buffer.byteLength(readme, 'utf8');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('inline; filename="README.md"');
    expect(response.headers.get('content-length')).toBe(String(byteLength));
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    await expect(response.text()).resolves.toBe(readme);
    expect(headResponse.status).toBe(200);
    expect(headResponse.headers.get('content-length')).toBe(String(byteLength));
    await expect(headResponse.text()).resolves.toBe('');
    expect(getReleaseReadmeSource).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an unknown list query key', (handlers: RegistryHandlers) => handlers.listPackages(
      request('/workshop/api/registry/packages?unknown=1'),
    ), 400],
    ['a repeated list filter', (handlers: RegistryHandlers) => handlers.listPackages(
      request('/workshop/api/registry/packages?type=mod&type=dlc'),
    ), 400],
    ['a malformed package id', (handlers: RegistryHandlers) => handlers.getLatestPackage(
      request('/workshop/api/registry/packages/not-valid'),
      Promise.resolve({ packageId: 'not-valid' }),
    ), 404],
    ['a malformed version', (handlers: RegistryHandlers) => handlers.getExactRelease(
      request(`${packagePath}/releases/nope`),
      Promise.resolve({ packageId, version: 'nope' }),
    ), 404],
    ['a publisher package type filter', (handlers: RegistryHandlers) => handlers.listPublisherPackages(
      request(`${publisherPath}/packages?type=mod`),
      publisherParams,
    ), 400],
    ['a missing target query', (handlers: RegistryHandlers) => handlers.listTargets(
      request('/workshop/api/registry/targets'),
    ), 400],
    ['a repeated target query', (handlers: RegistryHandlers) => handlers.listTargets(
      request('/workshop/api/registry/targets?query=a&query=b'),
    ), 400],
  ] as const)('rejects %s before resolving services', async (_label, call, status) => {
    const getRequestService = vi.fn(() => serviceWith());
    const handlers = createWorkshopRegistryHttpHandlers({ environment, getRequestService });

    const response = await call(handlers);

    expect(response.status).toBe(status);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each([
    ['INVALID_CURSOR', 400],
    ['REGISTRY_UNAVAILABLE', 503],
  ] as const)('maps %s without leaking service details', async (code, status) => {
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        listPackages: async () => {
          throw new WorkshopRegistryError(code, 'private database detail');
        },
      }),
    });

    const response = await handlers.listPackages(request(
      '/workshop/api/registry/packages',
    ));
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain('private database detail');
  });

  it('answers a cursor digest outage as unavailable, not as the client\'s invalid cursor', async () => {
    const outage = new RegistryCursorDigestFailed({ cause: new DOMException('private provider detail', 'OperationError') });
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ listPackages: async () => { throw outage; } }),
    });

    const response = await handlers.listPackages(request('/workshop/api/registry/packages?cursor=eyJ9'));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
    expect(capturedWorkshopFailures()).toMatchObject([{ error: outage, failure: { level: 'error', httpStatus: 503 } }]);
    expect(readFailureKind(outage)).toBe('failure');
  });

  it('fails corrupt, future, or cross-identity projections closed as unavailable', async () => {
    const corruptHandlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getExactRelease: async () => ({
          schemaVersion: 2,
          data: exactRelease(),
        } as unknown as PublicExactReleaseDetail),
      }),
    });
    const crossIdentityHandlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getReleaseHistory: async () => ({
          ...releaseHistory(),
          packageId: 'dlc:daoyuan.other',
        }),
      }),
    });

    const corrupt = await corruptHandlers.getExactRelease(request(
      releasePath,
    ), releaseParams);
    const crossed = await crossIdentityHandlers.getReleaseHistory(request(
      `${packagePath}/releases`,
    ), packageParams);
    expect(corrupt.status).toBe(503);
    expect(crossed.status).toBe(503);
  });

  it.each([
    ['existing package', null, 200],
    ['missing package', 'missing', 404],
    ['soft-deleted package', 'soft deleted', 404],
  ] as const)(
    'projects HEAD for an %s through the same visibility path',
    async (_label, notFoundReason, expectedStatus) => {
      const getLatestPackage = vi.fn<
        WorkshopRegistryRouteService['getLatestPackage']
      >(async () => {
        if (notFoundReason !== null) {
          throw new WorkshopRegistryError('PACKAGE_NOT_FOUND', notFoundReason);
        }
        return latestPackage();
      });
      const handlers = createWorkshopRegistryHttpHandlers({
        environment,
        getRequestService: () => serviceWith({ getLatestPackage }),
      });
      const head = createWorkshopRegistryHeadHandler(handlers.getLatestPackage);
      const path = packagePath;

      const getResponse = await handlers.getLatestPackage(
        request(path),
        packageParams,
      );
      const headResponse = await head(
        request(path, 'HEAD'),
        packageParams,
      );

      expect(headResponse.status).toBe(expectedStatus);
      expect(headResponse.status).toBe(getResponse.status);
      // Each failed request is its own record, so only the failure IDs differ.
      expect(headersWithoutFailureIds(headResponse)).toEqual(headersWithoutFailureIds(getResponse));
      const recordedIds = capturedWorkshopFailures().map(({ failure }) => failure?.failureId);
      if (expectedStatus === 404) {
        expect([failureIds(getResponse), failureIds(headResponse)])
          .toEqual(recordedIds.map((failureId) => [failureId, failureId]));
        expect(new Set(recordedIds).size).toBe(2);
      } else {
        expect([failureIds(getResponse), failureIds(headResponse)]).toEqual([[null, null], [null, null]]);
      }
      await expect(headResponse.text()).resolves.toBe('');
      expect(getLatestPackage.mock.calls).toEqual([[{ packageId }], [{ packageId }]]);
    },
  );

});

describe('published Registry cache policy', () => {
  it.each(publicReadCases)(
    'tags %s with its actual invalidation dependencies',
    async (_name, call, scopes) => {
      const handlers = createWorkshopRegistryHttpHandlers({ environment, getRequestService: () => serviceWith() });

      const response = await call(handlers);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
      expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('public, s-maxage=31536000');
      expect(response.headers.get('cache-tag')?.split(',')).toEqual([
        workshopRegistryPublicCacheTag('preview'),
        ...scopes.map(scope => workshopRegistryPublicCacheTag('preview', scope)),
      ].map(encodeCloudflareCacheTag));
    },
  );

  it('tracks a MOD publisher projection only on the package summary that embeds it', async () => {
    const modPackageId = `mod:${publisherId}.snow`;
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getLatestPackage: async () => ({
          packageId: modPackageId,
          type: 'mod',
          publisher: publisherDetail(),
          latestRelease: null,
        }),
      }),
    });
    const response = await handlers.getLatestPackage(
      request(`/workshop/api/registry/packages/${encodeURIComponent(modPackageId)}`),
      Promise.resolve({ packageId: modPackageId }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-tag')?.split(',')).toEqual([
      workshopRegistryPublicCacheTag('preview'),
      workshopRegistryPublicCacheTag('preview', { kind: 'package', packageId: modPackageId }),
      workshopRegistryPublicCacheTag('preview', { kind: 'package-summary', packageId: modPackageId }),
      workshopRegistryPublicCacheTag('preview', { kind: 'publisher-profile', publisherId }),
    ].map(encodeCloudflareCacheTag));
  });
});
