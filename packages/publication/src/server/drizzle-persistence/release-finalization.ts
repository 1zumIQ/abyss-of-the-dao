import 'server-only';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { isCardOwner } from '@daoyuan/content/workshop-identity';

import {
  insertFrozenEntryContentReferences,
  retainReleasedEntryContentObjects,
} from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
} from '@daoyuan/domain/assets';
import {
  transitionDisposablePrivateImageToPendingDelete,
} from '@daoyuan/assets/server/private-image-gc-transition';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import { workshopPackageTagsSchema } from '@daoyuan/domain/dymod/package-tags';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import type {
  PackageReleasePrivateData,
  PackageReleaseEntry,
  PublicationBuildData,
} from '@daoyuan/publication/domain';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseEntries,
  workshopPackageReleaseLineage,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublicationAttempts,
  workshopPublicationBuilds,
  workshopPrivateImageObjects,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  CompletePublicationFinalizationResult,
  MaterializeReleaseRecord,
  MaterializeReleaseResult,
  PublicationPersistenceResult,
  VerifiedPublicationEnvelope,
} from '../persistence';
import { projectPackageRelease } from '../release-projector';

import {
  exactFence,
  failure,
  lockAttempt,
  lockPublicationState,
  mapObject,
  publicationPlanMatchesLineage,
  success,
  type AttemptRow,
  type ObjectRow,
  type PublicationStateRow,
} from './shared';

/**
 * The existing release's replay identity. The build and plan envelopes are
 * left out: the immutable rows they belong to are compared by hash.
 */
const existingReleaseReplayColumns = {
  releaseId: workshopPackageReleaseLineage.releaseId,
  releasePublicationId: workshopPackageReleaseLineage.releasePublicationId,
  buildId: workshopPackageReleaseLineage.buildId,
  approvalDecisionId: workshopPackageReleaseLineage.approvalDecisionId,
  submissionId: workshopPackageReleaseLineage.submissionId,
  packageRecordId: workshopPackageReleaseLineage.packageRecordId,
  workItemId: workshopPackageReleaseLineage.workItemId,
  snapshotId: workshopPackageReleaseLineage.snapshotId,
  snapshotHash: workshopPackageReleaseLineage.snapshotHash,
  validationRunId: workshopPackageReleaseLineage.validationRunId,
  rulesetVersion: workshopPackageReleaseLineage.rulesetVersion,
  reportHash: workshopPackageReleaseLineage.reportHash,
  contentHash: workshopPackageReleaseLineage.contentHash,
  packageId: workshopPackageReleaseLineage.packageId,
  version: workshopPackageReleaseLineage.version,
  displayName: workshopPackageReleaseLineage.displayName,
  summary: workshopPackageReleaseLineage.summary,
  tags: workshopPackageReleaseLineage.tags,
  baseReleaseId: workshopPackageReleaseLineage.baseReleaseId,
  environment: workshopPackageReleaseLineage.environment,
  buildPlanHash: workshopPackageReleaseLineage.buildPlanHash,
  buildHash: workshopPackageReleaseLineage.buildHash,
  buildProfileHash: workshopPackageReleaseLineage.buildProfileHash,
  authoringSnapshotHash: workshopPackageReleaseLineage.authoringSnapshotHash,
  manifestEnvelope: workshopPackageReleaseLineage.manifestEnvelope,
  manifestHash: workshopPackageReleaseLineage.manifestHash,
  manifestByteLength: workshopPackageReleaseLineage.manifestByteLength,
  signatureAlgorithm: workshopPackageReleaseLineage.signatureAlgorithm,
  signingKeyId: workshopPackageReleaseLineage.signingKeyId,
  trustDomain: workshopPackageReleaseLineage.trustDomain,
  artifactObjectId: workshopPackageReleaseLineage.artifactObjectId,
  artifactStore: workshopPackageReleaseLineage.artifactStore,
  artifactStoreIdentity: workshopPackageReleaseLineage.artifactStoreIdentity,
  artifactPathname: workshopPackageReleaseLineage.artifactPathname,
  artifactDownloadUrl: workshopPackageReleaseLineage.artifactDownloadUrl,
  artifactEtag: workshopPackageReleaseLineage.artifactEtag,
  artifactSha256: workshopPackageReleaseLineage.artifactSha256,
  artifactByteLength: workshopPackageReleaseLineage.artifactByteLength,
  artifactContentType: workshopPackageReleaseLineage.artifactContentType,
  publishedAt: workshopPackageReleaseLineage.publishedAt,
};

type ExistingReleaseReplayRow = Pick<
  typeof workshopPackageReleaseLineage.$inferSelect,
  keyof typeof existingReleaseReplayColumns
>;

/**
 * The operation columns of one release entry row: an addition keeps its
 * order slot and default switch, a replacement names its target instead.
 */
function releaseEntryOperationColumns(entry: PackageReleaseEntry) {
  return entry.operation === 'replace'
    ? {
        operation: 'replace' as const,
        orderGroup: null,
        ordinal: null,
        defaultEnabled: null,
        targetOwnerId: entry.target.packageId,
        targetEntryId: entry.target.entryId,
      }
    : {
        operation: 'add' as const,
        orderGroup: entry.orderGroup,
        ordinal: entry.ordinal,
        defaultEnabled: entry.defaultEnabled,
        targetOwnerId: null,
        targetEntryId: null,
      };
}

/**
 * A stored release entry in the projection's shape. Columns the CHECK keeps
 * null for the row's operation are dropped; a row breaking that shape yields
 * a value no projection equals.
 */
function persistedReleaseEntry(
  row: typeof workshopPackageReleaseEntries.$inferSelect,
): Record<string, unknown> {
  const identity = { entryId: `entry_${row.entryId}`, kind: row.kind };
  const file = { archivePath: row.archivePath, contentHash: row.contentHash, byteLength: row.byteLength };
  return row.operation === 'replace'
    ? {
        ...identity,
        operation: 'replace',
        target: { packageId: row.targetOwnerId, entryId: row.targetEntryId },
        ...file,
      }
    : {
        ...identity,
        operation: 'add',
        orderGroup: row.orderGroup,
        ordinal: row.ordinal,
        ...file,
        defaultEnabled: row.defaultEnabled,
      };
}

const buildManifestWireSchema = z.object({
  data: z.object({
    signedManifest: z.object({ manifest: z.unknown() }),
  }),
});

function sameReleaseReplay(
  row: ExistingReleaseReplayRow,
  release: PackageReleasePrivateData,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  publication: PublicationStateRow,
): boolean {
  const content = release.authoringSnapshot.data.content.data;
  const lineage = release.sourceLineage;
  const manifest = build.data.signedManifest;
  const buildWire = buildManifestWireSchema.safeParse(build.envelope);
  if (!buildWire.success) return false;
  const persistedTags = workshopPackageTagsSchema.safeParse(row.tags);
  if (!persistedTags.success) return false;
  return row.releaseId === release.releaseId
    && row.releasePublicationId === release.releasePublicationId
    && row.buildId === build.data.buildId
    && row.approvalDecisionId === lineage.approvalDecisionId
    && row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.validationRunId === lineage.validationRunId
    && row.rulesetVersion === lineage.rulesetVersion
    && row.reportHash === lineage.reportHash
    && row.contentHash === lineage.contentHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version
    && row.displayName === content.package.displayName
    && row.summary === content.summary
    && safeCanonicalJsonEquals(persistedTags.data, content.tags)
    && row.baseReleaseId === lineage.baseReleaseId
    && row.environment === release.environment
    && row.buildPlanHash === publication.inputHash
    && row.buildHash === build.hash
    && row.buildProfileHash === build.data.buildProfileHash
    && row.authoringSnapshotHash === release.authoringSnapshotHash
    && safeCanonicalJsonEquals(
      row.manifestEnvelope,
      buildWire.data.data.signedManifest.manifest,
    )
    && row.manifestHash === manifest.sha256
    && row.manifestByteLength === manifest.byteLength
    && row.signatureAlgorithm === manifest.signature.algorithm
    && row.signingKeyId === manifest.signature.keyId
    && row.trustDomain === manifest.signature.trustDomain
    && row.artifactObjectId === release.artifact.objectId
    && row.artifactStore === 'private'
    && row.artifactStoreIdentity === release.artifact.storeIdentity
    && row.artifactPathname === release.artifact.pathname
    && row.artifactDownloadUrl === null
    && row.artifactEtag === release.artifact.etag
    && row.artifactSha256 === release.artifact.sha256
    && row.artifactByteLength === release.artifact.byteLength
    && row.artifactContentType === release.artifact.contentType
    && row.publishedAt.toISOString() === release.publishedAt;
}

const sameReleaseProjectionReplay = Effect.fn('publication.same-release-projection-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  row: ExistingReleaseReplayRow,
  release: PackageReleasePrivateData,
  build: VerifiedPublicationEnvelope<PublicationBuildData>,
  publication: PublicationStateRow,
): Effect.fn.Return<boolean, unknown> {
  if (!sameReleaseReplay(row, release, build, publication)) return false;

  const [authoringSnapshot] = yield* awaitPort(transaction.select().from(
    workshopPackageReleaseAuthoringSnapshots,
  ).where(and(
    eq(workshopPackageReleaseAuthoringSnapshots.releaseId, release.releaseId),
  )).for('update'));
  if (
    !authoringSnapshot
    || authoringSnapshot.sourceSubmissionId !== release.sourceLineage.submissionId
    || authoringSnapshot.sourceContentHash !== release.sourceLineage.contentHash
    || !safeCanonicalJsonEquals(authoringSnapshot.snapshotEnvelope, release.authoringSnapshot)
    || authoringSnapshot.snapshotHash !== release.authoringSnapshotHash
    || authoringSnapshot.createdAt.toISOString() !== release.publishedAt
  ) return false;

  const relationRows = yield* awaitPort(transaction.select().from(
    workshopPackageReleaseRelations,
  ).where(eq(
    workshopPackageReleaseRelations.releaseId,
    release.releaseId,
  )).orderBy(
    asc(workshopPackageReleaseRelations.relationKind),
    asc(workshopPackageReleaseRelations.targetId),
  ).for('update'));
  if (relationRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedRelations = relationRows.map((relation) => ({
    relationKind: relation.relationKind,
    targetKind: relation.targetKind,
    targetId: relation.targetId,
    targetPackageRecordId: relation.targetPackageRecordId,
    versionRange: relation.versionRange,
  })).sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  const expectedRelations = [...release.relations].sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  if (!safeCanonicalJsonEquals(persistedRelations, expectedRelations)) return false;

  const entryRows = yield* awaitPort(transaction.select().from(
    workshopPackageReleaseEntries,
  ).where(eq(
    workshopPackageReleaseEntries.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseEntries.entryId)).for('update'));
  if (entryRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedEntries = entryRows.map(persistedReleaseEntry);
  const expectedEntries = [...release.entries].sort((left, right) => (
    left.entryId < right.entryId ? -1 : left.entryId > right.entryId ? 1 : 0
  ));
  if (!safeCanonicalJsonEquals(persistedEntries, expectedEntries)) return false;

  yield* awaitPort(transaction.select({
    assetId: workshopPackageReleaseAssets.assetId,
  }).from(
    workshopPackageReleaseAssets,
  ).where(eq(
    workshopPackageReleaseAssets.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssets.assetId)).for('update'));
  const assetRows = yield* awaitPort(transaction.select().from(
    workshopPackageReleaseAssetLineage,
  ).where(eq(
    workshopPackageReleaseAssetLineage.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssetLineage.assetId)));
  if (assetRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedAssets = assetRows.map((asset) => ({
    objectId: asset.objectId,
    publicStoreIdentity: asset.storeIdentity,
    pathname: asset.pathname,
    url: asset.url,
    downloadUrl: asset.downloadUrl,
    etag: asset.etag,
    assetId: `asset_${asset.assetId}`,
    label: asset.label,
    virtualPath: asset.virtualPath,
    normalizerVersion: asset.normalizerVersion,
    blobId: asset.blobId,
    sha256: asset.sha256,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.byteLength,
    blurDataURL: asset.blurDataUrl,
  }));
  const expectedAssets = [...release.assets].sort((left, right) => (
    left.assetId < right.assetId ? -1 : left.assetId > right.assetId ? 1 : 0
  )).map(({ contentType: _contentType, ...asset }) => asset);
  return safeCanonicalJsonEquals(persistedAssets, expectedAssets);
});

function sameVerifiedReleaseObjectInventory(
  release: PackageReleasePrivateData,
  rows: readonly ObjectRow[],
): PublicationPersistenceResult<boolean> {
  try {
    const ledgers = rows.map(mapObject);
    if (
      ledgers.length !== release.assets.length + 1
      || ledgers.some(({ status, destination, owner, environment }) => (
        status !== 'verified'
        || destination === null
        || owner.packageRecordId !== release.sourceLineage.packageRecordId
        || owner.packageId !== release.sourceLineage.packageId
        || owner.version !== release.sourceLineage.version
        || environment !== release.environment
      ))
      || ledgers.some((ledger) => (
        ledger.buildPlanHash !== release.build.data.buildPlanHash
        || ledger.objectInventoryHash !== release.build.data.objectInventoryHash
        || ledger.publicOrigin !== release.build.data.buildPlan.data.publicOrigin
      ))
    ) return success(false);

    const artifact = ledgers.find(({ object }) => object.kind === 'artifact');
    if (
      artifact === undefined
      || artifact.object.kind !== 'artifact'
      || artifact.destination?.store !== 'private'
      || artifact.objectId !== release.artifact.objectId
      || artifact.storeIdentity !== release.artifact.storeIdentity
      || artifact.pathname !== release.artifact.pathname
      || artifact.destination.etag !== release.artifact.etag
      || artifact.destination.contentType !== release.artifact.contentType
      || artifact.object.sha256 !== release.artifact.sha256
      || artifact.object.byteLength !== release.artifact.byteLength
    ) return success(false);

    const assetLedgers = new Map(ledgers.flatMap((ledger) => (
      ledger.object.kind === 'asset' ? [[ledger.objectId, ledger] as const] : []
    )));
    return success(assetLedgers.size === release.assets.length
      && release.assets.every((asset) => {
        const ledger = assetLedgers.get(asset.objectId);
        return ledger !== undefined
          && ledger.object.kind === 'asset'
          && ledger.destination?.store === 'public'
          && ledger.storeIdentity === asset.publicStoreIdentity
          && ledger.pathname === asset.pathname
          && ledger.destination.url === asset.url
          && ledger.destination.downloadUrl === asset.downloadUrl
          && ledger.destination.etag === asset.etag
          && ledger.destination.contentType === asset.contentType
          && ledger.object.assetId === asset.assetId
          && ledger.object.normalizerVersion === asset.normalizerVersion
          && ledger.object.blobId === asset.blobId
          && ledger.object.sha256 === asset.sha256
          && ledger.object.mimeType === asset.mimeType
          && ledger.object.width === asset.width
          && ledger.object.height === asset.height
          && ledger.object.byteLength === asset.byteLength
          && ledger.object.blurDataURL === asset.blurDataURL;
      }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

type ReleaseFinalizationContext = Readonly<{
  release: PackageReleasePrivateData;
  packages: readonly (typeof workshopPackages.$inferSelect)[];
  publication: PublicationStateRow;
  attempt: AttemptRow;
  objects: readonly ObjectRow[];
  existingRelease: ExistingReleaseReplayRow | null;
  build: VerifiedPublicationEnvelope<PublicationBuildData>;
  submissionAssets: StoredSubmissionContentData['assets'];
}>;

type SubmissionPrivateImageReleasePlan = readonly Readonly<{
  privateObjectId: string;
}>[];

type RevisedSubmissionPrivateImageReleasePlan = readonly Readonly<{
  submissionId: string;
  assetId: string;
  privateObjectId: string;
}>[];

/**
 * The rejected Submissions this release revises, nearest first: the one its
 * work item was revised from, then the one that Submission's work item was
 * revised from, and so on. A rejected Submission has at most one revision.
 */
const readRevisedSubmissionLineage = Effect.fn('publication.read-revised-submission-lineage')(function* (
  transaction: WorkshopDatabaseTransaction,
  release: PackageReleasePrivateData,
): Effect.fn.Return<readonly string[], unknown> {
  const { packageRecordId } = release.sourceLineage;
  const sourceWorkflow = alias(workshopPackageVersionWorkflows, 'source_workflow');
  const lineage: string[] = [];
  const visited = new Set([release.sourceLineage.submissionId]);
  let workItemId = release.sourceLineage.workItemId;
  for (;;) {
    const [source] = yield* awaitPort(transaction.select({
      submissionId: workshopSubmissions.submissionId,
      workItemId: workshopSubmissions.workItemId,
    }).from(workshopPackageVersionWorkflows).innerJoin(
      workshopSubmissions,
      and(
        eq(workshopSubmissions.submissionId, workshopPackageVersionWorkflows.revisedFromSubmissionId),
        eq(workshopSubmissions.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
      ),
    ).innerJoin(
      sourceWorkflow,
      and(
        eq(sourceWorkflow.packageRecordId, workshopSubmissions.packageRecordId),
        eq(sourceWorkflow.workItemId, workshopSubmissions.workItemId),
        eq(sourceWorkflow.status, 'rejected'),
      ),
    ).where(and(
      eq(workshopPackageVersionWorkflows.packageRecordId, packageRecordId),
      eq(workshopPackageVersionWorkflows.workItemId, workItemId),
    )).limit(1));
    if (!source || visited.has(source.submissionId)) return Object.freeze(lineage);
    visited.add(source.submissionId);
    lineage.push(source.submissionId);
    workItemId = source.workItemId;
  }
});

/**
 * A rejected Submission keeps private copies of the images its revision
 * inherited. Once the revision's release publishes an asset with the same
 * identity and bytes, that public copy serves the rejected history, so the
 * private owner is released. A changed or removed image keeps its copy.
 */
const lockRevisedSubmissionPrivateImageReleasePlan = Effect.fn('publication.lock-revised-submission-private-image-release-plan')(function* (
  transaction: WorkshopDatabaseTransaction,
  release: PackageReleasePrivateData,
): Effect.fn.Return<RevisedSubmissionPrivateImageReleasePlan, unknown> {
  if (release.assets.length === 0) return Object.freeze([]);
  const submissionIds = yield* readRevisedSubmissionLineage(transaction, release);
  if (submissionIds.length === 0) return Object.freeze([]);
  const references = yield* awaitPort(transaction.select({
    submissionId: workshopSubmissionPrivateImageReferences.submissionId,
    assetId: workshopSubmissionPrivateImageReferences.assetId,
    privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    resourceKind: workshopPrivateImageObjects.resourceKind,
    state: workshopPrivateImageObjects.state,
    objectBlobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    blurDataURL: workshopPrivateImageObjects.blurDataUrl,
    quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(inArray(
    workshopSubmissionPrivateImageReferences.submissionId,
    [...submissionIds],
  )).orderBy(
    asc(workshopPrivateImageObjects.privateObjectId),
    asc(workshopSubmissionPrivateImageReferences.submissionId),
    asc(workshopSubmissionPrivateImageReferences.assetId),
  ).for('update', { of: workshopPrivateImageObjects }));

  const publicAssetById = new Map(release.assets.map((asset) => (
    [asset.assetId, asset]
  )));
  return Object.freeze(references.flatMap((reference) => {
    const publicAsset = publicAssetById.get(`asset_${reference.assetId}`);
    const objectMetadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
      normalizerVersion: reference.normalizerVersion,
      blobId: reference.objectBlobId,
      sha256: reference.sha256,
      mimeType: reference.mimeType,
      width: reference.width,
      height: reference.height,
      byteLength: reference.byteLength,
      blurDataURL: reference.blurDataURL,
    });
    const servedByRelease = publicAsset !== undefined
      && reference.packageRecordId === release.sourceLineage.packageRecordId
      && reference.environment === release.environment
      && reference.resourceKind === 'image'
      && reference.state === 'active'
      && reference.quotaReleasedAt === null
      && reference.referenceBlobId === reference.objectBlobId
      && objectMetadata.success
      && sameNormalizedPrivateImageMetadata(objectMetadata.data, publicAsset);
    return servedByRelease
      ? [Object.freeze({
          submissionId: reference.submissionId,
          assetId: reference.assetId,
          privateObjectId: reference.privateObjectId,
        })]
      : [];
  }));
});

/** `submissionAssets` are the frozen Submission's, verified by readFinalization. */
const lockSubmissionPrivateImageReleasePlan = Effect.fn('publication.lock-submission-private-image-release-plan')(function* (
  transaction: WorkshopDatabaseTransaction,
  release: PackageReleasePrivateData,
  submissionAssets: StoredSubmissionContentData['assets'],
): Effect.fn.Return<SubmissionPrivateImageReleasePlan | null, unknown> {
  const frozenPrivateAssets = Object.entries(submissionAssets).filter((entry): entry is [
    string,
    typeof entry[1] & Readonly<{
      source: Extract<typeof entry[1]['source'], { kind: 'draft_private' }>;
    }>,
  ] => entry[1].source.kind === 'draft_private');
  const references = yield* awaitPort(transaction.select({
    assetId: workshopSubmissionPrivateImageReferences.assetId,
    privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    objectBlobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    blurDataURL: workshopPrivateImageObjects.blurDataUrl,
    referenceCount: workshopPrivateImageObjects.referenceCount,
    mutableReferenceCount: workshopPrivateImageObjects.mutableReferenceCount,
    quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(eq(
    workshopSubmissionPrivateImageReferences.submissionId,
    release.sourceLineage.submissionId,
  )).orderBy(
    asc(workshopPrivateImageObjects.privateObjectId),
    asc(workshopSubmissionPrivateImageReferences.assetId),
  ).for('update', { of: workshopPrivateImageObjects }));
  if (references.length !== frozenPrivateAssets.length) return null;

  const referenceByAssetId = new Map(references.map((reference) => (
    [`asset_${reference.assetId}`, reference]
  )));
  const publicAssetById = new Map(release.assets.map((asset) => (
    [asset.assetId, asset]
  )));
  for (const [assetId, frozenAsset] of frozenPrivateAssets) {
    const reference = referenceByAssetId.get(assetId);
    const publicAsset = publicAssetById.get(assetId);
    const objectMetadata = reference
      ? normalizedPrivateImageMetadataSchemaV1.safeParse({
          normalizerVersion: reference.normalizerVersion,
          blobId: reference.objectBlobId,
          sha256: reference.sha256,
          mimeType: reference.mimeType,
          width: reference.width,
          height: reference.height,
          byteLength: reference.byteLength,
          blurDataURL: reference.blurDataURL,
        })
      : null;
    if (
      !reference
      || !publicAsset
      || frozenAsset.blobId !== frozenAsset.source.blobId
      || reference.privateObjectId !== frozenAsset.source.privateObjectId
      || reference.referenceBlobId !== frozenAsset.source.blobId
      || reference.packageRecordId !== release.sourceLineage.packageRecordId
      || reference.environment !== release.environment
      || reference.environment !== frozenAsset.source.environment
      || reference.state !== 'active'
      || reference.objectBlobId !== frozenAsset.source.blobId
      || reference.referenceCount <= reference.mutableReferenceCount
      || reference.quotaReleasedAt !== null
      || objectMetadata === null
      || !objectMetadata.success
      || !sameNormalizedPrivateImageMetadata(
        frozenAsset.source,
        objectMetadata.data,
      )
      || !sameNormalizedPrivateImageMetadata(frozenAsset.source, publicAsset)
    ) return null;
  }
  return Object.freeze(references.map(({ privateObjectId }) => (
    Object.freeze({ privateObjectId })
  )));
});

const releaseSubmissionPrivateImageOwners = Effect.fn('publication.release-submission-private-image-owners')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  plan: SubmissionPrivateImageReleasePlan,
  revisedPlan: RevisedSubmissionPrivateImageReleasePlan,
): Effect.fn.Return<readonly string[], unknown> {
  if (plan.length === 0 && revisedPlan.length === 0) return Object.freeze([]);
  if (plan.length > 0) {
    const deleted = yield* awaitPort(transaction.delete(
      workshopSubmissionPrivateImageReferences,
    ).where(eq(
      workshopSubmissionPrivateImageReferences.submissionId,
      submissionId,
    )).returning({
      privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    }));
    if (deleted.length !== plan.length) {
      throw new Error('Workshop successful Submission private owners changed');
    }
  }
  for (const reference of revisedPlan) {
    const [deleted] = yield* awaitPort(transaction.delete(
      workshopSubmissionPrivateImageReferences,
    ).where(and(
      eq(workshopSubmissionPrivateImageReferences.submissionId, reference.submissionId),
      eq(workshopSubmissionPrivateImageReferences.assetId, reference.assetId),
      eq(workshopSubmissionPrivateImageReferences.privateObjectId, reference.privateObjectId),
    )).returning({
      privateObjectId: workshopSubmissionPrivateImageReferences.privateObjectId,
    }));
    if (!deleted) {
      throw new Error('Workshop revised Submission private owners changed');
    }
  }

  const privateObjectIds = [...new Set([...plan, ...revisedPlan].map(({ privateObjectId }) => (
    privateObjectId
  )))].sort(compareBinaryText);
  const objects = yield* awaitPort(transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    state: workshopPrivateImageObjects.state,
    referenceCount: workshopPrivateImageObjects.referenceCount,
    unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
  }).from(workshopPrivateImageObjects).where(inArray(
    workshopPrivateImageObjects.privateObjectId,
    privateObjectIds,
  )).orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update'));
  if (objects.length !== privateObjectIds.length) {
    throw new Error('Workshop successful Submission private objects changed');
  }

  const cleanupOutboxIds: string[] = [];
  for (const object of objects) {
    if (object.state !== 'active') {
      throw new Error('Workshop successful Submission private object is not active');
    }
    if (object.referenceCount > 0) {
      if (object.unreferencedAt !== null) {
        throw new Error('Workshop retained private object has an invalid tombstone');
      }
      continue;
    }
    if (object.unreferencedAt === null) {
      throw new Error('Workshop released private object has no unreferenced time');
    }
    const pendingDelete = yield* transitionDisposablePrivateImageToPendingDelete(
      transaction,
      object.privateObjectId,
      object.unreferencedAt,
    );
    if (!pendingDelete) {
      throw new Error('Workshop successful Submission private object could not enter GC');
    }
    const scheduled = yield* awaitPort(scheduleAssetGcCleanup(transaction, {
      outboxId: uuidV7(),
      privateObjectId: pendingDelete.privateObjectId,
      availableAt: pendingDelete.pendingDeleteAt,
    }));
    cleanupOutboxIds.push(scheduled.outboxId);
  }
  return Object.freeze(cleanupOutboxIds);
});

/**
 * Acquires the shared package -> publication -> attempt -> object -> release -> build lock order.
 * `release` was projected from `record.finalization` in this call; the locked
 * rows must still carry that read's immutable identities.
 */
const lockReleaseFinalizationContext = Effect.fn('publication.lock-release-finalization-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
  release: PackageReleasePrivateData,
): Effect.fn.Return<PublicationPersistenceResult<ReleaseFinalizationContext>, unknown> {
  const { finalization } = record;
  const targetPackageRecordIds = release.relations.flatMap((relation) => (
    relation.targetKind === 'package' ? [relation.targetPackageRecordId] : []
  ));
  const packageRecordIds = [...new Set([
    release.sourceLineage.packageRecordId,
    ...targetPackageRecordIds,
  ])].sort(compareBinaryText);
  const packages = yield* awaitPort(transaction.select().from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update'));
  if (packages.length !== packageRecordIds.length) return failure('not_found');
  const packageByRecord = new Map(packages.map((row) => [row.packageRecordId, row]));
  if (
    packageByRecord.get(release.sourceLineage.packageRecordId)?.packageId
      !== release.sourceLineage.packageId
    || release.relations.some((relation) => relation.targetKind === 'package' && (
      packageByRecord.get(relation.targetPackageRecordId)?.packageId !== relation.targetId
    ))
  ) return failure('state_conflict');

  const publication = yield* lockPublicationState(transaction, record.fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = yield* lockAttempt(
    transaction,
    record.fence.releasePublicationId,
    record.fence.attemptId,
  );
  if (!attempt) return failure('not_found');
  yield* awaitPort(transaction.select({
    objectId: workshopReleasePublicationObjects.objectId,
  }).from(
    workshopReleasePublicationObjects,
  ).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    record.fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update'));
  const objects = yield* awaitPort(transaction.select().from(
    workshopReleasePublicationObjectLineage,
  ).where(eq(
    workshopReleasePublicationObjectLineage.releasePublicationId,
    record.fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjectLineage.ordinal)));
  const [lockedExistingRelease] = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(
    workshopPackageReleases,
  ).where(eq(
    workshopPackageReleases.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update'));
  const [existingRelease] = lockedExistingRelease
    ? (yield* awaitPort(transaction.select(existingReleaseReplayColumns).from(
        workshopPackageReleaseLineage,
      ).where(eq(
        workshopPackageReleaseLineage.releaseId,
        lockedExistingRelease.releaseId,
      ))))
    : [];
  if (lockedExistingRelease && !existingRelease) return failure('data_integrity');
  if (!exactFence(publication, record.fence) && !(
    existingRelease
    && publication.status === 'succeeded'
    && attempt.status === 'succeeded'
  )) return failure('fence_lost');
  // Builds are insert-only (workshop_guard_publication_build), so the build
  // readFinalization verified in full stands for the locked row it names.
  const [lockedBuild] = yield* awaitPort(transaction.select({
    buildId: workshopPublicationBuilds.buildId,
    buildHash: workshopPublicationBuilds.buildHash,
  }).from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update'));
  if (
    lockedBuild?.buildHash !== finalization.build.hash
    || lockedBuild.buildId !== finalization.build.data.buildId
    || finalization.build.data.buildPlanHash !== publication.inputHash
    || publication.plannedReleaseId !== release.releaseId
    || !publicationPlanMatchesLineage(publication, finalization.build.data.buildPlan.data)
    || finalization.submissionContent.hash !== publication.contentHash
  ) return failure('data_integrity');
  return success(Object.freeze({
    release,
    packages,
    publication,
    attempt,
    objects,
    existingRelease: existingRelease ?? null,
    build: finalization.build,
    submissionAssets: finalization.submissionContent.data.assets,
  }));
});

const materializeVerifiedRelease = Effect.fn('publication.materialize-verified-release')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: ReleaseFinalizationContext,
): Effect.fn.Return<PublicationPersistenceResult<MaterializeReleaseResult>, unknown> {
  const {
    release,
    packages,
    publication,
    objects,
    existingRelease,
    build: persistedBuild,
  } = context;
  const inventory = sameVerifiedReleaseObjectInventory(release, objects);
  if (!inventory.ok) return inventory;
  if (!inventory.value) return failure('data_integrity');
  if (existingRelease) {
    return (yield* sameReleaseProjectionReplay(
      transaction,
      existingRelease,
      release,
      persistedBuild,
      publication,
    ))
      ? success(Object.freeze({ releaseId: existingRelease.releaseId, changed: false }))
      : failure('data_integrity');
  }
  // An existing release may predate the single-core cutover. Only new
  // releases have to satisfy the current relation vocabulary.
  if (isCardOwner(release.sourceLineage.packageId)) return failure('state_conflict');
  if (release.relations.some(relation => relation.targetKind === 'component' && !isCardOwner(relation.targetId))) {
    return failure('data_integrity');
  }
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');
  if (sourcePackage.deletedAt !== null) return failure('state_conflict');

  const build = release.build.data;
  const lineage = release.sourceLineage;
  const content = release.authoringSnapshot.data.content.data;
  const manifest = build.signedManifest;
  const artifactObjectRow = objects.find(({ kind }) => kind === 'artifact');
  if (
    artifactObjectRow?.store !== 'private'
    || artifactObjectRow.url === null
    || artifactObjectRow.downloadUrl !== null
  ) return failure('data_integrity');
  yield* awaitPort(transaction.insert(workshopPackageReleases).values({
    releaseId: release.releaseId,
    releasePublicationId: release.releasePublicationId,
    buildId: build.buildId,
    packageRecordId: lineage.packageRecordId,
    contentHash: lineage.contentHash,
    version: lineage.version,
    displayName: content.package.displayName,
    summary: content.summary,
    tags: content.tags,
    baseReleaseId: lineage.baseReleaseId,
    environment: release.environment,
    manifestEnvelope: manifest.manifest,
    manifestHash: manifest.sha256,
    manifestByteLength: manifest.byteLength,
    signatureAlgorithm: manifest.signature.algorithm,
    signingKeyId: manifest.signature.keyId,
    trustDomain: manifest.signature.trustDomain,
    artifactObjectId: release.artifact.objectId,
    publishedAt: new Date(release.publishedAt),
  }));
  yield* awaitPort(transaction.insert(workshopPackageReleaseAuthoringSnapshots).values({
    releaseId: release.releaseId,
    sourceSubmissionId: lineage.submissionId,
    sourceContentHash: lineage.contentHash,
    snapshotEnvelope: release.authoringSnapshot,
    snapshotHash: release.authoringSnapshotHash,
    createdAt: new Date(release.publishedAt),
  }));
  // The release retains its authoring resources, so later versions inherit
  // the same private objects without copying them.
  yield* insertFrozenEntryContentReferences(
    transaction,
    { kind: 'release', releaseId: release.releaseId },
    lineage.packageRecordId,
    collectDraftEntryContentSources(content),
  );
  if (release.relations.length > 0) {
    yield* awaitPort(transaction.insert(workshopPackageReleaseRelations).values(
      release.relations.map((relation) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        relationKind: relation.relationKind,
        targetKind: relation.targetKind,
        targetId: relation.targetId,
        targetPackageRecordId: relation.targetPackageRecordId,
        versionRange: relation.versionRange,
      })),
    ));
  }
  if (release.entries.length > 0) {
    yield* awaitPort(transaction.insert(workshopPackageReleaseEntries).values(
      release.entries.map((entry) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        entryId: entry.entryId.slice('entry_'.length),
        kind: entry.kind,
        ...releaseEntryOperationColumns(entry),
        archivePath: entry.archivePath,
        contentHash: entry.contentHash,
        byteLength: entry.byteLength,
      })),
    ));
  }
  if (release.assets.length > 0) {
    yield* awaitPort(transaction.insert(workshopPackageReleaseAssets).values(
      release.assets.map((asset) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        assetId: asset.assetId.slice('asset_'.length),
        objectId: asset.objectId,
        label: asset.label,
        virtualPath: asset.virtualPath,
      })),
    ));
  }
  return success(Object.freeze({ releaseId: release.releaseId, changed: true }));
});

/** Used only while the exact release and its publication rows remain locked. */
const completeVerifiedFinalization = Effect.fn('publication.complete-verified-finalization')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
  context: ReleaseFinalizationContext,
): Effect.fn.Return<PublicationPersistenceResult<CompletePublicationFinalizationResult>, unknown> {
  const { release, packages, publication, attempt } = context;
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');

  const [workflow] = yield* awaitPort(transaction.select().from(
    workshopPackageVersionWorkflows,
  ).where(and(
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      release.sourceLineage.packageRecordId,
    ),
    eq(workshopPackageVersionWorkflows.workItemId, release.sourceLineage.workItemId),
  )).for('update'));
  if (!workflow) return failure('not_found');

  const [quotaAllocation] = yield* awaitPort(transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    release.sourceLineage.packageRecordId,
  )).for('update'));

  if (publication.status === 'succeeded') {
    const [retainedPrivateOwner] = yield* awaitPort(transaction.select({
      assetId: workshopSubmissionPrivateImageReferences.assetId,
    }).from(workshopSubmissionPrivateImageReferences).where(eq(
      workshopSubmissionPrivateImageReferences.submissionId,
      release.sourceLineage.submissionId,
    )).limit(1));
    return attempt.status === 'succeeded'
      && workflow.status === 'published'
      && sourcePackage.firstPublishedAt !== null
      && quotaAllocation === undefined
      && retainedPrivateOwner === undefined
      ? success(Object.freeze({
          releaseId: release.releaseId,
          changed: false,
          cleanupOutboxIds: Object.freeze([]),
        }))
      : failure('data_integrity');
  }
  if (
    sourcePackage.deletedAt !== null
    || workflow.status !== 'approved'
    || quotaAllocation?.workItemId !== workflow.workItemId
  ) return failure('state_conflict');
  if (
    !exactFence(publication, record.fence)
    || attempt.status !== 'running'
    || publication.plannedReleaseId !== release.releaseId
  ) return failure('fence_lost');

  const privateImageReleasePlan = yield* lockSubmissionPrivateImageReleasePlan(
    transaction,
    release,
    context.submissionAssets,
  );
  if (privateImageReleasePlan === null) return failure('data_integrity');
  const revisedImageReleasePlan = yield* lockRevisedSubmissionPrivateImageReleasePlan(
    transaction,
    release,
  );

  const lineage = release.sourceLineage;
  const publishedAt = new Date(release.publishedAt);
  const [packageUpdated] = yield* awaitPort(transaction.update(workshopPackages).set({
    firstPublishedAt: sql`coalesce(${workshopPackages.firstPublishedAt}, ${publishedAt})`,
    // Availability may have changed while this publication was running. Never
    // move the aggregate clock behind that later authority transition.
    updatedAt: sql`greatest(${workshopPackages.updatedAt}, ${publishedAt})`,
  }).where(and(
    eq(workshopPackages.packageRecordId, lineage.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).returning({ packageRecordId: workshopPackages.packageRecordId }));
  const [workflowUpdated] = yield* awaitPort(transaction.update(workshopPackageVersionWorkflows).set({
    status: 'published',
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.packageRecordId, lineage.packageRecordId),
    eq(workshopPackageVersionWorkflows.workItemId, lineage.workItemId),
    eq(workshopPackageVersionWorkflows.status, 'approved'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId }));
  const [publicationUpdated] = yield* awaitPort(transaction.update(workshopReleasePublications).set({
    status: 'succeeded',
    activeAttemptId: null,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.fence.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, record.fence.attemptId),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId }));
  const [attemptUpdated] = yield* awaitPort(transaction.update(workshopPublicationAttempts).set({
    status: 'succeeded',
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.fence.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId }));
  if (
    !packageUpdated
    || !workflowUpdated
    || !publicationUpdated
    || !attemptUpdated
  ) {
    throw new Error('Workshop publication finalization lost a locked invariant');
  }
  const cleanupOutboxIds = yield* releaseSubmissionPrivateImageOwners(
    transaction,
    lineage.submissionId,
    privateImageReleasePlan,
    revisedImageReleasePlan,
  );
  yield* retainReleasedEntryContentObjects(transaction, {
    packageRecordId: lineage.packageRecordId,
    retainedAt: publishedAt,
  });
  const [quotaReleased] = yield* awaitPort(transaction.delete(
    workshopUnpublishedQuotaAllocations,
  ).where(and(
    eq(workshopUnpublishedQuotaAllocations.packageRecordId, lineage.packageRecordId),
    eq(workshopUnpublishedQuotaAllocations.workItemId, lineage.workItemId),
  )).returning({ packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId }));
  if (
    !quotaReleased
  ) {
    throw new Error('Workshop publication finalization lost a locked invariant');
  }
  return success(Object.freeze({
    releaseId: release.releaseId,
    changed: true,
    cleanupOutboxIds,
  }));
});

/**
 * Keeps the verified context inside this transaction/call. The PackageRelease
 * is projected here from the transaction's own readFinalization result; a
 * projection error propagates as thrown. The callback may finalize Registry
 * ledgers only; it must not mutate core publication rows. The caller must
 * unwrap a failed result so the enclosing transaction rolls back.
 */
export const finalizeReleasePostCas = Effect.fn('publication.finalize-release-post-cas')(function* <RegistryResult>(
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
  finalizeRegistry: () => Promise<RegistryResult>,
): Effect.fn.Return<PublicationPersistenceResult<Readonly<{
  materialized: MaterializeReleaseResult;
  registry: RegistryResult;
  completed: CompletePublicationFinalizationResult;
}>>, unknown> {
  const release = projectPackageRelease(record.finalization, record.publishedAt);
  const context = yield* lockReleaseFinalizationContext(transaction, record, release);
  if (!context.ok) return context;
  const materialized = yield* materializeVerifiedRelease(transaction, context.value);
  if (!materialized.ok) return materialized;
  const registry = yield* awaitPort(finalizeRegistry());
  // materializeVerifiedRelease either inserted these exact locked facts or
  // verified an existing release in full. Neither path needs a second decode.
  const completed = yield* completeVerifiedFinalization(transaction, record, context.value);
  if (!completed.ok) return completed;
  return success({ materialized: materialized.value, registry, completed: completed.value });
});
