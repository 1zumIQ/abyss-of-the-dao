import {
  AuthoringDraftSchemaVersion,
  assetIdSchema,
  authoringDraftDataSchemaV1,
  packageTitleInputSchema,
  packageTitleSchema,
  packageVersionSchema,
} from '@/modules/content/domain';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES = 8 * 1024 * 1024;
/** @deprecated Use the lifecycle-accurate unpublished-content name. */
export const WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES =
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES;
export const WORKSHOP_PACKAGE_SLUG_MAX_LENGTH = 64;
export const WorkshopAuthoringCommandSchemaVersion = 1 as const;

export const workshopDraftIdSchema = z.uuidv7();
export const workshopPackageRecordIdSchema = z.uuidv7();
export const workshopWorkItemIdSchema = z.uuidv7();
export const workshopDraftAssetPreviewTargetSchemaV1 = z.strictObject({
  kind: z.literal('draft_asset'),
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
});
export const workshopPackageTypeSchema = z.enum(['dlc', 'mod']);
export const workshopWorkItemStatusSchema = z.enum([
  'draft',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
]);
export const workshopPackageSlugSchema = z.string()
  .max(WORKSHOP_PACKAGE_SLUG_MAX_LENGTH)
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);

const initialPackageDraftDataSchemaV1 = z.object({
  displayName: packageTitleSchema,
  slug: workshopPackageSlugSchema,
});

export const createPackageDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  initialPackageDraftDataSchemaV1,
);

export const getAuthoringDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({ draftId: workshopDraftIdSchema }),
);

export const listAuthoringPackagesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({}),
);

export const saveAuthoringDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({
    draftId: workshopDraftIdSchema,
    expectedRevision: z.number().int().nonnegative().safe(),
    draft: authoringDraftDataSchemaV1,
  }),
);

export const deleteUnpublishedPackageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({ packageRecordId: workshopPackageRecordIdSchema }),
);

export const createNextVersionDraftCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  z.object({ packageRecordId: workshopPackageRecordIdSchema }),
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

export const savedAuthoringDraftSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  changed: z.boolean(),
  payloadBytes: z.number().int().nonnegative().safe(),
});

export const loadedAuthoringDraftSchemaV1 = z.object({
  packageRecordId: workshopPackageRecordIdSchema,
  packageId: z.string().min(1),
  packageType: workshopPackageTypeSchema,
  slug: workshopPackageSlugSchema,
  workItemId: workshopWorkItemIdSchema,
  workItemStatus: workshopWorkItemStatusSchema,
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  schemaVersion: z.literal(AuthoringDraftSchemaVersion),
  migrated: z.boolean(),
  draft: authoringDraftDataSchemaV1,
  updatedAt: z.iso.datetime({ offset: true }),
});

export const authoringPackageListItemSchemaV1 = loadedAuthoringDraftSchemaV1.pick({
  packageRecordId: true,
  packageId: true,
  packageType: true,
  slug: true,
  workItemId: true,
  workItemStatus: true,
  draftId: true,
  revision: true,
  updatedAt: true,
}).extend({
  version: z.string(),
  displayName: packageTitleInputSchema,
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
export type GetAuthoringDraftCommandV1 = z.infer<typeof getAuthoringDraftCommandSchemaV1>;
export type ListAuthoringPackagesCommandV1 = z.infer<
  typeof listAuthoringPackagesCommandSchemaV1
>;
export type SaveAuthoringDraftCommandV1 = z.infer<typeof saveAuthoringDraftCommandSchemaV1>;
export type DeleteUnpublishedPackageCommandV1 = z.infer<
  typeof deleteUnpublishedPackageCommandSchemaV1
>;
export type CreateNextVersionDraftCommandV1 = z.infer<
  typeof createNextVersionDraftCommandSchemaV1
>;
export type CreatedPackageDraft = z.infer<typeof createdPackageDraftSchemaV1>;
export type CreatedNextVersionDraft = z.infer<typeof createdNextVersionDraftSchemaV1>;
export type SavedAuthoringDraft = z.infer<typeof savedAuthoringDraftSchemaV1>;
export type LoadedAuthoringDraft = z.infer<typeof loadedAuthoringDraftSchemaV1>;
export type AuthoringPackageListItem = z.infer<typeof authoringPackageListItemSchemaV1>;
export type DeletedUnpublishedPackage = z.infer<typeof deletedUnpublishedPackageSchemaV1>;
export type WorkshopDraftAssetPreviewTargetV1 = z.infer<
  typeof workshopDraftAssetPreviewTargetSchemaV1
>;

export const workshopAuthoringErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'DRAFT_DATA_INVALID',
  'SERVER_OWNED_DRAFT_FIELD_CHANGED',
  'ENTRY_NOT_FOUND',
  'ENTRY_IDENTITY_CHANGED',
  'ENTRY_CONVERSION_INVALID',
  'ENTRY_ORDER_INVALID',
  'PORTRAIT_VARIANT_NOT_FOUND',
  'RELATION_TARGET_UNAVAILABLE',
  'STYLE_NOT_FOUND',
  'STYLE_PATH_CONFLICT',
  'STYLE_ORDER_INVALID',
  'ASSET_NOT_FOUND',
  'ASSET_PATH_CONFLICT',
  'ASSET_REFERENCE_PARSE_FAILED',
  'AUTHORING_SECTION_TOO_LARGE',
  'MUTABLE_DRAFT_QUOTA_EXCEEDED',
  'PACKAGE_NOT_FOUND',
  'PACKAGE_RELEASE_NOT_FOUND',
  'PACKAGE_RELEASE_DATA_INVALID',
  'PACKAGE_WORKFLOW_ACTIVE',
  'PACKAGE_ALREADY_PUBLISHED',
  'PACKAGE_SLUG_CONFLICT',
  'PROFILE_USAGE_NOT_FOUND',
]);

export type WorkshopAuthoringErrorCode = z.infer<typeof workshopAuthoringErrorCodeSchema>;

export class WorkshopAuthoringError extends Error {
  constructor(
    readonly code: WorkshopAuthoringErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopAuthoringError';
  }
}
