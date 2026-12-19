import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { z } from 'zod';

import { privateResourceErrors } from '@daoyuan/domain/assets';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';

export const WorkshopAuthoringCommandSchemaVersion = 1 as const;
export const workshopDraftIdSchema = z.uuidv7();

/** The Draft a `/workshop/api/drafts/[draftId]` route addresses. */
export const workshopDraftLocatorSchema = z.strictObject({ draftId: workshopDraftIdSchema });
export type WorkshopDraftLocator = z.infer<typeof workshopDraftLocatorSchema>;

/** The entry a `/drafts/[draftId]/entries/[entryId]` route addresses. */
export const workshopDraftEntryLocatorSchema = workshopDraftLocatorSchema.extend({
  entryId: entryIdSchema,
});

/** The style a `/drafts/[draftId]/styles/[styleName]` route addresses, as its package path. */
export const workshopDraftStyleLocatorSchema = workshopDraftLocatorSchema.extend({
  styleName: z.string().regex(/^[a-z][a-z0-9_-]*\.css$/u),
}).transform(({ draftId, styleName }) => ({
  draftId,
  path: draftStylePathSchemaV1.parse(`assets/${styleName}`),
}));

export const draftRevisionShape = {
  ...workshopDraftLocatorSchema.shape,
  revision: z.number().int().nonnegative().safe(),
} as const;

export const draftMutationBodySchemaV1 = z.object({ expectedRevision: draftRevisionShape.revision });
export const draftMutationAddressSchemaV1 = draftMutationBodySchemaV1.extend(workshopDraftLocatorSchema.shape);

export const savedAuthoringDraftSchemaV1 = z.object({
  ...draftRevisionShape,
  changed: z.boolean(),
  payloadBytes: z.number().int().nonnegative().safe(),
});

export type SavedAuthoringDraft = z.infer<typeof savedAuthoringDraftSchemaV1>;

const resourceErrorCodes = Object.keys(privateResourceErrors) as (keyof typeof privateResourceErrors)[];
export const workshopAuthoringErrorCodeSchema = z.enum([
  ...resourceErrorCodes,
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
  'REPLACEMENT_ORIGINAL_UNAVAILABLE',
  'REPLACEMENT_TARGET_INVALID',
  'REPLACEMENT_PATCH_INVALID',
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

/** The HTTP status and public message each authoring failure is answered with. */
export const workshopAuthoringErrorPresentation = {
  ...privateResourceErrors,
  DRAFT_NOT_FOUND: { status: 404, message: 'The requested Workshop draft does not exist' },
  DRAFT_NOT_EDITABLE: { status: 409, message: 'The requested Workshop draft is not editable' },
  DRAFT_REVISION_CONFLICT: { status: 409, message: 'The Workshop draft revision is stale' },
  DRAFT_DATA_INVALID: { status: 503, message: 'The Workshop draft data is temporarily unavailable' },
  ENTRY_NOT_FOUND: { status: 404, message: 'The requested Workshop entry does not exist' },
  ENTRY_IDENTITY_CHANGED: { status: 409, message: 'A server-owned Workshop entry identity cannot be changed' },
  ENTRY_CONVERSION_INVALID: { status: 422, message: 'The Workshop entry cannot use the requested representation' },
  ENTRY_ORDER_INVALID: { status: 422, message: 'The Workshop entry ordering is invalid' },
  ENTRY_CONTENT_RESOURCE_REQUIRED: { status: 422, message: 'Regex and script content changes only through uploaded resources' },
  SCRIPT_AUTHORING_UNAVAILABLE: { status: 403, message: 'Script authoring is not available' },
  UPLOAD_INTENT_NOT_FOUND: { status: 404, message: 'The requested entry-content upload does not exist' },
  UPLOAD_INTENT_EXPIRED: { status: 410, message: 'The entry-content upload has expired' },
  UPLOAD_INTENT_STATE_CONFLICT: { status: 409, message: 'The entry-content upload is not ready to attach' },
  RELATION_TARGET_UNAVAILABLE: { status: 422, message: 'A requested Workshop relation target is unavailable' },
  REPLACEMENT_ORIGINAL_UNAVAILABLE: { status: 422, message: 'The replaced entry is unavailable at the requested owner version' },
  REPLACEMENT_TARGET_INVALID: { status: 422, message: 'The replacement target is not an entry of the requested type' },
  REPLACEMENT_PATCH_INVALID: { status: 422, message: 'The replacement patch does not apply to the original entry' },
  STYLE_NOT_FOUND: { status: 404, message: 'The requested Workshop style does not exist' },
  STYLE_PATH_CONFLICT: { status: 409, message: 'The requested Workshop style path is already in use' },
  STYLE_ORDER_INVALID: { status: 422, message: 'The Workshop style ordering is invalid' },
  ASSET_NOT_FOUND: { status: 404, message: 'The requested Workshop draft asset does not exist' },
  ASSET_PATH_CONFLICT: { status: 409, message: 'The requested Workshop draft asset path is already in use' },
  ASSET_REFERENCE_PARSE_FAILED: { status: 422, message: 'The Workshop draft asset references could not be updated safely' },
  AUTHORING_SECTION_TOO_LARGE: { status: 413, message: 'The Workshop authoring section exceeds its content size limit' },
  MUTABLE_DRAFT_QUOTA_EXCEEDED: { status: 413, message: 'The Workshop unpublished content quota would be exceeded' },
  PACKAGE_NOT_FOUND: { status: 404, message: 'The requested Workshop package does not exist' },
  PACKAGE_RELEASE_NOT_FOUND: { status: 409, message: 'The Workshop package has no published release' },
  PACKAGE_RELEASE_DATA_INVALID: { status: 503, message: 'The Workshop release data is temporarily unavailable' },
  PACKAGE_WORKFLOW_ACTIVE: { status: 409, message: 'The Workshop package already has an active version workflow' },
  PACKAGE_ALREADY_PUBLISHED: { status: 409, message: 'A published Workshop package cannot be permanently deleted' },
  PACKAGE_SLUG_CONFLICT: { status: 409, message: 'The Workshop package slug is already in use' },
  CREATE_REQUEST_CONFLICT: { status: 409, message: 'The Workshop creation request identity is already in use' },
  PROFILE_USAGE_NOT_FOUND: { status: 503, message: 'The Workshop publisher usage data is temporarily unavailable' },
} as const satisfies Record<WorkshopAuthoringErrorCode, Readonly<{
  status: number;
  message: string;
}>>;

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

// Some public conflicts also hide integrity failures, such as a generated identity collision
// or an unavailable private image reported as an upload state conflict.
const expectedAuthoringRejections = new Set<WorkshopAuthoringErrorCode>([
  ...resourceErrorCodes,
  'DRAFT_NOT_FOUND', 'DRAFT_NOT_EDITABLE', 'DRAFT_REVISION_CONFLICT',
  'ENTRY_NOT_FOUND', 'ENTRY_CONVERSION_INVALID', 'ENTRY_ORDER_INVALID', 'ENTRY_CONTENT_RESOURCE_REQUIRED',
  'SCRIPT_AUTHORING_UNAVAILABLE', 'UPLOAD_INTENT_NOT_FOUND', 'UPLOAD_INTENT_EXPIRED',
  'RELATION_TARGET_UNAVAILABLE', 'REPLACEMENT_ORIGINAL_UNAVAILABLE', 'REPLACEMENT_TARGET_INVALID',
  'REPLACEMENT_PATCH_INVALID', 'STYLE_NOT_FOUND', 'STYLE_PATH_CONFLICT', 'STYLE_ORDER_INVALID',
  'ASSET_NOT_FOUND', 'ASSET_PATH_CONFLICT', 'ASSET_REFERENCE_PARSE_FAILED', 'AUTHORING_SECTION_TOO_LARGE',
  'MUTABLE_DRAFT_QUOTA_EXCEEDED', 'PACKAGE_NOT_FOUND', 'PACKAGE_RELEASE_NOT_FOUND', 'PACKAGE_WORKFLOW_ACTIVE',
  'PACKAGE_ALREADY_PUBLISHED', 'PACKAGE_SLUG_CONFLICT', 'CREATE_REQUEST_CONFLICT',
]);

export class WorkshopAuthoringError extends Error {
  readonly check: WorkshopAuthoringCheck | undefined;

  constructor(
    readonly code: WorkshopAuthoringErrorCode,
    message: string,
    options?: ErrorOptions & Readonly<{ check?: WorkshopAuthoringCheck }>,
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringError';
    if (expectedAuthoringRejections.has(code)) markExpectedRejection(this);
    this.check = options?.check;
  }
}
