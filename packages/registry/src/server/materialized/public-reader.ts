import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import 'server-only';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  publicExactReleaseDetailSchema,
  publicPackageDetailSchema,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseEntriesProjectionSchema,
  publicReleaseReadmeSchemaV1,
  publicReleaseReadmeSourceSchemaV1,
  publicReleaseRelationsProjectionSchema,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicExactReleaseDetail,
  type PublicPackageDetail,
  type PublicPublisherDetailV1,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntries,
  type PublicReleaseHistoryV1,
  type PublicReleaseReadmeSourceV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseRelations,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseData,
} from '@daoyuan/registry/domain/contracts';
import {
  registryReleaseReadmeRawApiPath,
} from '@daoyuan/registry/domain/routes';
import {
  registryEntryCountKey,
  releaseDocumentAssetEntries,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { createReadmePreview } from '@daoyuan/domain/readme-preview';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryKindsAt } from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  isWorkshopReplacementEntry,
  workshopReplacementEntries,
} from '@daoyuan/domain/entry-content/facts';
import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';

import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { createMaterializedRegistryQuery, type MaterializedRegistryQuery } from './query';
import {
  readVerifiedMaterializedReleaseDocument,
  type MaterializedReleaseDocumentByteFetcher,
  type VerifiedMaterializedReleaseDocumentV1,
} from './release-document';
import type { MaterializedRegistryReader, MaterializedRegistrySnapshot } from './registry-reader';

type PackageInput = Readonly<{ packageId: string }>;
type ReleaseInput = Readonly<{ packageId: string; version: string }>;
type PublisherInput = Readonly<{ publisherId: string }>;

type MaterializedRegistryPublicReader = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (input: PackageInput) => Promise<PublicPackageDetail>;
  getReleaseHistory: (input: PackageInput) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (input: ReleaseInput) => Promise<PublicExactReleaseDetail>;
  getReleaseReadme: (input: ReleaseInput) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (
    input: ReleaseInput,
  ) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseEntries: (input: ReleaseInput) => Promise<PublicReleaseEntries>;
  getReleaseAssets: (input: ReleaseInput) => Promise<PublicReleaseAssetsV1>;
  getReleaseRelations: (input: ReleaseInput) => Promise<PublicReleaseRelations>;
  getPublisher: (input: PublisherInput) => Promise<PublicPublisherDetailV1>;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseData>;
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
    if (entry === undefined || isWorkshopReplacementEntry(entry)) {
      throw new TypeError('ReleaseDocument ordering references a missing entry');
    }
    return {
      entryId,
      kind: entry.type,
      operation: 'add' as const,
      ordinal,
      defaultEnabled: entry.defaultEnabled,
    };
  };
  // Ordinals restart in each signed ordering, in signed inventory order. A
  // replacement has no slot: replacements follow by binary entry ID.
  return [
    ...WORKSHOP_ENTRY_ORDERING_KEYS.flatMap((key) => document.ordering[key].map(project)),
    ...workshopReplacementEntries(document.entries).map(([entryId, entry]) => ({
      entryId,
      kind: entry.type,
      operation: 'replace' as const,
      target: entry.target,
    })),
  ];
}

/**
 * The node resolution reads one signed dependency as, when it differs from
 * the declared target: a historical card component reads as the core or the
 * official character-pool DLC.
 */
function interpretedDependencyTargetId(targetId: string, range: string): string | null {
  const [interpreted] = normalizeReleaseRelations({ dependencies: { [targetId]: range }, conflicts: {} }).dependencies;
  return interpreted === undefined || interpreted.targetId === targetId ? null : interpreted.targetId;
}

/** The card components a release's signed conflicts name, by ascending binary ID. */
function releaseIneligibleComponentIds(conflicts: Readonly<Record<string, string>>): string[] {
  return [...normalizeReleaseRelations({ dependencies: {}, conflicts }).ineligibleComponentIds]
    .sort(compareBinaryText);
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
): PublicExactReleaseDetail {
  const { workshopPackage, release, document } = verified;
  return publicExactReleaseDetailSchema.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    version: release.version,
    availability: release.availability,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    contentCounts: {
      ...Object.fromEntries(workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
        .map((kind) => [kind, release.counts[registryEntryCountKey(kind)]])),
      assets: release.counts.assets,
      openingPresets: release.counts.openingPresets,
    },
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    // A historical release that conflicts with a card component stays listed
    // with its signed relations, marked as installable on no card.
    ineligibleComponentIds: releaseIneligibleComponentIds(document.conflicts),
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
    ...createReadmePreview(document.readme),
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
): PublicReleaseEntries {
  return publicReleaseEntriesProjectionSchema.parse({
    packageId: verified.workshopPackage.packageId,
    version: verified.release.version,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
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
): PublicReleaseRelations {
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
  // Relations stay as signed; a historical card-component dependency also
  // names the node resolution reads it as.
  return publicReleaseRelationsProjectionSchema.parse({
    packageId,
    version,
    availability: verified.release.availability,
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({
        targetId,
        range,
        interpretedTargetId: interpretedDependencyTargetId(targetId, range),
      })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range, interpretedTargetId: null })),
    ineligibleComponentIds: releaseIneligibleComponentIds(verified.document.conflicts),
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
  const currentSnapshot = Effect.tryPromise({ try: () => options.loadSnapshot(), catch: (cause) => cause });
  const currentQuery = Effect.map(currentSnapshot, createMaterializedRegistryQuery);
  const releaseDocument = (snapshot: MaterializedRegistrySnapshot, packageId: string, version: string) => (
    readVerifiedMaterializedReleaseDocument(snapshot, packageId, version, options.fetchReleaseDocumentBytes)
  );

  const verifiedRelease = Effect.fn('registry.materialized.public-release')(function* (input: ReleaseInput) {
    const snapshot = yield* currentSnapshot;
    const verified = yield* releaseDocument(snapshot, input.packageId, input.version);
    return Object.freeze({ snapshot, verified });
  });

  const latestPackage = Effect.fn('registry.materialized.public-latest-package')(function* (input: PackageInput) {
    const snapshot = yield* currentSnapshot;
    const detail = createMaterializedRegistryQuery(snapshot).getPackage(input.packageId);
    if (detail.latestRelease === null) {
      return publicPackageDetailSchema.parse({
        packageId: detail.packageId,
        type: detail.type,
        publisher: detail.publisher,
        latestRelease: null,
      });
    }
    const verified = yield* releaseDocument(snapshot, detail.packageId, detail.latestRelease.version);
    return publicPackageDetailSchema.parse({
      packageId: detail.packageId,
      type: detail.type,
      publisher: detail.publisher,
      latestRelease: projectOverview(verified),
    });
  });

  // A projection or query that throws rejects the read, as its async body once did.
  const run = <A>(read: Effect.Effect<A, unknown>): Promise<A> => (
    runServerEffect(read.pipe(Effect.catchDefect(Effect.fail)))
  );
  // The Index query's directory reads are Promise ports shared with the Workshop app.
  const fromQueryPort = <A>(read: (current: MaterializedRegistryQuery) => Promise<A>): Promise<A> => run(
    Effect.flatMap(currentQuery, (current) => Effect.tryPromise({ try: () => read(current), catch: (cause) => cause })),
  );
  const fromRelease = <A>(
    input: ReleaseInput,
    project: (release: Effect.Success<ReturnType<typeof verifiedRelease>>) => A,
  ): Promise<A> => run(Effect.map(verifiedRelease(input), project));

  return Object.freeze({
    listPackages: (query) => fromQueryPort((current) => current.listPackages(query)),
    getLatestPackage: (input) => run(latestPackage(input)),
    getReleaseHistory: (input) => run(Effect.map(
      currentQuery,
      (current) => current.getReleaseHistory(input.packageId),
    )),
    getExactRelease: (input) => fromRelease(input, ({ verified }) => projectOverview(verified)),
    getReleaseReadme: (input) => fromRelease(
      input,
      ({ snapshot, verified }) => projectReadme(verified, snapshot.descriptor.contentBaseUrl),
    ),
    getReleaseReadmeSource: (input) => fromRelease(input, ({ verified }) => projectReadmeSource(verified)),
    getReleaseEntries: (input) => fromRelease(input, ({ verified }) => projectEntries(verified)),
    getReleaseAssets: (input) => fromRelease(
      input,
      ({ snapshot, verified }) => projectAssets(verified, snapshot.descriptor.contentBaseUrl),
    ),
    getReleaseRelations: (input) => fromRelease(input, ({ verified }) => projectRelations(verified)),
    getPublisher: (input) => run(Effect.map(currentQuery, (current) => current.getPublisher(input.publisherId))),
    listPublisherPackages: (publisherId, query) => fromQueryPort(
      (current) => current.listPublisherPackages(publisherId, query),
    ),
    listTargets: (query) => fromQueryPort((current) => current.listTargets(query)),
  });
}
