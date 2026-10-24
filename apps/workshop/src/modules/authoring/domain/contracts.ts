import {
  assetIdSchema,
  blobIdSchema,
  packageTitleSchema,
  packageVersionSchema,
} from '@/modules/content/domain';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_PACKAGE_SLUG_MAX_LENGTH = 64;
export const WorkshopAuthoringCommandSchemaVersion = 1 as const;

export const workshopDraftIdSchema = z.uuidv7();
export const workshopPackageRecordIdSchema = z.uuidv7();
export const workshopWorkItemIdSchema = z.uuidv7();

const WORKSHOP_BLOB_ID_PREFIX = 'sha256:' as const;

export function workshopDraftAssetContentVersion(blobId: z.infer<typeof blobIdSchema>): string {
  return blobId.slice(WORKSHOP_BLOB_ID_PREFIX.length);
}

export const workshopDraftAssetPreviewTargetSchemaV1 = z.strictObject({
  kind: z.literal('draft_asset'),
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
  contentVersion: z.string().regex(/^[0-9a-f]{64}$/),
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

export const savedAuthoringDraftSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  changed: z.boolean(),
  payloadBytes: z.number().int().nonnegative().safe(),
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
export type SavedAuthoringDraft = z.infer<typeof savedAuthoringDraftSchemaV1>;
export type DeletedUnpublishedPackage = z.infer<typeof deletedUnpublishedPackageSchemaV1>;
export type WorkshopDraftAssetPreviewTargetV1 = z.infer<
  typeof workshopDraftAssetPreviewTargetSchemaV1
>;

export const workshopAuthoringErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'DRAFT_DATA_INVALID',
  'ENTRY_NOT_FOUND',
  'ENTRY_IDENTITY_CHANGED',
  'ENTRY_CONVERSION_INVALID',
  'ENTRY_ORDER_INVALID',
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
  'CREATE_REQUEST_CONFLICT',
  'PROFILE_USAGE_NOT_FOUND',
]);

export type WorkshopAuthoringErrorCode = z.infer<typeof workshopAuthoringErrorCodeSchema>;

/** A comparison operand: revisions, byte counts, item counts or content hashes, never content. */
export type WorkshopAuthoringCheckOperand = string | number | null;

/**
 * The failed comparison behind a rejection: a fixed reason plus the operands it
 * compared. An operand the check did not read is absent rather than `null`.
 */
export type WorkshopAuthoringCheck = Readonly<{
  reason: string;
  expected: Readonly<Record<string, WorkshopAuthoringCheckOperand>>;
  observed: Readonly<Record<string, WorkshopAuthoringCheckOperand>>;
}>;

export class WorkshopAuthoringError extends Error {
  readonly check: WorkshopAuthoringCheck | undefined;

  constructor(
    readonly code: WorkshopAuthoringErrorCode,
    message: string,
    options?: ErrorOptions & Readonly<{ check?: WorkshopAuthoringCheck }>,
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringError';
    this.check = options?.check;
  }
}
