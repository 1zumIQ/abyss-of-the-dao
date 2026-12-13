import 'server-only';

import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { hasWorkshopPackageMutationCapability } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readAuthoringDraftProjections } from '@daoyuan/editor/drafts/draft-read-projection';
import {
  readRevisionReleaseId,
  releasePublicationEvidenceSubquery,
} from '@daoyuan/publication/server/publication-evidence';
import {
  readVerifiedPackageReleaseAssetIdentity,
} from '@daoyuan/publication/server/release-asset-identity';
import { decodeFrozenSubmissionAssetEntry } from '@daoyuan/domain/submission/content';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPackageReleaseAssetLineage,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopSubmissionLineage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';

import {
  asServerOwnedPathname,
  failure,
  rejection,
  projectPrivateAssetPreview,
  success,
} from '@daoyuan/assets/server/drizzle-persistence-primitives';
import type {
  DraftAssetPreviewDescriptor,
  PrivateImagePreviewDescriptor,
  WorkshopImagePreviewPersistence,
} from '@daoyuan/assets/server/persistence';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const readReleaseAssetPreviewDescriptor = Effect.fn('editor.read-release-asset-preview-descriptor')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    releaseId: string;
    assetRecordId: string;
    blobId: string;
    environment: 'preview' | 'production';
  }>,
): Effect.fn.Return<DraftAssetPreviewDescriptor | null, unknown> {
  const [releaseAsset] = yield* awaitPort(transaction.select({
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
  )).limit(1));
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
});

export function createDrizzleWorkshopImagePreviewPersistence():
WorkshopImagePreviewPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    getPreviewDescriptor(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [visible] = yield* awaitPort(transaction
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
          .limit(1));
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
      }));
    },

    getDraftAssetPreviewDescriptor(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const [draftRow] = yield* awaitPort(transaction.select({
          draftId: workshopAuthoringDrafts.draftId,
          workItemId: workshopAuthoringDrafts.workItemId,
          revision: workshopAuthoringDrafts.revision,
          frozenAt: workshopAuthoringDrafts.frozenAt,
          packageRecordId: workshopPackages.packageRecordId,
          packageType: workshopPackages.type,
          ownerProfileId: workshopPackages.ownerProfileId,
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
        )).limit(1));
        if (
          !draftRow
          || !hasWorkshopPackageMutationCapability(
            record.actor,
            draftRow.packageType,
            draftRow.ownerProfileId,
            'edit_owned_mod',
          )
        ) {
          return rejection('ASSET_NOT_FOUND');
        }

        // Only the assets section: an owning slice is checked against its own
        // hash, while a base-held section is schema-validated. The projection
        // reads the authorization row's snapshot, as loadAuthoringDraftProjection.
        const projection = (yield* readAuthoringDraftProjections(
          transaction,
          [draftRow.draftId],
          { fixed: ['assets'] },
        )).get(draftRow.draftId);
        if (!projection?.assets || projection.revision !== draftRow.revision) {
          throw new TypeError('Workshop Draft asset projection does not match its Draft');
        }
        const draftAsset = projection.assets[record.assetId];
        const assetRecordId = record.assetId.slice('asset_'.length);
        if (!draftAsset) return rejection('ASSET_NOT_FOUND');

        if (draftRow.frozenAt !== null) {
          // The image's frozen entry alone, read only once its publication succeeded.
          const publications = releasePublicationEvidenceSubquery(transaction);
          const succeeded = sql`${publications.status} = 'succeeded'`;
          const [publication] = yield* awaitPort(transaction.select({
            releasePublicationId: publications.releasePublicationId,
            submissionId: workshopSubmissionLineage.submissionId,
            status: publications.status,
            plannedReleaseId: publications.plannedReleaseId,
            schemaVersion: sql<unknown>`case when ${succeeded} then ${workshopSubmissionLineage.contentEnvelope} -> 'schemaVersion' end`,
            asset: sql<unknown>`case when ${succeeded} then ${workshopSubmissionLineage.contentEnvelope} -> 'data' -> 'assets' -> ${record.assetId}::text end`,
          }).from(workshopSubmissionLineage).innerJoin(
            publications,
            eq(
              publications.submissionId,
              workshopSubmissionLineage.submissionId,
            ),
          ).where(and(
            eq(workshopSubmissionLineage.workItemId, draftRow.workItemId),
            eq(workshopSubmissionLineage.packageRecordId, draftRow.packageRecordId),
          )).limit(1));
          // The frozen entry must still name this Draft's image; its release
          // copy is then checked against the frozen identity in full.
          const readPublishedFrozenAsset = Effect.fn('editor.read-published-frozen-asset')(function* (
            schemaVersion: unknown,
            asset: unknown,
            releaseId: string,
          ) {
            const entry = decodeFrozenSubmissionAssetEntry(schemaVersion, asset);
            if (!entry.ok) return null;
            const frozenAsset = entry.asset;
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
            ) return null;
            return yield* awaitPort(readVerifiedPackageReleaseAssetIdentity(
              transaction,
              {
                packageRecordId: draftRow.packageRecordId,
                releaseId,
                assetId: record.assetId,
                environment: frozenAsset.source.environment,
                frozen: frozenAsset.source,
              },
            ));
          });
          const publicDescriptor = (
            releaseAsset: NonNullable<Effect.Success<ReturnType<typeof readPublishedFrozenAsset>>>,
          ) => success(Object.freeze({
            store: 'public' as const,
            pathname: releaseAsset.pathname,
            blobId: releaseAsset.blobId,
            sha256: releaseAsset.sha256,
            mimeType: releaseAsset.mimeType,
            width: releaseAsset.width,
            height: releaseAsset.height,
            byteLength: releaseAsset.byteLength,
            etag: releaseAsset.etag,
          } satisfies DraftAssetPreviewDescriptor));
          if (publication?.status === 'succeeded') {
            if (!publication.plannedReleaseId) return failure('ASSET_NOT_FOUND');
            const releaseAsset = yield* readPublishedFrozenAsset(
              publication.schemaVersion,
              publication.asset,
              publication.plannedReleaseId,
            );
            if (
              !releaseAsset
              || releaseAsset.releasePublicationId
                !== publication.releasePublicationId
              || releaseAsset.submissionId !== publication.submissionId
            ) return failure('ASSET_NOT_FOUND');
            return publicDescriptor(releaseAsset);
          }
          // Promotion replaces mutable Draft references with immutable Submission references.
          const [submittedAsset] = yield* awaitPort(transaction.select({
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
          )).limit(1));
          const descriptor = submittedAsset
            ? projectPrivateAssetPreview(submittedAsset.object)
            : null;
          if (
            descriptor
            && descriptor.blobId === submittedAsset?.referenceBlobId
          ) {
            return success(descriptor);
          }
          // A rejected Submission's image leaves once its revision published it unchanged.
          if (!submittedAsset) {
            const [rejected] = yield* awaitPort(transaction.select({
              submissionId: workshopSubmissionLineage.submissionId,
              schemaVersion: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} -> 'schemaVersion'`,
              asset: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} -> 'data' -> 'assets' -> ${record.assetId}::text`,
            }).from(workshopSubmissionLineage).where(and(
              eq(workshopSubmissionLineage.workItemId, draftRow.workItemId),
              eq(workshopSubmissionLineage.packageRecordId, draftRow.packageRecordId),
            )).limit(1));
            const revisionReleaseId = rejected && (yield* awaitPort(readRevisionReleaseId(transaction, {
              packageRecordId: draftRow.packageRecordId,
              submissionId: rejected.submissionId,
            })));
            if (rejected && revisionReleaseId) {
              const releaseAsset = yield* readPublishedFrozenAsset(
                rejected.schemaVersion,
                rejected.asset,
                revisionReleaseId,
              );
              return releaseAsset ? publicDescriptor(releaseAsset) : failure('ASSET_NOT_FOUND');
            }
          }
        }

        if (draftAsset.source.kind === 'draft_private') {
          const [visible] = yield* awaitPort(transaction.select({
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
          )).limit(1));
          if (!visible || visible.object.blobId !== draftAsset.blobId) {
            return failure('ASSET_NOT_FOUND');
          }
          const descriptor = projectPrivateAssetPreview(visible.object);
          return descriptor ? success(descriptor) : failure('ASSET_NOT_FOUND');
        }

        const descriptor = yield* readReleaseAssetPreviewDescriptor(transaction, {
          packageRecordId: draftRow.packageRecordId,
          releaseId: draftAsset.source.releaseId,
          assetRecordId,
          blobId: draftAsset.blobId,
          environment: record.environment,
        });
        return descriptor ? success(descriptor) : failure('ASSET_NOT_FOUND');
      }));
    },
  } satisfies WorkshopImagePreviewPersistence<WorkshopDatabaseTransaction>);
}
