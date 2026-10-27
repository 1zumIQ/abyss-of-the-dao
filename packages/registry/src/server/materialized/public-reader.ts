import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import 'server-only';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  packageListResponseDataSchemaV1,
  publicExactReleaseDetailSchemaV3,
  publicPackageDetailSchemaV3,
  publicPublisherDetailSchemaV1,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseEntriesProjectionSchemaV3,
  publicReleaseHistorySchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseReadmeSourceSchemaV1,
  publicReleaseRelationsProjectionSchemaV1,
  registryReleaseReadmeRawApiPath,
  registryTargetsResponseDataSchemaV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicExactReleaseDetailV3,
  type PublicPackageDetailV3,
  type PublicPublisherDetailV1,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntriesV3,
  type PublicReleaseHistoryV1,
  type PublicReleaseReadmeSourceV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseRelationsV1,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseDataV1,
} from '@daoyuan/registry/domain';
import {
  releaseDocumentAssetEntries,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { createPublicReleaseReadmePreview } from '@daoyuan/registry/domain/readme-preview';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

import { createMaterializedRegistryQuery } from './query';
import {
  loadVerifiedMaterializedReleaseDocument,
  type MaterializedReleaseDocumentByteFetcher,
  type VerifiedMaterializedReleaseDocumentV1,
} from './release-document';
import type { MaterializedRegistryReader } from './registry-reader';

type PackageInput = Readonly<{ packageId: string }>;
type ReleaseInput = Readonly<{ packageId: string; version: string }>;
type PublisherInput = Readonly<{ publisherId: string }>;

type MaterializedRegistryPublicReader = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (input: PackageInput) => Promise<PublicPackageDetailV3>;
  getReleaseHistory: (input: PackageInput) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (input: ReleaseInput) => Promise<PublicExactReleaseDetailV3>;
  getReleaseReadme: (input: ReleaseInput) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (
    input: ReleaseInput,
  ) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseEntries: (input: ReleaseInput) => Promise<PublicReleaseEntriesV3>;
  getReleaseAssets: (input: ReleaseInput) => Promise<PublicReleaseAssetsV1>;
  getReleaseRelations: (input: ReleaseInput) => Promise<PublicReleaseRelationsV1>;
  getPublisher: (input: PublisherInput) => Promise<PublicPublisherDetailV1>;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseDataV1>;
}>;

type MaterializedRegistryPublicReaderOptions = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  fetchReleaseDocumentBytes: MaterializedReleaseDocumentByteFetcher;
}>;

function resolveImmutableContentUrl(contentBaseUrl: string, pathname: string): string {
  const resolved = new URL(pathname, contentBaseUrl).toString();
  if (resolved !== `${contentBaseUrl}${pathname}`) {
    throw new TypeError('Materialized public resource escaped its content origin');
  }
  return resolved;
}

function orderedReleaseEntries(document: ReleaseDocument) {
  const project = (entryId: string, ordinal: number) => {
    const entry = document.entries[entryId];
    if (entry === undefined) {
      throw new TypeError('ReleaseDocument ordering references a missing entry');
    }
    return {
      entryId,
      kind: entry.type,
      ordinal,
      defaultEnabled: entry.defaultEnabled,
    };
  };
  // Ordinals restart in each signed order group: Worldbook, Regex, then scripts.
  return [
    ...document.ordering.worldbookOrder.map(project),
    ...document.ordering.regexOrder.map(project),
    ...document.ordering.scriptOrder.map(project),
  ];
}

function orderedReleaseAssets(
  contentBaseUrl: string,
  document: ReleaseDocument,
) {
  return releaseDocumentAssetEntries(document)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([assetId, asset]) => ({
      assetId,
      label: asset.label,
      path: asset.path,
      blobId: asset.blobId,
      sha256: asset.sha256,
      mimeType: asset.mediaType,
      width: asset.width,
      height: asset.height,
      byteLength: asset.byteLength,
      url: resolveImmutableContentUrl(contentBaseUrl, asset.pathname),
    }));
}

function projectOverview(
  verified: VerifiedMaterializedReleaseDocumentV1,
): PublicExactReleaseDetailV3 {
  const { workshopPackage, release, document } = verified;
  return publicExactReleaseDetailSchemaV3.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    version: release.version,
    availability: release.availability,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    contentCounts: {
      worldbook: release.counts.worldbookEntries,
      character: release.counts.characterEntries,
      regex: release.counts.regexEntries,
      script: release.counts.scriptEntries,
      assets: release.counts.assets,
      openingPresets: release.counts.openingPresets,
    },
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    hasReadme: document.readme !== null,
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      downloadUrl: release.availability === 'available'
        ? registryArtifactDownloadApiPath(
            workshopPackage.packageId,
            release.version,
          )
        : null,
    },
    publishedAt: release.publishedAt,
  });
}

function projectReadme(
  verified: VerifiedMaterializedReleaseDocumentV1,
  contentBaseUrl: string,
): PublicReleaseReadmeV1 {
  const { workshopPackage, release, document } = verified;
  return publicReleaseReadmeSchemaV1.parse({
    packageId: workshopPackage.packageId,
    version: release.version,
    ...createPublicReleaseReadmePreview(document.readme),
    rawUrl: registryReleaseReadmeRawApiPath(
      workshopPackage.packageId,
      release.version,
    ),
    allowedImageUrls: orderedReleaseAssets(contentBaseUrl, document)
      .map(({ url }) => url),
  });
}

function projectReadmeSource(
  verified: VerifiedMaterializedReleaseDocumentV1,
): PublicReleaseReadmeSourceV1 {
  return publicReleaseReadmeSourceSchemaV1.parse({
    packageId: verified.workshopPackage.packageId,
    version: verified.release.version,
    readme: verified.document.readme,
  });
}

function projectEntries(
  verified: VerifiedMaterializedReleaseDocumentV1,
): PublicReleaseEntriesV3 {
  return publicReleaseEntriesProjectionSchemaV3.parse({
    packageId: verified.workshopPackage.packageId,
    version: verified.release.version,
    entries: orderedReleaseEntries(verified.document),
  });
}

function projectAssets(
  verified: VerifiedMaterializedReleaseDocumentV1,
  contentBaseUrl: string,
): PublicReleaseAssetsV1 {
  return publicReleaseAssetsProjectionSchemaV1.parse({
    packageId: verified.workshopPackage.packageId,
    version: verified.release.version,
    assets: orderedReleaseAssets(contentBaseUrl, verified.document),
  });
}

function projectRelations(
  verified: VerifiedMaterializedReleaseDocumentV1,
): PublicReleaseRelationsV1 {
  const candidates = [
    ...Object.entries(verified.document.dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
    })),
    ...Object.entries(verified.document.conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    return byTargetId !== 0
      ? byTargetId
      : left.kind === 'dependency' ? -1 : 1;
  });
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  const packageId = verified.workshopPackage.packageId;
  const version = verified.release.version;
  return publicReleaseRelationsProjectionSchemaV1.parse({
    packageId,
    version,
    availability: verified.release.availability,
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({ targetId, range })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range })),
    truncated: candidates.length > preview.length,
    completeArtifactUrl: verified.release.availability === 'available'
      ? registryArtifactDownloadApiPath(packageId, version)
      : null,
  });
}

/**
 * Composes every public read from exactly one verified current
 * Index generation and, when needed, one hash-bound ReleaseDocument. There is
 * deliberately no persistence or fallback port in this dependency surface.
 */
export function createMaterializedRegistryPublicReader(
  options: MaterializedRegistryPublicReaderOptions,
): MaterializedRegistryPublicReader {
  const readVerifiedRelease = async (input: ReleaseInput) => {
    const snapshot = await options.loadSnapshot();
    const verified = await loadVerifiedMaterializedReleaseDocument(
      snapshot,
      input.packageId,
      input.version,
      options.fetchReleaseDocumentBytes,
    );
    return Object.freeze({ snapshot, verified });
  };

  return Object.freeze({
    async listPackages(query) {
      const snapshot = await options.loadSnapshot();
      return packageListResponseDataSchemaV1.parse(
        await createMaterializedRegistryQuery(snapshot).listPackages(query),
      );
    },

    async getLatestPackage(input) {
      const snapshot = await options.loadSnapshot();
      const query = createMaterializedRegistryQuery(snapshot);
      const detail = query.getPackage(input.packageId);
      if (detail.latestRelease === null) {
        return publicPackageDetailSchemaV3.parse({
          packageId: detail.packageId,
          type: detail.type,
          publisher: detail.publisher,
          latestRelease: null,
        });
      }
      const verified = await loadVerifiedMaterializedReleaseDocument(
        snapshot,
        detail.packageId,
        detail.latestRelease.version,
        options.fetchReleaseDocumentBytes,
      );
      return publicPackageDetailSchemaV3.parse({
        packageId: detail.packageId,
        type: detail.type,
        publisher: detail.publisher,
        latestRelease: projectOverview(verified),
      });
    },

    async getReleaseHistory(input) {
      const snapshot = await options.loadSnapshot();
      return publicReleaseHistorySchemaV1.parse(
        createMaterializedRegistryQuery(snapshot).getReleaseHistory(input.packageId),
      );
    },

    async getExactRelease(input) {
      return projectOverview((await readVerifiedRelease(input)).verified);
    },

    async getReleaseReadme(input) {
      const { snapshot, verified } = await readVerifiedRelease(input);
      return projectReadme(verified, snapshot.descriptor.contentBaseUrl);
    },

    async getReleaseReadmeSource(input) {
      return projectReadmeSource((await readVerifiedRelease(input)).verified);
    },

    async getReleaseEntries(input) {
      return projectEntries((await readVerifiedRelease(input)).verified);
    },

    async getReleaseAssets(input) {
      const { snapshot, verified } = await readVerifiedRelease(input);
      return projectAssets(verified, snapshot.descriptor.contentBaseUrl);
    },

    async getReleaseRelations(input) {
      return projectRelations((await readVerifiedRelease(input)).verified);
    },

    async getPublisher(input) {
      const snapshot = await options.loadSnapshot();
      return publicPublisherDetailSchemaV1.parse(
        createMaterializedRegistryQuery(snapshot).getPublisher(input.publisherId),
      );
    },

    async listPublisherPackages(publisherId, query) {
      const snapshot = await options.loadSnapshot();
      return packageListResponseDataSchemaV1.parse(
        await createMaterializedRegistryQuery(snapshot)
          .listPublisherPackages(publisherId, query),
      );
    },

    async listTargets(query) {
      const snapshot = await options.loadSnapshot();
      return registryTargetsResponseDataSchemaV1.parse(
        await createMaterializedRegistryQuery(snapshot).listTargets(query),
      );
    },
  });
}
