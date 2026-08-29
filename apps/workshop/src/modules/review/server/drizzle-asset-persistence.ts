import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import {
  readVerifiedPackageReleaseAssetIdentity,
} from '@/modules/publication/server/release-asset-identity';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopPrivateImageObjects,
  workshopReleasePublications,
  workshopSubmissionPrivateImageReferences,
} from '@/platform/database/schema';
import { buildPrivateImageBlobPathname } from '@/platform/blob';
import { and, eq } from 'drizzle-orm';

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
    frozen: NormalizedPrivateImageMetadataV1 & Readonly<{
      environment: 'preview' | 'production';
    }>;
  }>,
): Promise<ReviewReleaseAssetStorageSource | null> {
  const source = await readVerifiedPackageReleaseAssetIdentity(transaction, {
    packageRecordId: input.packageRecordId,
    releaseId: input.releaseId,
    assetId: input.assetId,
    environment: input.frozen.environment,
    frozen: input.frozen,
  });
  return source ? projectReviewReleaseAssetStorageSource(source) : null;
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
    draftId: context.submission.snapshotDraftId,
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
