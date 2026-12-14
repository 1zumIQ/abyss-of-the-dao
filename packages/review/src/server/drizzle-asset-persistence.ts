import 'server-only';

import {
  normalizedPrivateImageMetadataSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import { decodeFrozenSubmissionAssetEntry } from '@daoyuan/domain/submission/content';
import { readRevisionReleaseId } from '@daoyuan/publication/server/publication-evidence';
import {
  readVerifiedPackageReleaseAssetIdentity,
} from '@daoyuan/publication/server/release-asset-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopReleasePublications,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopValidationRuns,
} from '@daoyuan/database/workshop/schema';
import {
  asServerOwnedPathname,
  isAuthenticPrivateImageBlobPathname,
} from '@daoyuan/blob/workshop';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  reviewPersistenceFailure,
  reviewPersistenceSuccess,
} from './drizzle-read-persistence';
import type {
  ReviewAssetStorageSource,
  ReviewPersistenceResult,
  ReviewSubmissionAccessRead,
  ReviewSubmissionAssetRead,
  WorkshopReviewAssetPersistence,
} from './persistence';
import { projectReviewReleaseAssetStorageSource } from './release-asset-source';

type ReviewReleaseAssetStorageSource = Extract<
  ReviewAssetStorageSource,
  Readonly<{ kind: 'release_asset' }>
>;

const readReleaseAssetSource = Effect.fn('review.read-release-asset-source')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetId: string;
    frozen: NormalizedPrivateImageMetadataV1 & Readonly<{
      environment: 'preview' | 'production';
    }>;
  }>,
): Effect.fn.Return<ReviewReleaseAssetStorageSource | null, unknown> {
  const source = yield* readVerifiedPackageReleaseAssetIdentity(transaction, {
    packageRecordId: input.packageRecordId,
    releaseId: input.releaseId,
    assetId: input.assetId,
    environment: input.frozen.environment,
    frozen: input.frozen,
  });
  return source ? projectReviewReleaseAssetStorageSource(source) : null;
});

/**
 * One image's entry of the frozen submission content and the rows that say
 * where its bytes live. The content, snapshot and report envelopes stay in
 * the database: the entry alone binds the preview to its frozen image.
 */
const readFrozenAssetRow = Effect.fn('review.read-frozen-asset-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  assetId: string,
) {
  const [row] = yield* awaitPort(transaction.select({
    packageRecordId: workshopSubmissions.packageRecordId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    schemaVersion: sql<unknown>`${workshopValidationRuns.submissionCandidateEnvelope} -> 'schemaVersion'`,
    asset: sql<unknown>`${workshopValidationRuns.submissionCandidateEnvelope} -> 'data' -> 'assets' -> ${assetId}::text`,
    publicationStatus: workshopReleasePublications.status,
    plannedReleaseId: workshopReleasePublications.plannedReleaseId,
  }).from(workshopSubmissions).innerJoin(
    workshopValidationRuns,
    eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
      eq(workshopPackageVersionWorkflows.packageRecordId, workshopSubmissions.packageRecordId),
    ),
  ).leftJoin(
    workshopReleasePublications,
    eq(workshopReleasePublications.submissionId, workshopSubmissions.submissionId),
  ).where(eq(workshopSubmissions.submissionId, submissionId)));
  return row;
});

const readSubmissionAsset = Effect.fn('review.read-submission-asset')(function* (
  transaction: WorkshopDatabaseTransaction,
  submission: ReviewSubmissionAccessRead,
  assetId: string,
): Effect.fn.Return<ReviewPersistenceResult<ReviewSubmissionAssetRead>, unknown> {
  // The caller's access read found this live submission visible in this
  // transaction; only the image's frozen identity and its storage remain.
  const { submissionId } = submission.queueItem;
  const row = yield* readFrozenAssetRow(transaction, submissionId, assetId);
  if (!row) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  const entry = decodeFrozenSubmissionAssetEntry(row.schemaVersion, row.asset);
  if (!entry.ok) {
    return entry.reason === 'absent'
      ? reviewPersistenceFailure('SUBMISSION_NOT_FOUND')
      : reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', entry.error);
  }
  const { packageRecordId } = row;
  const source = entry.asset.source;
  if (source.kind === 'inherited_release') {
    if (source.assetId !== assetId || row.baseReleaseId !== source.releaseId) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    const storageSource = yield* readReleaseAssetSource(transaction, {
      packageRecordId,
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

  const releasedTo = Effect.fn('review.released-to')(function* (releaseId: string | null) {
    const storageSource = releaseId === null ? null : (yield* readReleaseAssetSource(transaction, {
      packageRecordId,
      releaseId,
      assetId,
      frozen: source,
    }));
    if (storageSource === null) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    return reviewPersistenceSuccess(Object.freeze({
      submissionId,
      assetId,
      source: storageSource,
    }));
  });
  // A succeeded publication released the draft image into its release.
  if (row.publicationStatus === 'succeeded') return yield* releasedTo(row.plannedReleaseId);

  const assetRecordId = assetId.slice('asset_'.length);
  const [storage] = yield* awaitPort(transaction.select({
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
  )));
  // A rejected Submission's image leaves once its revision published it unchanged.
  if (!storage) {
    return yield* releasedTo((yield* readRevisionReleaseId(transaction, { packageRecordId, submissionId })));
  }
  if (storage.etag === null || storage.packageRecordId === null) {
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
  if (
    storage.privateObjectId !== source.privateObjectId
    || storage.packageRecordId !== packageRecordId
    || storage.environment !== source.environment
    || storage.state !== 'active'
    || !isAuthenticPrivateImageBlobPathname(storage.pathname, {
      packageRecordId,
      privateObjectId: source.privateObjectId,
      sha256: source.sha256,
    })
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
      pathname: asServerOwnedPathname(storage.pathname),
      etag: storage.etag,
      blobId: source.blobId,
      sha256: source.sha256,
      mimeType: source.mimeType,
      byteLength: source.byteLength,
      width: source.width,
      height: source.height,
    }),
  }));
});

export function createDrizzleWorkshopReviewAssetPersistence():
WorkshopReviewAssetPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({ readSubmissionAsset: promiseFunction(readSubmissionAsset) });
}
