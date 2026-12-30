import { projectBoundedReleaseRelations, releaseIneligibleComponentIds } from '@daoyuan/registry/domain';
import 'server-only';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  publicExactReleaseDetailSchema,
  publicPackageDetailSchema,
  publicReleaseArtifactUrl,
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
import { publicThumbnail, releaseEntryCounts } from '@daoyuan/registry/domain/public-index-query';
import {
  projectOrderedReleaseAssets,
  projectPublicReleaseEntries,
  projectPublicReleaseReadme,
  projectReleaseBrowse,
} from '@daoyuan/registry/domain/release-document-presentation';
import type { ConsumerReleaseContentViewV1 } from '@daoyuan/registry/domain/release-browse';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createMaterializedRegistryQuery, type MaterializedRegistryQuery } from './query';
import {
  readVerifiedMaterializedReleaseDocument,
  readFreshMaterializedReleaseDocument,
  type MaterializedReleaseReader,
  type MaterializedReleaseDocumentFailure,
  type VerifiedMaterializedReleaseDocumentV1,
} from './release-document';
import {
  declareSnapshotReadFailure,
  type MaterializedRegistryReadError,
  type MaterializedRegistrySnapshot,
} from './registry-reader';

type PackageInput = Readonly<{ packageId: string }>;
type ReleaseInput = Readonly<Pick<PublicExactReleaseDetail, 'packageId' | 'version'>>;
type PublisherInput = Readonly<{ publisherId: string }>;

export type MaterializedRegistryPublicReader = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (input: PackageInput) => Promise<PublicPackageDetail>;
  getReleaseHistory: (input: PackageInput) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (input: ReleaseInput) => Promise<PublicExactReleaseDetail>;
  getReleaseReadme: (input: ReleaseInput) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (
    input: ReleaseInput,
  ) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseBrowse: (input: ReleaseInput, view: ConsumerReleaseContentViewV1) => Promise<ReturnType<typeof projectReleaseBrowse>>;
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

type VerifiedRelease = Readonly<{
  snapshot: MaterializedRegistrySnapshot;
  verified: VerifiedMaterializedReleaseDocumentV1;
}>;

function projectOverview(
  verified: VerifiedMaterializedReleaseDocumentV1,
  contentBaseUrl: string,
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
    thumbnail: publicThumbnail(release.thumbnail, contentBaseUrl),
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    contentCounts: {
      ...releaseEntryCounts(release),
      assets: release.counts.assets,
      openingPresets: release.counts.openingPresets,
    },
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    // Keep original conflicts visible until Preview determines their owners.
    ineligibleComponentIds: releaseIneligibleComponentIds(document.conflicts),
    hasReadme: document.readme !== null,
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      downloadUrl: publicReleaseArtifactUrl({ packageId: workshopPackage.packageId, ...release }),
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
    ...projectPublicReleaseReadme(contentBaseUrl, document),
    rawUrl: registryReleaseReadmeRawApiPath(
      workshopPackage.packageId,
      release.version,
    ),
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
    entries: projectPublicReleaseEntries(verified.document),
  });
}

function projectAssets(
  verified: VerifiedMaterializedReleaseDocumentV1,
  contentBaseUrl: string,
): PublicReleaseAssetsV1 {
  return publicReleaseAssetsProjectionSchemaV1.parse({
    packageId: verified.workshopPackage.packageId,
    version: verified.release.version,
    assets: projectOrderedReleaseAssets(contentBaseUrl, verified.document),
  });
}

function projectRelations(
  verified: VerifiedMaterializedReleaseDocumentV1,
): PublicReleaseRelations {
  const relations = projectBoundedReleaseRelations(verified.document.dependencies, verified.document.conflicts);
  const packageId = verified.workshopPackage.packageId;
  const version = verified.release.version;
  // Relations stay as signed; a historical card-component dependency also
  // names the node resolution reads it as.
  return publicReleaseRelationsProjectionSchema.parse({
    packageId,
    version,
    availability: verified.release.availability,
    dependencies: relations.dependencies,
    conflicts: relations.conflicts,
    ineligibleComponentIds: relations.ineligibleComponentIds,
    truncated: relations.truncated,
    completeArtifactUrl: publicReleaseArtifactUrl({ packageId, ...verified.release }),
  });
}

/**
 * Composes every public read from exactly one verified current
 * Index generation and, when needed, one hash-bound ReleaseDocument. There is
 * deliberately no persistence or fallback port in this dependency surface.
 */
export function createMaterializedRegistryPublicReader(
  options: MaterializedReleaseReader,
): MaterializedRegistryPublicReader {
  const currentSnapshot = portStep(() => options.loadSnapshot(), declareSnapshotReadFailure);
  const currentQuery = Effect.map(currentSnapshot, createMaterializedRegistryQuery);
  const releaseDocument = (
    snapshot: MaterializedRegistrySnapshot, packageId: string, version: string,
  ) => (
    readVerifiedMaterializedReleaseDocument(
      snapshot, packageId, version, options.fetchReleaseDocumentBytes, 'listed', options.releaseDocuments,
    )
  );

  const verifiedRelease = Effect.fn('registry.materialized.public-release')(function* (
    input: ReleaseInput,
  ): Effect.fn.Return<VerifiedRelease, MaterializedRegistryReadError | MaterializedReleaseDocumentFailure> {
    const snapshot = yield* currentSnapshot;
    const verified = yield* releaseDocument(snapshot, input.packageId, input.version);
    return Object.freeze({ snapshot, verified });
  });

  // The Index-only shell can serve an expired signed generation for indexing.
  // A new interactive projection requires freshness on both sides of the document read.
  const browse = Effect.fn('registry.materialized.browse')(function* (input: ReleaseInput, view: ConsumerReleaseContentViewV1) {
    const verified = yield* readFreshMaterializedReleaseDocument(
      options, input, view.kind === 'search' ? 'available' : 'listed',
    );
    if (!verified) return null;
    return yield* Effect.try({
      try: () => projectReleaseBrowse(verified, view),
      catch: (cause) => cause,
    });
  });

  const latestPackage = Effect.fn('registry.materialized.public-latest-package')(function* (input: PackageInput) {
    const snapshot = yield* currentSnapshot;
    const detail = yield* Effect.try({
      try: () => createMaterializedRegistryQuery(snapshot).getPackage(input.packageId),
      catch: (cause) => cause,
    });
    const latestRelease = detail.latestRelease === null
      ? null
      : projectOverview(
          yield* releaseDocument(snapshot, detail.packageId, detail.latestRelease.version),
          snapshot.descriptor.contentBaseUrl,
        );
    return publicPackageDetailSchema.parse({ ...detail, latestRelease });
  });

  // A query throws its refusals and may answer with a Promise.
  const fromIndex = <A>(read: (index: MaterializedRegistryQuery) => A | Promise<A>): Promise<A> => runPromise(
    Effect.flatMap(currentQuery, (index) => portStep(() => read(index))),
  );
  const fromRelease = <A>(
    input: ReleaseInput,
    project: (release: VerifiedRelease) => A,
  ): Promise<A> => runPromise(Effect.map(verifiedRelease(input), project));

  return Object.freeze({
    listPackages: (query) => fromIndex((index) => index.listPackages(query)),
    getLatestPackage: (input) => runPromise(latestPackage(input)),
    getReleaseHistory: (input) => fromIndex((index) => index.getReleaseHistory(input.packageId)),
    getExactRelease: (input) => fromRelease(
      input,
      ({ snapshot, verified }) => projectOverview(verified, snapshot.descriptor.contentBaseUrl),
    ),
    getReleaseReadme: (input) => fromRelease(
      input,
      ({ snapshot, verified }) => projectReadme(verified, snapshot.descriptor.contentBaseUrl),
    ),
    getReleaseReadmeSource: (input) => fromRelease(input, ({ verified }) => projectReadmeSource(verified)),
    getReleaseBrowse: (input, view) => runPromise(browse(input, view)),
    getReleaseEntries: (input) => fromRelease(input, ({ verified }) => projectEntries(verified)),
    getReleaseAssets: (input) => fromRelease(
      input,
      ({ snapshot, verified }) => projectAssets(verified, snapshot.descriptor.contentBaseUrl),
    ),
    getReleaseRelations: (input) => fromRelease(input, ({ verified }) => projectRelations(verified)),
    getPublisher: (input) => fromIndex((index) => index.getPublisher(input.publisherId)),
    listPublisherPackages: (publisherId, query) => fromIndex((index) => index.listPublisherPackages(publisherId, query)),
    listTargets: (query) => fromIndex((index) => index.listTargets(query)),
  });
}
