import {
  assetIdSchema,
  blobIdSchema,
  packageTitleSchema,
  packageVersionSchema,
  sha256Schema,
} from '@daoyuan/domain/mod-content';
import {
  WorkshopAuthoringCommandSchemaVersion,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_PACKAGE_SLUG_MAX_LENGTH = 64;

export const workshopPackageRecordIdSchema = z.uuidv7();
export const workshopWorkItemIdSchema = z.uuidv7();

// New, current-only operator command; no persisted request or historical reader.
const resetDraftDataSchemaV1 = z.object({
  packageRecordId: workshopPackageRecordIdSchema,
  expectedReleaseId: z.uuidv7(),
  expectedRevision: z.number().int().nonnegative().safe(),
});
export const resetDraftBodyCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: resetDraftDataSchemaV1,
});
export const resetDraftCommandCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: resetDraftDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
});
export const resetDraftResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: savedAuthoringDraftSchemaV1.extend({ packageRecordId: workshopPackageRecordIdSchema, releaseId: z.uuidv7() }),
});
export type ResetDraftCommandV1 = z.infer<typeof resetDraftCommandCodec.currentSchema>;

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
export const workshopPackageTypeSchema = z.enum(['dlc', 'mod']);
export const workshopPackageSlugSchema = z.string()
  .max(WORKSHOP_PACKAGE_SLUG_MAX_LENGTH)
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);

const initialPackageDraftDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  displayName: packageTitleSchema,
  slug: workshopPackageSlugSchema,
});

export const createPackageDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  initialPackageDraftDataSchemaV1,
);

export const deleteUnpublishedPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({ packageRecordId: workshopPackageRecordIdSchema }),
);

export const deleteUnpublishedPackageBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({}),
);

export const createNextVersionDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({
    clientRequestId: z.uuidv7(),
    packageRecordId: workshopPackageRecordIdSchema,
  }),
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
export type DeleteUnpublishedPackageCommandV1 = z.infer<
  typeof deleteUnpublishedPackageCommandSchemaV1
>;
export type CreateNextVersionDraftCommandV1 = z.infer<
  typeof createNextVersionDraftCommandSchemaV1
>;
export type CreatedPackageDraft = z.infer<typeof createdPackageDraftSchemaV1>;
export type CreatedNextVersionDraft = z.infer<typeof createdNextVersionDraftSchemaV1>;
export type DeletedUnpublishedPackage = z.infer<typeof deletedUnpublishedPackageSchemaV1>;
export type WorkshopDraftAssetPreviewTargetV1 = z.infer<
  typeof workshopDraftAssetPreviewTargetSchemaV1
>;

