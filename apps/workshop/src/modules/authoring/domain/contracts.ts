import {
  authoringDraftDataSchemaV1,
  publisherIdSchema,
} from '@/modules/content/domain';
import { workshopProfileIdSchema } from '@/modules/identity/domain';
import { z } from 'zod';

export const WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES = 8 * 1024 * 1024;

export { workshopProfileIdSchema } from '@/modules/identity/domain';
export const workshopDraftIdSchema = z.uuidv7();
export const workshopPackageRecordIdSchema = z.uuidv7();
export const workshopWorkItemIdSchema = z.uuidv7();
export const workshopPackageSlugSchema = z.string()
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);

const createModPackageDraftInputSchema = z.strictObject({
  type: z.literal('mod'),
  slug: workshopPackageSlugSchema,
  ownerProfileId: workshopProfileIdSchema,
  publisherId: publisherIdSchema,
  createdByProfileId: workshopProfileIdSchema,
  draft: authoringDraftDataSchemaV1,
}).refine((value) => value.ownerProfileId === value.createdByProfileId, {
  path: ['createdByProfileId'],
  message: 'A MOD must be created by its immutable owner',
});

const createDlcPackageDraftInputSchema = z.strictObject({
  type: z.literal('dlc'),
  slug: workshopPackageSlugSchema,
  createdByProfileId: workshopProfileIdSchema,
  draft: authoringDraftDataSchemaV1,
});

export const createPackageDraftInputSchema = z.union([
  createModPackageDraftInputSchema,
  createDlcPackageDraftInputSchema,
]);

export const saveAuthoringDraftInputSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  expectedRevision: z.number().int().nonnegative().safe(),
  updatedByProfileId: workshopProfileIdSchema,
  draft: authoringDraftDataSchemaV1,
});

export type CreatePackageDraftInput = z.infer<typeof createPackageDraftInputSchema>;
export type SaveAuthoringDraftInput = z.infer<typeof saveAuthoringDraftInputSchema>;

export type CreatedPackageDraft = Readonly<{
  packageRecordId: string;
  packageId: string;
  workItemId: string;
  draftId: string;
  revision: 0;
}>;

export type SavedAuthoringDraft = Readonly<{
  draftId: string;
  revision: number;
  changed: boolean;
  payloadBytes: number;
}>;

export const workshopAuthoringErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'MUTABLE_DRAFT_QUOTA_EXCEEDED',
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
