import { WORKSHOP_DYMOD_ENTRY_TEXT_MAX_LENGTH } from '@daoyuan/catalog/embed/protocol/workshop-dymod/content-schemas';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

export const normalizedTextSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value, {
    message: 'Text must use NFC normalization',
  })
  .refine((value) => !value.includes('\r'), {
    message: 'Text must use LF line endings',
  });

export const labelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  });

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
/**
 * Worldbook titles, outlet/group/automation names and Regex script names share
 * the signed entry content capacity, including extension-managed metadata.
 */
export const WORKSHOP_ENTRY_TEXT_MAX_LENGTH = WORKSHOP_DYMOD_ENTRY_TEXT_MAX_LENGTH;

export const displayTextSchema = normalizedTextSchema
  .max(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);

export const displayLabelSchema = labelSchema
  .max(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH);

export const assetLabelSchema = labelSchema
  .max(WORKSHOP_ASSET_LABEL_MAX_LENGTH);

export const entryTextSchema = normalizedTextSchema
  .max(WORKSHOP_ENTRY_TEXT_MAX_LENGTH);

export const entryLabelSchema = labelSchema
  .max(WORKSHOP_ENTRY_TEXT_MAX_LENGTH);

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

export const entryIdSchema = z.string().regex(
  /^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

export type BlobId = z.infer<typeof blobIdSchema>;
export type AssetId = z.infer<typeof assetIdSchema>;
