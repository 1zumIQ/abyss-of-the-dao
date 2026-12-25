import {
  assetIdSchema,
  blobIdSchema,
  packageTitleSchema,
  sha256Schema,
} from '@daoyuan/domain/mod-content/primitives';
import {
  newPackageLocalNameSchema,
  packageVersionSchema,
} from '@daoyuan/domain/mod-content/manifest';
import {
  WorkshopAuthoringCommandSchemaVersion,
  savedAuthoringDraftSchemaV1,
  draftMutationBodySchemaV1,
  workshopDraftIdSchema,
  type AuthoringCommandOf,
  type WorkshopDraftLocator,
} from '@daoyuan/editor/domain/contracts';
import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

export const workshopPackageRecordIdSchema = z.uuidv7();
export const workshopWorkItemIdSchema = z.uuidv7();

/** The package an `/authoring/packages/[packageRecordId]` route addresses. */
export const workshopPackageLocatorSchema = z.strictObject({ packageRecordId: workshopPackageRecordIdSchema });

// New, current-only operator command; no persisted request or historical reader.
export const resetDraftBodyCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    packageRecordId: workshopPackageRecordIdSchema,
    expectedReleaseId: z.uuidv7(),
    ...draftMutationBodySchemaV1.shape,
  }),
});
export const resetDraftResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: savedAuthoringDraftSchemaV1.extend({ packageRecordId: workshopPackageRecordIdSchema, releaseId: z.uuidv7() }),
});
export type ResetDraftCommandV1 = AuthoringCommandOf<
  z.infer<typeof resetDraftBodyCodec.currentSchema>, WorkshopDraftLocator
>;

const WORKSHOP_BLOB_ID_PREFIX = 'sha256:' as const;

export function workshopDraftAssetContentVersion(blobId: z.infer<typeof blobIdSchema>): string {
  return blobId.slice(WORKSHOP_BLOB_ID_PREFIX.length);
}

export const workshopDraftAssetPreviewTargetSchemaV1 = z.strictObject({
  kind: z.literal('draft_asset'),
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
  contentVersion: sha256Schema,
});

const initialPackageDraftDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  displayName: packageTitleSchema,
  slug: newPackageLocalNameSchema,
});

export const createPackageDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  initialPackageDraftDataSchemaV1,
);

export const deleteUnpublishedPackageBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({}),
);

export const createNextVersionDraftBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({ clientRequestId: z.uuidv7() }),
);

export const createdPackageDraftSchemaV1 = z.object({
  packageRecordId: workshopPackageRecordIdSchema,
  packageId: z.string().min(1),
  workItemId: workshopWorkItemIdSchema,
  draftId: workshopDraftIdSchema,
  revision: z.literal(0),
});

export const createdNextVersionDraftSchemaV1 = createdPackageDraftSchemaV1.extend({
  baseReleaseId: z.uuidv7(),
  baseVersion: packageVersionSchema,
});

export const deletedUnpublishedPackageSchemaV1 = z.object({
  packageRecordId: workshopPackageRecordIdSchema,
  releasedSlug: z.boolean(),
  reclaimedDraftBytes: z.number().int().nonnegative().safe(),
  cleanupBatchIds: z.array(z.uuidv7()),
});

export type CreatePackageDraftCommandV1 = z.infer<
  typeof createPackageDraftCommandSchemaV1
>;
/** The body names nothing; the path alone names the package. */
export type DeleteUnpublishedPackageCommandV1 = Readonly<{
  schemaVersion: typeof WorkshopAuthoringCommandSchemaVersion;
  data: z.infer<typeof workshopPackageLocatorSchema>;
}>;
export type CreateNextVersionDraftCommandV1 = AuthoringCommandOf<
  z.infer<typeof createNextVersionDraftBodySchemaV1>, z.infer<typeof workshopPackageLocatorSchema>
>;
export type CreatedPackageDraft = z.infer<typeof createdPackageDraftSchemaV1>;
export type CreatedNextVersionDraft = z.infer<typeof createdNextVersionDraftSchemaV1>;
export type DeletedUnpublishedPackage = z.infer<typeof deletedUnpublishedPackageSchemaV1>;
export type WorkshopDraftAssetPreviewTargetV1 = z.infer<
  typeof workshopDraftAssetPreviewTargetSchemaV1
>;

