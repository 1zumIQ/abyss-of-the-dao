import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopRegistryProtocolSchemaVersion,
  registryArtifactDownloadApiPath,
  registryReleaseReadmeRawApiPath,
  type PackageListQueryV1,
  type PublisherPackageListQueryV1,
  type RegistryTargetsQueryV1,
} from '@/modules/registry/domain';

import {
  createWorkshopRegistryRequestService,
  type WorkshopRegistryReadPort,
} from './request-service';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = 'dlc:daoyuan.winter';
const version = '1.2.0';
const publishedAt = '2026-07-19T02:00:00.000Z';
const artifactSha256 = 'c'.repeat(64);
const signingKeyId = 'workshop-production-2026-01';

const releaseSummary = {
  version,
  displayName: 'Winter',
  summary: 'Official winter content',
  publishedAt,
} as const;
const exactRelease = {
  packageId,
  type: 'dlc',
  version,
  availability: 'available',
  displayName: releaseSummary.displayName,
  summary: releaseSummary.summary,
  contentCounts: { worldbook: 1, character: 0, regex: 0, assets: 0 },
  relationCounts: { dependencies: 1, conflicts: 0 },
  hasReadme: true,
  artifact: {
    sha256: artifactSha256,
    byteLength: 4_096,
    contentType: 'application/octet-stream',
    downloadUrl: registryArtifactDownloadApiPath(packageId, version),
  },
  publishedAt,
} as const;

const readmeProjection = {
  packageId,
  version,
  preview: '# Winter\n',
  previewTruncated: false,
  rawUrl: registryReleaseReadmeRawApiPath(packageId, version),
  allowedImageUrls: [],
} as const;

const entriesProjection = {
  packageId,
  version,
  entries: [{
    entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
    kind: 'worldbook' as const,
    ordinal: 0,
    defaultEnabled: true,
  }],
};

const assetsProjection = { packageId, version, assets: [] } as const;

const relationsProjection = {
  packageId,
  version,
  availability: 'available' as const,
  dependencies: [{ targetId: 'daoyuan.core' as const, range: '^5.2.0' }],
  conflicts: [],
  truncated: false,
  completeArtifactUrl: registryArtifactDownloadApiPath(packageId, version),
} as const;

const packageListQuery: PackageListQueryV1 = {
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  data: { query: null, type: 'all', cursor: null, limit: 30 },
};
const publisherQuery: PublisherPackageListQueryV1 = {
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  data: { query: null, cursor: null, limit: 30 },
};
const targetQuery: RegistryTargetsQueryV1 = {
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  data: { query: 'core', cursor: null, limit: 20 },
};

function port(): WorkshopRegistryReadPort {
  return {
    listPackages: vi.fn(async () => ({
      items: [{
        packageId,
        type: 'dlc',
        latestRelease: releaseSummary,
        publisher: null,
        thumbnail: null,
        packageRecordId: 'private-record',
      }],
      nextCursor: null,
      internalCount: 1,
    })),
    getLatestPackage: vi.fn(async () => ({
      packageId,
      type: 'dlc',
      publisher: null,
      latestRelease: { ...exactRelease, releaseId: 'private-release' },
    })),
    getReleaseHistory: vi.fn(async () => ({
      packageId,
      type: 'dlc',
      releases: [{ ...releaseSummary, availability: 'available' }],
    })),
    getExactRelease: vi.fn(async () => ({
      ...exactRelease,
      releaseId: 'private-release',
    })),
    getReleaseReadme: vi.fn(async () => ({
      ...readmeProjection,
      compiledFilePath: 'README.md',
    })),
    getReleaseReadmeSource: vi.fn(async () => ({
      packageId,
      version,
      readme: '# Winter\n',
      signedFileHash: 'private',
    })),
    getReleaseEntries: vi.fn(async () => ({
      ...entriesProjection,
      signedEntries: 'private',
    })),
    getReleaseAssets: vi.fn(async () => ({
      ...assetsProjection,
      objectPathnames: ['private'],
    })),
    getReleaseRelations: vi.fn(async () => ({
      ...relationsProjection,
      graph: 'private',
    })),
    getPublisher: vi.fn(async () => ({
      publisherId,
      currentDisplayName: 'Snow Author',
      currentAvatarUrl: null,
      profileId: 'private-profile',
    })),
    listPublisherPackages: vi.fn(async () => ({ items: [], nextCursor: null })),
    listTargets: vi.fn(async () => ({
      targets: [{
        kind: 'component',
        targetId: 'daoyuan.core',
        displayName: 'Daoyuan Core',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
      databaseCursor: 'private',
    })),
    getArtifactRedirect: vi.fn(async () => ({
      packageId,
      version,
      artifact: exactRelease.artifact,
      signingKeyId,
      location: 'https://assets.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.2.0/artifact.dymod?download=1',
      providerToken: 'private',
    })),
  };
}

describe('Workshop Registry request service', () => {
  it('normalizes bounded target pages without leaking persistence fields', async () => {
    const service = createWorkshopRegistryRequestService(port());
    const request = new Request('https://daoyuan.example/workshop/api/registry/targets');

    await expect(service.listTargets(request, targetQuery)).resolves.toEqual({
      targets: [{
        kind: 'component',
        targetId: 'daoyuan.core',
        displayName: 'Daoyuan Core',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
    });
  });

  it('projects every port result through its current public schema', async () => {
    const readPort = port();
    const service = createWorkshopRegistryRequestService(readPort);
    const request = new Request('https://daoyuan.example/workshop/api/registry/packages');

    await expect(service.listPackages(request, packageListQuery)).resolves.toEqual({
      items: [{
        packageId,
        type: 'dlc',
        latestRelease: releaseSummary,
        publisher: null,
        thumbnail: null,
      }],
      nextCursor: null,
    });
    await expect(service.getLatestPackage(request, { packageId })).resolves.toEqual({
      packageId,
      type: 'dlc',
      publisher: null,
      latestRelease: exactRelease,
    });
    await expect(service.getReleaseHistory(request, { packageId })).resolves.toEqual({
      packageId,
      type: 'dlc',
      releases: [{ ...releaseSummary, availability: 'available' }],
    });
    await expect(service.getExactRelease(request, { packageId, version }))
      .resolves.toEqual(exactRelease);
    await expect(service.getReleaseReadme(request, { packageId, version }))
      .resolves.toEqual(readmeProjection);
    await expect(service.getReleaseReadmeSource(request, { packageId, version }))
      .resolves.toEqual({ packageId, version, readme: '# Winter\n' });
    await expect(service.getReleaseEntries(request, { packageId, version }))
      .resolves.toEqual(entriesProjection);
    await expect(service.getReleaseAssets(request, { packageId, version }))
      .resolves.toEqual(assetsProjection);
    await expect(service.getReleaseRelations(request, { packageId, version }))
      .resolves.toEqual(relationsProjection);
    await expect(service.getPublisher(request, { publisherId })).resolves.toEqual({
      publisherId,
      currentDisplayName: 'Snow Author',
      currentAvatarUrl: null,
    });
    await expect(service.listPublisherPackages(
      request,
      publisherId,
      publisherQuery,
    )).resolves.toEqual({ items: [], nextCursor: null });
    await expect(service.listTargets(request, targetQuery)).resolves.toEqual({
      targets: [{
        kind: 'component',
        targetId: 'daoyuan.core',
        displayName: 'Daoyuan Core',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
    });
    await expect(service.getArtifactRedirect(request, { packageId, version }))
      .resolves.toEqual({
        packageId,
        version,
        artifact: exactRelease.artifact,
        signingKeyId,
        location: 'https://assets.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.2.0/artifact.dymod?download=1',
      });

    expect(readPort.listPackages).toHaveBeenCalledWith(packageListQuery);
    expect(readPort.listPublisherPackages).toHaveBeenCalledWith(
      publisherId,
      publisherQuery,
    );
    expect(readPort.listTargets).toHaveBeenCalledWith(targetQuery);
  });

  it('fails closed when a port returns a future envelope or corrupt projection', async () => {
    const readPort: WorkshopRegistryReadPort = {
      ...port(),
      listPackages: vi.fn(async () => ({
        schemaVersion: 2,
        data: { items: [], nextCursor: null },
      })),
      getArtifactRedirect: vi.fn(async () => ({
        packageId,
        version,
        artifact: { ...exactRelease.artifact, sha256: 'not-a-hash' },
        signingKeyId,
        location: 'https://assets.example/artifact.dymod',
      })),
    };
    const service = createWorkshopRegistryRequestService(readPort);
    const request = new Request('https://daoyuan.example/workshop/api/registry/packages');

    await expect(service.listPackages(request, packageListQuery)).rejects.toThrow();
    await expect(service.getArtifactRedirect(request, { packageId, version }))
      .rejects.toThrow();
  });
});
