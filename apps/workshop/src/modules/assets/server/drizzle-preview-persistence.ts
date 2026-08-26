import 'server-only';

import { hasWorkshopPackageMutationCapability } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { readMaterializedAuthoringDraft } from '@/modules/content/server/drizzle-draft-slices';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageVersionWorkflows,
  workshopPackageReleaseAssetLineage,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
} from '@/platform/database/schema';
import { and, eq, isNull } from 'drizzle-orm';

import {
  asServerOwnedPathname,
  failure,
  projectPrivateAssetPreview,
  success,
} from './drizzle-persistence-primitives';
import type {
  DraftAssetPreviewDescriptor,
  PrivateImagePreviewDescriptor,
  WorkshopImagePreviewPersistence,
} from './persistence';

export function createDrizzleWorkshopImagePreviewPersistence():
WorkshopImagePreviewPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async getPreviewDescriptor(transaction, record) {
      const [visible] = await transaction
        .select({
          object: workshopPrivateImageObjects,
          packageType: workshopPackages.type,
          ownerProfileId: workshopPackages.ownerProfileId,
        })
        .from(workshopDraftPrivateImageReferences)
        .innerJoin(
          workshopPrivateImageObjects,
          eq(
            workshopPrivateImageObjects.privateObjectId,
            workshopDraftPrivateImageReferences.privateObjectId,
          ),
        )
        .innerJoin(
          workshopAuthoringDrafts,
          eq(
            workshopAuthoringDrafts.draftId,
            workshopDraftPrivateImageReferences.draftId,
          ),
        )
        .innerJoin(
          workshopPackageVersionWorkflows,
          eq(
            workshopPackageVersionWorkflows.workItemId,
            workshopAuthoringDrafts.workItemId,
          ),
        )
        .innerJoin(
          workshopPackages,
          eq(
            workshopPackages.packageRecordId,
            workshopPackageVersionWorkflows.packageRecordId,
          ),
        )
        .where(and(
          eq(workshopPrivateImageObjects.privateObjectId, record.privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
          isNull(workshopPackages.deletedAt),
        ))
        .limit(1);
      if (
        !visible
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          visible.packageType,
          visible.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('PRIVATE_IMAGE_NOT_FOUND');
      }
      if (visible.object.etag === null) return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
      return success(Object.freeze({
        privateObjectId: visible.object.privateObjectId,
        pathname: asServerOwnedPathname(visible.object.pathname),
        blobId: visible.object.blobId,
        sha256: visible.object.sha256,
        mimeType: 'image/webp' as const,
        width: visible.object.width,
        height: visible.object.height,
        byteLength: visible.object.byteLength,
        etag: visible.object.etag,
      } satisfies PrivateImagePreviewDescriptor));
    },

    async getDraftAssetPreviewDescriptor(transaction, record) {
      const [draftRow] = await transaction.select({
        draftId: workshopAuthoringDrafts.draftId,
        workItemId: workshopAuthoringDrafts.workItemId,
        revision: workshopAuthoringDrafts.revision,
        frozenAt: workshopAuthoringDrafts.frozenAt,
        packageRecordId: workshopPackages.packageRecordId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        baseContentHash: workshopAuthoringDrafts.baseContentHash,
        basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        isNull(workshopPackages.deletedAt),
      )).limit(1);
      if (
        !draftRow
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          draftRow.packageType,
          draftRow.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('ASSET_NOT_FOUND');
      }

      const draft = (await readMaterializedAuthoringDraft(transaction, draftRow)).data;
      const draftAsset = draft.assets[record.assetId];
      const assetRecordId = record.assetId.slice('asset_'.length);

      if (draftRow.frozenAt !== null) {
        // Promotion replaces mutable Draft references with immutable Submission references.
        const [submittedAsset] = await transaction.select({
          referenceBlobId: workshopSubmissionPrivateImageReferences.blobId,
          object: workshopPrivateImageObjects,
        }).from(workshopSubmissions).innerJoin(
          workshopSubmissionPrivateImageReferences,
          eq(
            workshopSubmissionPrivateImageReferences.submissionId,
            workshopSubmissions.submissionId,
          ),
        ).innerJoin(
          workshopPrivateImageObjects,
          and(
            eq(
              workshopPrivateImageObjects.privateObjectId,
              workshopSubmissionPrivateImageReferences.privateObjectId,
            ),
            eq(
              workshopPrivateImageObjects.blobId,
              workshopSubmissionPrivateImageReferences.blobId,
            ),
          ),
        ).where(and(
          eq(workshopSubmissions.workItemId, draftRow.workItemId),
          eq(workshopSubmissions.packageRecordId, draftRow.packageRecordId),
          eq(workshopSubmissionPrivateImageReferences.assetId, assetRecordId),
          eq(workshopPrivateImageObjects.packageRecordId, draftRow.packageRecordId),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
        )).limit(1);
        const descriptor = submittedAsset
          ? projectPrivateAssetPreview(submittedAsset.object)
          : null;
        if (
          descriptor
          && descriptor.blobId === submittedAsset?.referenceBlobId
        ) {
          return success(descriptor);
        }
      }

      if (!draftAsset) return failure('ASSET_NOT_FOUND');

      if (draftAsset.source.kind === 'draft_private') {
        const [visible] = await transaction.select({
          privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
          packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
          object: workshopPrivateImageObjects,
        }).from(workshopDraftPrivateImageReferences).innerJoin(
          workshopPrivateImageObjects,
          eq(
            workshopPrivateImageObjects.privateObjectId,
            workshopDraftPrivateImageReferences.privateObjectId,
          ),
        ).where(and(
          eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
          eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
          eq(
            workshopDraftPrivateImageReferences.packageRecordId,
            draftRow.packageRecordId,
          ),
          eq(
            workshopDraftPrivateImageReferences.privateObjectId,
            draftAsset.source.privateObjectId,
          ),
          eq(workshopPrivateImageObjects.environment, record.environment),
          eq(workshopPrivateImageObjects.state, 'active'),
          isNull(workshopPrivateImageObjects.quotaReleasedAt),
        )).limit(1);
        if (!visible || visible.object.blobId !== draftAsset.blobId) {
          return failure('ASSET_NOT_FOUND');
        }
        const descriptor = projectPrivateAssetPreview(visible.object);
        return descriptor ? success(descriptor) : failure('ASSET_NOT_FOUND');
      }

      const [releaseAsset] = await transaction.select({
        pathname: workshopPackageReleaseAssetLineage.pathname,
        blobId: workshopPackageReleaseAssetLineage.blobId,
        sha256: workshopPackageReleaseAssetLineage.sha256,
        mimeType: workshopPackageReleaseAssetLineage.mimeType,
        width: workshopPackageReleaseAssetLineage.width,
        height: workshopPackageReleaseAssetLineage.height,
        byteLength: workshopPackageReleaseAssetLineage.byteLength,
        etag: workshopPackageReleaseAssetLineage.etag,
      }).from(workshopPackageReleaseAssetLineage).where(and(
        eq(workshopPackageReleaseAssetLineage.releaseId, draftAsset.source.releaseId),
        eq(workshopPackageReleaseAssetLineage.packageRecordId, draftRow.packageRecordId),
        eq(workshopPackageReleaseAssetLineage.assetId, assetRecordId),
      )).limit(1);
      if (
        !releaseAsset
        || releaseAsset.blobId !== draftAsset.blobId
        || releaseAsset.mimeType !== 'image/webp'
      ) {
        return failure('ASSET_NOT_FOUND');
      }
      return success(Object.freeze({
        store: 'public' as const,
        pathname: asServerOwnedPathname(releaseAsset.pathname),
        blobId: releaseAsset.blobId,
        sha256: releaseAsset.sha256,
        mimeType: 'image/webp' as const,
        width: releaseAsset.width,
        height: releaseAsset.height,
        byteLength: releaseAsset.byteLength,
        etag: releaseAsset.etag,
      } satisfies DraftAssetPreviewDescriptor));
    },
  } satisfies WorkshopImagePreviewPersistence<WorkshopDatabaseTransaction>);
}
