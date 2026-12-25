import { entries as fixtureEntries, packageId, version, unavailable } from '@daoyuan/previewer/testing/preview-panel-fixture';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { consumerExactReleasePageCodec, type ConsumerDirectoryPageV1, type ConsumerExactReleaseV1, type ConsumerPackagePageV1 } from '@daoyuan/registry/domain/public-index-query';
import { CONSUMER_RELEASE_ENTRY_PAGE_ITEMS } from '@daoyuan/registry/domain/release-content-pages';
import type { ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-document-presentation';
import type { WorkshopConsumerRegistryContextValue } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

// Every entry of the fixture release is an addition.
const entries = fixtureEntries.map((entry) => ({ ...entry, operation: 'add' as const }));
const dependencies = Array.from({ length: 8 }, (_, index) => ({
  targetId: `daoyuan.dependency_${index + 1}`,
  range: '>=1.0.0 <2.0.0',
  interpretedTargetId: null,
}));
const conflicts = Array.from({ length: 8 }, (_, index) => ({
  targetId: `daoyuan.conflict_${index + 1}`,
  range: '<3.0.0',
  interpretedTargetId: null,
}));

export const release = {
  packageId,
  version,
  type: 'dlc',
  publisher: null,
  displayName: 'The mountain archive',
  summary: 'Ninety characters, their histories, and the connections between them.',
  tags: ['character', 'gameplay'],
  publishedAt: '2026-10-18T00:00:00.000000Z',
  availability: 'available',
  contentCounts: { openingPresets: 0, worldbook: 0, character: entries.length, regex: 0, script: 0, styles: 0, assets: 0 },
  relationCounts: { dependencies: dependencies.length, conflicts: conflicts.length },
  relations: { dependencies, conflicts, ineligibleComponentIds: [], totalCount: dependencies.length + conflicts.length, truncated: false },
  artifact: { sha256: 'a'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
} satisfies ConsumerExactReleaseV1;

const history: ConsumerPackagePageV1['history'] = {
  packageId,
  type: 'dlc',
  releases: [version, '0.9.0', '0.8.0'].map((releaseVersion) => ({
    version: releaseVersion,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    publishedAt: release.publishedAt,
    availability: 'available',
  })),
};

export const releasePage = consumerExactReleasePageCodec.encode({
  package: {
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: release,
  },
  release,
  history,
});

const directoryPage: ConsumerDirectoryPageV1 = {
  items: [{
    packageId,
    type: 'dlc',
    publisher: null,
    latestRelease: release,
    recentAvailableVersions: history.releases.map((item) => item.version),
    thumbnail: null,
  }],
  nextCursor: null,
};

const overview: ConsumerReleaseContentV1 = {
  packageId,
  version,
  availability: 'available',
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: { items: entries.slice(0, CONSUMER_RELEASE_ENTRY_PAGE_ITEMS), totalCount: entries.length, truncated: true },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: release.relations,
};

export const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  consumerRegistry: {
    query: async (query) => {
      if (query.kind === 'directory') return { kind: 'directory', projection: directoryPage };
      if (query.kind !== 'exact-release') return unavailable();
      return { kind: 'exact-release', projection: releasePage.data };
    },
    collection: () => directoryPage.items,
    packageCover: () => null,
  },
  releaseContent: {
    matchesEntries: unavailable,
    open: async () => overview,
    query: async (_packageId, _version, view) => {
      if (view.kind !== 'entries') return unavailable();
      const items = entries.slice(view.offset, view.offset + CONSUMER_RELEASE_ENTRY_PAGE_ITEMS);
      const nextOffset = view.offset + items.length;
      return {
        kind: 'entries',
        projection: {
          packageId,
          version,
          offset: view.offset,
          items,
          totalCount: entries.length,
          nextOffset: nextOffset < entries.length ? nextOffset : null,
        },
      };
    },
  },
  retry: unavailable,
  copyPinnedBytesForPreview: unavailable,
  cardManifest: unavailable,
};
