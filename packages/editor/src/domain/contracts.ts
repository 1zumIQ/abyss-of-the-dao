import { z } from 'zod';

export const WorkshopAuthoringCommandSchemaVersion = 1 as const;
export const workshopDraftIdSchema = z.uuidv7();

export const savedAuthoringDraftSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  changed: z.boolean(),
  payloadBytes: z.number().int().nonnegative().safe(),
});

export type SavedAuthoringDraft = z.infer<typeof savedAuthoringDraftSchemaV1>;

export const workshopAuthoringErrorCodeSchema = z.enum([
  'DRAFT_NOT_FOUND',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
  'DRAFT_DATA_INVALID',
  'ENTRY_NOT_FOUND',
  'ENTRY_IDENTITY_CHANGED',
  'ENTRY_CONVERSION_INVALID',
  'ENTRY_ORDER_INVALID',
  'ENTRY_CONTENT_RESOURCE_REQUIRED',
  'SCRIPT_AUTHORING_UNAVAILABLE',
  'UPLOAD_INTENT_NOT_FOUND',
  'UPLOAD_INTENT_EXPIRED',
  'UPLOAD_INTENT_STATE_CONFLICT',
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
type WorkshopAuthoringCheckOperand = string | number | null;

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
