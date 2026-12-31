import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  registryReleaseReadmeRawApiPath,
} from '@daoyuan/registry/domain/routes';
import type {
  PackageListResponseDataV1,
  PublicExactReleaseDetail,
  PublicPackageDetail,
  PublicPublisherDetailV1,
  PublicReleaseHistoryV1,
} from '@daoyuan/registry/domain/contracts';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { releaseBrowseCodec } from '@daoyuan/registry/domain/release-browse';
import type { WorkshopRegistryRouteService } from '../handlers';

export const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
export const publisherId = `pub_v1_${'a'.repeat(32)}`;
export const packageId = 'dlc:daoyuan.winter';
const modPackageId = `mod:${publisherId}.snow`;
export const version = '1.2.0';
const publishedAt = '2026-07-19T02:00:00.000Z';
const artifactSha256 = 'c'.repeat(64);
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
  tags: ['story'] as ['story'],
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
  tags: ['visual'] as ['visual'],
  publishedAt: '2026-07-18T02:00:00.000Z',
});

export function exactRelease(): PublicExactReleaseDetail {
  return {
    contentVersion: dymodTestContentVersion,
    packageId,
    type: 'dlc',
    version,
    availability: 'available',
    displayName: releaseSummary.displayName,
    summary: releaseSummary.summary,
    tags: releaseSummary.tags,
    thumbnail,
    contentCounts: {
      openingPresets: 0,
      worldbook: 1,
      character: 0,
      regex: 0,
      script: 0,
      assets: 0,
    },
    relationCounts: {
      dependencies: 1,
      conflicts: 0,
    },
    ineligibleComponentIds: [],
    hasReadme: true,
    artifact: {
      sha256: artifactSha256,
      byteLength: 4_096,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      downloadUrl: registryArtifactDownloadApiPath(packageId, version),
    },
    publishedAt,
  };
}

export function listData(): PackageListResponseDataV1 {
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

export function latestPackage(): PublicPackageDetail {
  return {
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: exactRelease(),
  };
}

export function releaseHistory(): PublicReleaseHistoryV1 {
  return {
    packageId,
    type: 'dlc',
    releases: [{ ...releaseSummary, availability: 'available' }],
  };
}

export function releaseReadme() {
  return {
    packageId,
    version,
    preview: '# Winter\n',
    previewTruncated: false,
    rawUrl: registryReleaseReadmeRawApiPath(packageId, version),
    allowedImageUrls: [] as string[],
  };
}

export function releaseEntries() {
  return {
    packageId,
    version,
    contentVersion: dymodTestContentVersion,
    entries: [{
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
      kind: 'worldbook' as const,
      operation: 'add' as const,
      ordinal: 0,
      defaultEnabled: true,
    }],
  };
}

export function releaseAssets() {
  return { packageId, version, assets: [] };
}

export function releaseRelations() {
  return {
    packageId,
    version,
    availability: 'available' as const,
    dependencies: [{ targetId: 'daoyuan.core' as const, range: '^5.2.0', interpretedTargetId: null }],
    conflicts: [],
    ineligibleComponentIds: [],
    truncated: false,
    completeArtifactUrl: registryArtifactDownloadApiPath(packageId, version),
  };
}

export function publisherDetail(): PublicPublisherDetailV1 {
  return publisher;
}

export function publisherPackages(): PackageListResponseDataV1 {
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

export function serviceWith(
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
    getReleaseBrowse: async () => releaseBrowseCodec.encode({
      packageId, version, availability: 'available', documentSha256: 'a'.repeat(64),
      view: { kind: 'search', projection: { offset: 0, texts: ['winter'], nextOffset: null } },
    }),
    getReleaseEntries: async () => releaseEntries(),
    getReleaseAssets: async () => releaseAssets(),
    getReleaseRelations: async () => releaseRelations(),
    getPublisher: async () => publisherDetail(),
    listPublisherPackages: async () => publisherPackages(),
    listTargets: async () => ({
      targets: [{
        kind: 'core' as const,
        targetId: 'daoyuan.core' as const,
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
    }),
    ...overrides,
  });
}

export function request(path: string, method: 'GET' | 'HEAD' | 'POST' = 'GET'): Request {
  return new Request(`https://daoyuan.example${path}`, { method });
}

export const packageParams = Promise.resolve({ packageId });
export const releaseParams = Promise.resolve({ packageId, version });
export const publisherParams = Promise.resolve({ publisherId });

