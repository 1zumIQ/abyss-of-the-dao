import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import {
  decodePersistedPublicationBuildPlan,
} from '@/modules/publication/server/canonical';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleases,
  workshopPrivateImageObjects,
  workshopReleasePublications,
  workshopReleasePublicationObjects,
  workshopSubmissionPrivateImageReferences,
} from '@/platform/database/schema';
import { buildPrivateImageBlobPathname } from '@/platform/blob';
import { and, eq } from 'drizzle-orm';

import { hashPersistedReviewEnvelope } from './canonical';
import {
  projectPersistedReviewSubmission,
  readReviewSubmissionContextRows,
  reviewPersistenceFailure,
  reviewPersistenceSuccess,
} from './drizzle-read-persistence';
import type {
  ReviewAssetStorageSource,
  ReviewPersistenceResult,
  ReviewSubmissionAssetRead,
  WorkshopReviewAssetPersistence,
} from './persistence';
import { projectReviewReleaseAssetStorageSource } from './release-asset-source';

type ReviewReleaseAssetStorageSource = Extract<
  ReviewAssetStorageSource,
  Readonly<{ kind: 'release_asset' }>
>;

async function readReleaseAssetSource(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetId: string;
    frozen: NormalizedPrivateImageMetadataV1;
  }>,
): Promise<ReviewReleaseAssetStorageSource | null> {
  const [releaseAsset] = await transaction.select({
    packageRecordId: workshopPackageReleaseAssets.packageRecordId,
    releaseId: workshopPackageReleaseAssets.releaseId,
    assetId: workshopPackageReleaseAssets.assetId,
    blobId: workshopReleasePublicationObjects.blobId,
    sha256: workshopReleasePublicationObjects.sha256,
    normalizerVersion: workshopReleasePublicationObjects.normalizerVersion,
    mimeType: workshopReleasePublicationObjects.mimeType,
    width: workshopReleasePublicationObjects.width,
    height: workshopReleasePublicationObjects.height,
    byteLength: workshopReleasePublicationObjects.byteLength,
    blurDataURL: workshopReleasePublicationObjects.blurDataUrl,
    storeIdentity: workshopReleasePublicationObjects.storeIdentity,
    pathname: workshopReleasePublicationObjects.pathname,
    url: workshopReleasePublicationObjects.url,
    downloadUrl: workshopReleasePublicationObjects.downloadUrl,
    etag: workshopReleasePublicationObjects.etag,
    environment: workshopPackageReleases.environment,
    version: workshopPackageReleases.version,
    buildPlanEnvelope: workshopReleasePublications.inputEnvelope,
    buildPlanHash: workshopReleasePublications.inputHash,
  }).from(workshopPackageReleaseAssets).innerJoin(
    workshopPackageReleases,
    and(
      eq(
        workshopPackageReleases.releaseId,
        workshopPackageReleaseAssets.releaseId,
      ),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssets.packageRecordId,
      ),
    ),
  ).innerJoin(
    workshopReleasePublications,
    eq(
      workshopReleasePublications.releasePublicationId,
      workshopPackageReleases.releasePublicationId,
    ),
  ).innerJoin(
    workshopReleasePublicationObjects,
    eq(
      workshopReleasePublicationObjects.objectId,
      workshopPackageReleaseAssets.objectId,
    ),
  ).where(and(
    eq(workshopPackageReleaseAssets.packageRecordId, input.packageRecordId),
    eq(workshopPackageReleaseAssets.releaseId, input.releaseId),
    eq(
      workshopPackageReleaseAssets.assetId,
      input.assetId.slice('asset_'.length),
    ),
  ));
  if (
    !releaseAsset
    || !releaseAsset.blobId
    || !releaseAsset.sha256
    || !releaseAsset.normalizerVersion
    || releaseAsset.width === null
    || releaseAsset.height === null
    || releaseAsset.byteLength === null
    || releaseAsset.blurDataURL === null
    || releaseAsset.url === null
    || releaseAsset.downloadUrl === null
    || releaseAsset.etag === null
  ) return null;

  let expectedPublicOrigin: string;
  try {
    if (
      releaseAsset.buildPlanHash
        !== hashPersistedReviewEnvelope(releaseAsset.buildPlanEnvelope)
    ) return null;
    const buildPlan = decodePersistedPublicationBuildPlan(
      releaseAsset.buildPlanEnvelope,
      releaseAsset.buildPlanHash,
    ).data;
    if (
      buildPlan.configuration !== 'configured'
      || buildPlan.plannedReleaseId !== releaseAsset.releaseId
      || buildPlan.sourceLineage.packageRecordId !== input.packageRecordId
      || buildPlan.environment !== releaseAsset.environment
      || buildPlan.publicStoreIdentity !== releaseAsset.storeIdentity
    ) return null;
    expectedPublicOrigin = buildPlan.publicOrigin;
  } catch {
    return null;
  }
  return projectReviewReleaseAssetStorageSource({
    expectedPackageRecordId: input.packageRecordId,
    expectedReleaseId: input.releaseId,
    expectedAssetId: input.assetId,
    expectedEnvironment: releaseAsset.environment,
    expectedPublicOrigin,
    frozen: input.frozen,
    persisted: {
      ...releaseAsset,
      blobId: releaseAsset.blobId,
      sha256: releaseAsset.sha256,
      normalizerVersion: releaseAsset.normalizerVersion,
      width: releaseAsset.width,
      height: releaseAsset.height,
      byteLength: releaseAsset.byteLength,
      blurDataURL: releaseAsset.blurDataURL,
      url: releaseAsset.url,
      downloadUrl: releaseAsset.downloadUrl,
      etag: releaseAsset.etag,
    },
  });
}

async function readSubmissionAsset(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  assetId: string,
): Promise<ReviewPersistenceResult<ReviewSubmissionAssetRead>> {
  const context = await readReviewSubmissionContextRows(transaction, submissionId);
  if (!context || context.packageDeletedAt !== null) {
    return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  }
  const submission = await projectPersistedReviewSubmission(transaction, context);
  if (!submission) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  const asset = submission.content.assets[assetId];
  if (!asset) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  const source = asset.source;
  if (source.kind === 'inherited_release') {
    if (source.assetId !== assetId || context.baseReleaseId !== source.releaseId) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const storageSource = await readReleaseAssetSource(transaction, {
      packageRecordId: context.submission.packageRecordId,
      releaseId: source.releaseId,
      assetId,
      frozen: source,
    });
    if (storageSource === null) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    return reviewPersistenceSuccess(Object.freeze({
      submissionId,
      assetId,
      source: storageSource,
    }));
  }

  if (
    submission.decision?.outcome === 'approved'
    && submission.decision.releasePublication.status === 'succeeded'
  ) {
    const [publication] = await transaction.select({
      releasePublicationId: workshopReleasePublications.releasePublicationId,
      plannedReleaseId: workshopReleasePublications.plannedReleaseId,
      status: workshopReleasePublications.status,
    }).from(workshopReleasePublications).where(eq(
      workshopReleasePublications.submissionId,
      submissionId,
    ));
    if (
      !publication?.plannedReleaseId
      || publication.status !== 'succeeded'
      || publication.releasePublicationId
        !== submission.decision.releasePublication.releasePublicationId
    ) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    const storageSource = await readReleaseAssetSource(transaction, {
      packageRecordId: context.submission.packageRecordId,
      releaseId: publication.plannedReleaseId,
      assetId,
      frozen: source,
    });
    if (storageSource === null) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    return reviewPersistenceSuccess(Object.freeze({
      submissionId,
      assetId,
      source: storageSource,
    }));
  }

  const assetRecordId = assetId.slice('asset_'.length);
  const [storage] = await transaction.select({
    referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    environment: workshopPrivateImageObjects.environment,
    state: workshopPrivateImageObjects.state,
    pathname: workshopPrivateImageObjects.pathname,
    blobId: workshopPrivateImageObjects.blobId,
    sha256: workshopPrivateImageObjects.sha256,
    mimeType: workshopPrivateImageObjects.mimeType,
    normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    blurDataURL: workshopPrivateImageObjects.blurDataUrl,
    etag: workshopPrivateImageObjects.etag,
  }).from(workshopSubmissionPrivateImageReferences).innerJoin(
    workshopPrivateImageObjects,
    eq(
      workshopPrivateImageObjects.privateObjectId,
      workshopSubmissionPrivateImageReferences.privateObjectId,
    ),
  ).where(and(
    eq(workshopSubmissionPrivateImageReferences.submissionId, submissionId),
    eq(workshopSubmissionPrivateImageReferences.assetId, assetRecordId),
  ));
  if (!storage || storage.etag === null || storage.packageRecordId === null) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const storageMetadata = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: storage.normalizerVersion,
    blobId: storage.blobId,
    sha256: storage.sha256,
    mimeType: storage.mimeType,
    width: storage.width,
    height: storage.height,
    byteLength: storage.byteLength,
    blurDataURL: storage.blurDataURL,
  });
  const expectedPathname = buildPrivateImageBlobPathname({
    packageRecordId: context.submission.packageRecordId,
    draftId: context.submission.draftId,
    privateObjectId: source.privateObjectId,
    sha256: source.sha256,
  });
  if (
    storage.privateObjectId !== source.privateObjectId
    || storage.packageRecordId !== context.submission.packageRecordId
    || storage.environment !== source.environment
    || storage.state !== 'active'
    || storage.pathname !== expectedPathname
    || storage.referenceBlobId !== source.blobId
    || !storageMetadata.success
    || !sameNormalizedPrivateImageMetadata(source, storageMetadata.data)
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  return reviewPersistenceSuccess(Object.freeze({
    submissionId,
    assetId,
    source: Object.freeze({
      kind: source.kind,
      environment: source.environment,
      privateObjectId: source.privateObjectId,
      access: 'private' as const,
      pathname: expectedPathname,
      etag: storage.etag,
      blobId: source.blobId,
      sha256: source.sha256,
      mimeType: source.mimeType,
      byteLength: source.byteLength,
      width: source.width,
      height: source.height,
    }),
  }));
}

export function createDrizzleWorkshopReviewAssetPersistence():
WorkshopReviewAssetPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({ readSubmissionAsset });
}
