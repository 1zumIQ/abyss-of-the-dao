import { workshopNormalizedLabelSchema as labelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

import { WORKSHOP_DLC_PACKAGE_ID_PATTERN, WORKSHOP_MOD_PACKAGE_ID_PATTERN, WORKSHOP_RELEASE_ENTRY_ID_PATTERN } from '@daoyuan/content/workshop-identity';

/**
 * Display text crosses authoring, release, Registry, and configuration
 * projections. These limits belong to the content contract so every boundary
 * accepts the same set instead of independently truncating or rejecting a
 * release that was already valid.
 */
export const WORKSHOP_PACKAGE_TITLE_MAX_LENGTH = 120;
export const WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH = 120;
export const WORKSHOP_DISPLAY_LABEL_MAX_LENGTH = 256;
export const WORKSHOP_DESCRIPTION_MAX_LENGTH = 16_384;
/** Release asset labels are stored under a 120-character database check. */
export const WORKSHOP_ASSET_LABEL_MAX_LENGTH = 120;
export const displayTextSchema = normalizedTextSchema
  .max(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);

export const displayLabelSchema = labelSchema
  .max(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);

export const assetLabelSchema = labelSchema
  .max(WORKSHOP_ASSET_LABEL_MAX_LENGTH);

export const packageTitleInputSchema = normalizedTextSchema
  .max(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH);

export const packageTitleSchema = labelSchema
  .max(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH);

export const packageSummaryInputSchema = normalizedTextSchema
  .max(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH);

export const packageSummarySchema = labelSchema
  .max(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH);

export const descriptionTextSchema = normalizedTextSchema
  .max(WORKSHOP_DESCRIPTION_MAX_LENGTH);

export const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const assetIdSchema = z.string().regex(
  /^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

/** The virtual path of a package image. */
export const assetPathSchemaV1 = z.string()
  .max(240)
  .regex(/^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/);

export const entryIdSchema = z.string().regex(WORKSHOP_RELEASE_ENTRY_ID_PATTERN);

export const dlcPackageIdSchemaV1 = z.string().regex(WORKSHOP_DLC_PACKAGE_ID_PATTERN);

export const modPackageIdSchemaV1 = z.string().regex(WORKSHOP_MOD_PACKAGE_ID_PATTERN);

/** The package ID every versioned schema accepts: a DLC or a MOD ID. */
const packageIdDiagnostics = z.union([dlcPackageIdSchemaV1, modPackageIdSchemaV1]);
export const packageIdSchemaV1 = z.unknown().transform((input, context): string => {
  if (typeof input === 'string' && WORKSHOP_MOD_PACKAGE_ID_PATTERN.test(input)) return input;
  const result = packageIdDiagnostics.safeParse(input);
  if (result.success) return result.data;
  for (const issue of result.error.issues) context.addIssue({ ...issue, path: issue.path });
  return z.NEVER;
});

export type BlobId = z.infer<typeof blobIdSchema>;
export type AssetId = z.infer<typeof assetIdSchema>;
