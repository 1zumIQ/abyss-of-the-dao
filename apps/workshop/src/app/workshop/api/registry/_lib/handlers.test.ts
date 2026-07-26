import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopRegistryError,
  registryArtifactDownloadApiPath,
  registryReleaseReadmeRawApiPath,
  type PackageListResponseDataV2,
  type PublicExactReleaseDetailV2,
  type PublicPackageDetailV2,
  type PublicPublisherDetailV1,
  type PublicReleaseHistoryV2,
  type RegistryTargetsQueryV1,
} from '@/modules/registry/domain';

import {
  WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS,
} from './contracts';
import {
  createWorkshopRegistryHttpHandlers,
  type WorkshopRegistryRouteService,
} from './handlers';
import { createWorkshopRegistryHeadHandler } from './head';

const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = 'dlc:daoyuan.winter';
const modPackageId = `mod:${publisherId}.snow`;
const version = '1.2.0';
const publishedAt = '2026-07-19T02:00:00.000Z';
const artifactSha256 = 'c'.repeat(64);
const artifactLocation = 'https://assets.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.2.0/artifact.dymod?download=1';
const thumbnail = Object.freeze({
  url: 'https://assets.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.2.0/assets/cover.webp',
  width: 1_200,
  height: 675,
  blurDataURL: 'data:image/webp;base64,AAAA',
});

const releaseSummary = Object.freeze({
  version,
  displayName: 'Winter',
  summary: 'Official winter content',
  publishedAt,
});
const publisher = Object.freeze({
  publisherId,
  currentDisplayName: 'Snow Author',
  currentAvatarUrl: null,
});
const modReleaseSummary = Object.freeze({
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A quiet snow package',
  publishedAt: '2026-07-18T02:00:00.000Z',
});

const signingKeyId = 'workshop-production-2026-01';

function exactRelease(): PublicExactReleaseDetailV2 {
  return {
    packageId,
    type: 'dlc',
    version,
    availability: 'available',
    displayName: releaseSummary.displayName,
    summary: releaseSummary.summary,
    contentCounts: {
      worldbook: 1,
      character: 0,
      regex: 0,
      assets: 0,
    },
    relationCounts: {
      dependencies: 1,
      conflicts: 0,
    },
    hasReadme: true,
    artifact: {
      sha256: artifactSha256,
      byteLength: 4_096,
      contentType: 'application/octet-stream',
      downloadUrl: registryArtifactDownloadApiPath(packageId, version),
    },
    publishedAt,
  };
}

function artifactDownloadMetadata() {
  return {
    ...exactRelease().artifact,
    downloadUrl: registryArtifactDownloadApiPath(packageId, version),
  };
}

function listData(): PackageListResponseDataV2 {
  return {
    items: [{
      packageId,
      type: 'dlc',
      latestRelease: releaseSummary,
      publisher: null,
      thumbnail,
    }],
    nextCursor: null,
  };
}

function latestPackage(): PublicPackageDetailV2 {
  return {
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: exactRelease(),
  };
}

function releaseHistory(): PublicReleaseHistoryV2 {
  return {
    packageId,
    type: 'dlc',
    releases: [{ ...releaseSummary, availability: 'available' }],
  };
}

function releaseReadme() {
  return {
    packageId,
    version,
    preview: '# Winter\n',
    previewTruncated: false,
    rawUrl: registryReleaseReadmeRawApiPath(packageId, version),
    allowedImageUrls: [] as string[],
  };
}

function releaseEntries() {
  return {
    packageId,
    version,
    entries: [{
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
      kind: 'worldbook' as const,
      ordinal: 0,
      defaultEnabled: true,
    }],
  };
}

function releaseAssets() {
  return { packageId, version, assets: [] };
}

function releaseRelations() {
  return {
    packageId,
    version,
    availability: 'available' as const,
    dependencies: [{ targetId: 'daoyuan.core' as const, range: '^5.2.0' }],
    conflicts: [],
    truncated: false,
    completeArtifactUrl: registryArtifactDownloadApiPath(packageId, version),
  };
}

function publisherDetail(): PublicPublisherDetailV1 {
  return publisher;
}

function publisherPackages(): PackageListResponseDataV2 {
  return {
    items: [{
      packageId: modPackageId,
      type: 'mod',
      latestRelease: modReleaseSummary,
      publisher,
      thumbnail,
    }],
    nextCursor: null,
  };
}

function serviceWith(
  overrides: Partial<WorkshopRegistryRouteService> = {},
): WorkshopRegistryRouteService {
  return Object.freeze({
    listPackages: async () => listData(),
    getLatestPackage: async () => latestPackage(),
    getReleaseHistory: async () => releaseHistory(),
    getExactRelease: async () => exactRelease(),
    getReleaseReadme: async () => releaseReadme(),
    getReleaseReadmeSource: async () => ({
      packageId,
      version,
      readme: '# Winter\n',
    }),
    getReleaseEntries: async () => releaseEntries(),
    getReleaseAssets: async () => releaseAssets(),
    getReleaseRelations: async () => releaseRelations(),
    getPublisher: async () => publisherDetail(),
    listPublisherPackages: async () => publisherPackages(),
    listTargets: async () => ({
      targets: [{
        kind: 'component' as const,
        targetId: 'daoyuan.core' as const,
        displayName: 'Daoyuan Core',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
    }),
    getArtifactRedirect: async () => ({
      packageId,
      version,
      artifact: artifactDownloadMetadata(),
      signingKeyId,
      location: artifactLocation,
    }),
    ...overrides,
  });
}

function request(path: string, method: 'GET' | 'HEAD' | 'POST' = 'GET'): Request {
  return new Request(`https://daoyuan.example${path}`, { method });
}

const packageParams = Promise.resolve({ packageId });
const releaseParams = Promise.resolve({ packageId, version });
const publisherParams = Promise.resolve({ publisherId });

describe('Workshop Registry HTTP handlers', () => {
  it('fails closed before parsing input or resolving services unless the zone is exact true', async () => {
    const getRequestService = vi.fn<() => WorkshopRegistryRouteService>();
    const handlers = createWorkshopRegistryHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
      getRequestService,
    });

    const listResponse = await handlers.listPackages(request(
      '/workshop/api/registry/packages?unknown=value',
    ));
    const artifactResponse = await handlers.getArtifact(
      request('/workshop/api/registry/packages/not-valid/releases/nope/artifact'),
      Promise.resolve({ packageId: 'not-valid', version: 'nope' }),
    );

    expect(listResponse.status).toBe(404);
    expect(artifactResponse.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('returns normalized V2 package lists with thumbnails and stripped fields', async () => {
    const listPackages = vi.fn<WorkshopRegistryRouteService['listPackages']>(
      async () => ({
        ...listData(),
        internalCount: 1,
        items: [{ ...listData().items[0], packageRecordId: 'private' }],
      } as unknown as PackageListResponseDataV2),
    );
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ listPackages }),
    });
    const response = await handlers.listPackages(request(
      '/workshop/api/registry/packages?query=%20winter%20&type=dlc&limit=10',
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(listPackages).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: { query: 'winter', type: 'dlc', cursor: null, limit: 10 },
      },
      environment,
    );
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      data: listData(),
    });
  });

  it('serves latest, history, exact, publisher, publisher packages, and targets', async () => {
    const listTargets = vi.fn<WorkshopRegistryRouteService['listTargets']>(
      async () => ({
        targets: [{
          kind: 'component',
          targetId: 'daoyuan.core',
          displayName: 'Daoyuan Core',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }],
        nextCursor: null,
      }),
    );
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ listTargets }),
    });

    const responses = await Promise.all([
      handlers.getLatestPackage(request(
        `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`,
      ), packageParams),
      handlers.getReleaseHistory(request(
        `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases`,
      ), packageParams),
      handlers.getExactRelease(request(
        `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/${version}`,
      ), releaseParams),
      handlers.getPublisher(request(
        `/workshop/api/registry/publishers/${publisherId}`,
      ), publisherParams),
      handlers.listPublisherPackages(request(
        `/workshop/api/registry/publishers/${publisherId}/packages?query=snow&limit=5`,
      ), publisherParams),
      handlers.listTargets(request('/workshop/api/registry/targets?query=core')),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200, 200]);
    await expect(responses[0].json()).resolves.toEqual({
      schemaVersion: 2,
      data: latestPackage(),
    });
    await expect(responses[1].json()).resolves.toEqual({
      schemaVersion: 2,
      data: releaseHistory(),
    });
    await expect(responses[2].json()).resolves.toEqual({
      schemaVersion: 2,
      data: exactRelease(),
    });
    await expect(responses[3].json()).resolves.toEqual({
      schemaVersion: 1,
      data: publisherDetail(),
    });
    await expect(responses[4].json()).resolves.toEqual({
      schemaVersion: 2,
      data: publisherPackages(),
    });
    expect(listTargets).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: { query: 'core', cursor: null, limit: 20 },
      } satisfies RegistryTargetsQueryV1,
      environment,
    );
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
    const base = `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`;
    const [latest, exact, relations] = await Promise.all([
      handlers.getLatestPackage(request(base), packageParams),
      handlers.getExactRelease(
        request(`${base}/releases/${version}`),
        releaseParams,
      ),
      handlers.getReleaseRelations(
        request(`${base}/releases/${version}/relations`),
        releaseParams,
      ),
    ]);

    expect([latest.status, exact.status, relations.status]).toEqual([200, 200, 200]);
    await expect(latest.json()).resolves.toMatchObject({
      schemaVersion: 2,
      data: { latestRelease: null },
    });
    await expect(exact.json()).resolves.toEqual({
      schemaVersion: 2,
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
    const base = `/workshop/api/registry/packages/${encodeURIComponent(
      packageId,
    )}/releases/${version}`;
    const sections = [
      [handlers.getReleaseReadme, `${base}/readme`, 1, releaseReadme()],
      [handlers.getReleaseEntries, `${base}/entries`, 1, releaseEntries()],
      [handlers.getReleaseAssets, `${base}/assets`, 1, releaseAssets()],
      [handlers.getReleaseRelations, `${base}/relations`, 2, releaseRelations()],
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

  it('rejects malformed params and strict query violations before resolving services', async () => {
    const getRequestService = vi.fn(() => serviceWith());
    const handlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService,
    });

    const responses = await Promise.all([
      handlers.listPackages(request('/workshop/api/registry/packages?unknown=1')),
      handlers.listPackages(request('/workshop/api/registry/packages?type=mod&type=dlc')),
      handlers.getLatestPackage(request(
        '/workshop/api/registry/packages/not-valid',
      ), Promise.resolve({ packageId: 'not-valid' })),
      handlers.getExactRelease(request(
        `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/nope`,
      ), Promise.resolve({ packageId, version: 'nope' })),
      handlers.listPublisherPackages(request(
        `/workshop/api/registry/publishers/${publisherId}/packages?type=mod`,
      ), publisherParams),
      handlers.listTargets(request('/workshop/api/registry/targets')),
      handlers.listTargets(request('/workshop/api/registry/targets?query=a&query=b')),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([
      400,
      400,
      404,
      404,
      400,
      400,
      400,
    ]);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each([
    ['INVALID_CURSOR', 400],
    ['CURSOR_QUERY_MISMATCH', 400],
    ['PACKAGE_NOT_FOUND', 404],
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

  it('fails corrupt, future, or cross-identity projections closed as unavailable', async () => {
    const corruptHandlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getExactRelease: async () => ({
          schemaVersion: 2,
          data: exactRelease(),
        } as unknown as PublicExactReleaseDetailV2),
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
      `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases/${version}`,
    ), releaseParams);
    const crossed = await crossIdentityHandlers.getReleaseHistory(request(
      `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/releases`,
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
      const path = `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`;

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
      expect(Object.fromEntries(headResponse.headers)).toEqual(
        Object.fromEntries(getResponse.headers),
      );
      await expect(headResponse.text()).resolves.toBe('');
      expect(getLatestPackage).toHaveBeenCalledTimes(2);
      expect(getLatestPackage.mock.calls.map(([serviceRequest]) => (
        serviceRequest.method
      ))).toEqual(['GET', 'GET']);
    },
  );

  it.each(['GET', 'HEAD'] as const)(
    'redirects %s artifact requests with explicit target metadata',
    async (method) => {
      const getArtifactRedirect = vi.fn<
        WorkshopRegistryRouteService['getArtifactRedirect']
      >(async () => ({
        packageId,
        version,
        artifact: artifactDownloadMetadata(),
        signingKeyId,
        location: artifactLocation,
      }));
      const handlers = createWorkshopRegistryHttpHandlers({
        environment,
        getRequestService: () => serviceWith({ getArtifactRedirect }),
      });

      const response = await handlers.getArtifact(request(
        registryArtifactDownloadApiPath(packageId, version),
        method,
      ), releaseParams);
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(artifactLocation);
      expect(response.headers.get('content-length')).toBe('0');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get(
        WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.sha256,
      )).toBe(artifactSha256);
      expect(response.headers.get(
        WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS.byteLength,
      )).toBe('4096');
      expect(response.headers.get('etag')).toBeNull();
      expect(response.headers.get('content-type')).toBeNull();
      expect(response.headers.get('digest')).toBeNull();
      expect(response.headers.get('content-digest')).toBeNull();
      expect(await response.text()).toBe('');
      expect(getArtifactRedirect).toHaveBeenCalledWith(
        expect.any(Request),
        { packageId, version },
        environment,
      );
    },
  );

  it('never redirects soft-deleted, mismatched, or corrupt artifacts', async () => {
    const getArtifactRedirect = vi.fn<
      WorkshopRegistryRouteService['getArtifactRedirect']
    >(async () => {
      throw new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'soft deleted');
    });
    const notFoundHandlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getArtifactRedirect,
      }),
    });
    const mismatchHandlers = createWorkshopRegistryHttpHandlers({
      environment,
      getRequestService: () => serviceWith({
        getArtifactRedirect: async () => ({
          packageId,
          version: '1.1.0',
          artifact: {
            ...artifactDownloadMetadata(),
            downloadUrl: registryArtifactDownloadApiPath(packageId, '1.1.0'),
          },
          signingKeyId,
          location: artifactLocation,
        }),
      }),
    });

    const getNotFoundArtifact = notFoundHandlers.getArtifact;
    const notFound = await getNotFoundArtifact(request(
      registryArtifactDownloadApiPath(packageId, version),
    ), releaseParams);
    const notFoundHead = await createWorkshopRegistryHeadHandler(
      getNotFoundArtifact,
    )(request(
      registryArtifactDownloadApiPath(packageId, version),
      'HEAD',
    ), releaseParams);
    const mismatched = await mismatchHandlers.getArtifact(request(
      registryArtifactDownloadApiPath(packageId, version),
    ), releaseParams);
    expect(notFound.status).toBe(404);
    expect(notFoundHead.status).toBe(404);
    expect(mismatched.status).toBe(503);
    expect(notFound.headers.get('location')).toBeNull();
    expect(Object.fromEntries(notFoundHead.headers)).toEqual(
      Object.fromEntries(notFound.headers),
    );
    await expect(notFoundHead.text()).resolves.toBe('');
    expect(mismatched.headers.get('location')).toBeNull();
    expect(getArtifactRedirect).toHaveBeenCalledTimes(2);
    expect(getArtifactRedirect.mock.calls.map(([serviceRequest]) => (
      serviceRequest.method
    ))).toEqual(['GET', 'GET']);
  });
});
