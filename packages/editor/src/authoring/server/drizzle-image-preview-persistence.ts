import 'server-only';

import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { hasWorkshopPackageMutationCapability } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readMaterializedAuthoringDraft } from '@daoyuan/editor/drafts/drizzle-draft-slices';
import { publicationCanonicalIdentity } from '@daoyuan/publication/server/canonical';
import {
  readVerifiedPackageReleaseAssetIdentity,
} from '@daoyuan/publication/server/release-asset-identity';
import {
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import { frozenRecordIdentityMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPackageReleaseAssetLineage,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopReleasePublications,
  workshopSubmissionLineage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull } from 'drizzle-orm';

import {
  asServerOwnedPathname,
  failure,
  projectPrivateAssetPreview,
  success,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import type {
  DraftAssetPreviewDescriptor,
  PrivateImagePreviewDescriptor,
  WorkshopImagePreviewPersistence,
} from '@daoyuan/assets/server/persistence';

async function readReleaseAssetPreviewDescriptor(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetRecordId: string;
    blobId: string;
    environment: 'preview' | 'production';
  }>,
): Promise<DraftAssetPreviewDescriptor | null> {
  const [releaseAsset] = await transaction.select({
    pathname: workshopPackageReleaseAssetLineage.pathname,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    sha256: workshopPackageReleaseAssetLineage.sha256,
    normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
    blurDataURL: workshopPackageReleaseAssetLineage.blurDataUrl,
    etag: workshopPackageReleaseAssetLineage.etag,
    environment: workshopPackageReleases.environment,
  }).from(workshopPackageReleaseAssetLineage).innerJoin(
    workshopPackageReleases,
    and(
      eq(
        workshopPackageReleases.releaseId,
        workshopPackageReleaseAssetLineage.releaseId,
      ),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssetLineage.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopPackageReleaseAssetLineage.releaseId, input.releaseId),
    eq(workshopPackageReleaseAssetLineage.packageRecordId, input.packageRecordId),
    eq(workshopPackageReleaseAssetLineage.assetId, input.assetRecordId),
  )).limit(1);
  if (
    !releaseAsset
    || releaseAsset.environment !== input.environment
    || releaseAsset.blobId !== input.blobId
    || !releaseAsset.etag
  ) return null;
  const image = normalizedPrivateImageMetadataSchemaV1.safeParse({
    normalizerVersion: releaseAsset.normalizerVersion,
    blobId: releaseAsset.blobId,
    sha256: releaseAsset.sha256,
    mimeType: releaseAsset.mimeType,
    width: releaseAsset.width,
    height: releaseAsset.height,
    byteLength: releaseAsset.byteLength,
    blurDataURL: releaseAsset.blurDataURL,
  });
  if (!image.success) return null;
  return Object.freeze({
    store: 'public' as const,
    pathname: asServerOwnedPathname(releaseAsset.pathname),
    blobId: image.data.blobId,
    sha256: image.data.sha256,
    mimeType: image.data.mimeType,
    width: image.data.width,
    height: image.data.height,
    byteLength: image.data.byteLength,
    etag: releaseAsset.etag,
  } satisfies DraftAssetPreviewDescriptor);
}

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
      const image = projectPrivateAssetPreview(visible.object);
      if (image === null) return failure('PRIVATE_IMAGE_NOT_AVAILABLE');
      return success(Object.freeze({
        privateObjectId: visible.object.privateObjectId,
        pathname: image.pathname,
        blobId: image.blobId,
        sha256: image.sha256,
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        byteLength: image.byteLength,
        etag: image.etag,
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
      if (!draftAsset) return failure('ASSET_NOT_FOUND');

      if (draftRow.frozenAt !== null) {
        const [publication] = await transaction.select({
          releasePublicationId: workshopReleasePublications.releasePublicationId,
          submissionId: workshopSubmissionLineage.submissionId,
          status: workshopReleasePublications.status,
          plannedReleaseId: workshopReleasePublications.plannedReleaseId,
          contentEnvelope: workshopSubmissionLineage.contentEnvelope,
          contentHash: workshopSubmissionLineage.contentHash,
          payloadBytes: workshopSubmissionLineage.payloadBytes,
        }).from(workshopSubmissionLineage).innerJoin(
          workshopReleasePublications,
          eq(
            workshopReleasePublications.submissionId,
            workshopSubmissionLineage.submissionId,
          ),
        ).where(and(
          eq(workshopSubmissionLineage.workItemId, draftRow.workItemId),
          eq(workshopSubmissionLineage.packageRecordId, draftRow.packageRecordId),
        )).limit(1);
        if (publication?.status === 'succeeded') {
          if (
            !publication.plannedReleaseId
            || !publication.contentEnvelope
            || publication.payloadBytes === null
          ) return failure('ASSET_NOT_FOUND');
          let frozenAsset: ReturnType<
            typeof submissionContentCodec.decode
          >['data']['assets'][string];
          try {
            if (!frozenRecordIdentityMatches(
              publication.contentEnvelope,
              publicationCanonicalIdentity(publication.contentEnvelope),
              { sha256: publication.contentHash, payloadBytes: publication.payloadBytes },
            )) return failure('ASSET_NOT_FOUND');
            const submission = submissionContentCodec.decode(
              publication.contentEnvelope,
            ).data;
            const asset = submission.assets[record.assetId];
            if (!asset) return failure('ASSET_NOT_FOUND');
            frozenAsset = asset;
          } catch {
            return failure('ASSET_NOT_FOUND');
          }
          if (
            frozenAsset.blobId !== draftAsset.blobId
            || frozenAsset.source.blobId !== draftAsset.blobId
            || frozenAsset.source.kind !== draftAsset.source.kind
            || frozenAsset.source.environment !== record.environment
            || (
              frozenAsset.source.kind === 'draft_private'
              && draftAsset.source.kind === 'draft_private'
              && frozenAsset.source.privateObjectId
                !== draftAsset.source.privateObjectId
            )
            || (
              frozenAsset.source.kind === 'inherited_release'
              && draftAsset.source.kind === 'inherited_release'
              && (
                frozenAsset.source.releaseId !== draftAsset.source.releaseId
                || frozenAsset.source.assetId !== draftAsset.source.assetId
              )
            )
          ) return failure('ASSET_NOT_FOUND');
          const releaseAsset = await readVerifiedPackageReleaseAssetIdentity(
            transaction,
            {
              packageRecordId: draftRow.packageRecordId,
              releaseId: publication.plannedReleaseId,
              assetId: record.assetId,
              environment: frozenAsset.source.environment,
              frozen: frozenAsset.source,
            },
          );
          if (
            !releaseAsset
            || releaseAsset.releasePublicationId
              !== publication.releasePublicationId
            || releaseAsset.submissionId !== publication.submissionId
          ) return failure('ASSET_NOT_FOUND');
          const descriptor = Object.freeze({
            store: 'public' as const,
            pathname: releaseAsset.pathname,
            blobId: releaseAsset.blobId,
            sha256: releaseAsset.sha256,
            mimeType: releaseAsset.mimeType,
            width: releaseAsset.width,
            height: releaseAsset.height,
            byteLength: releaseAsset.byteLength,
            etag: releaseAsset.etag,
          } satisfies DraftAssetPreviewDescriptor);
          return success(descriptor);
        }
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

      const descriptor = await readReleaseAssetPreviewDescriptor(transaction, {
        packageRecordId: draftRow.packageRecordId,
        releaseId: draftAsset.source.releaseId,
        assetRecordId,
        blobId: draftAsset.blobId,
        environment: record.environment,
      });
      return descriptor ? success(descriptor) : failure('ASSET_NOT_FOUND');
    },
  } satisfies WorkshopImagePreviewPersistence<WorkshopDatabaseTransaction>);
}
