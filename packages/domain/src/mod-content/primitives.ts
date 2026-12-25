import { workshopNormalizedLabelSchema as labelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

import {
  WORKSHOP_DLC_PACKAGE_ID_PATTERN,
  WORKSHOP_DLC_PACKAGE_NAME_PATTERN,
  WORKSHOP_MOD_PACKAGE_ID_PATTERN,
  WORKSHOP_MOD_PACKAGE_NAME_PATTERN,
  WORKSHOP_PACKAGE_ID_PATTERN,
  WORKSHOP_PACKAGE_TYPES,
  WORKSHOP_PUBLISHER_ID_PATTERN,
  WORKSHOP_ASSET_ID_PATTERN,
  WORKSHOP_RELEASE_ENTRY_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import {
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/domain/dymod/identity-contracts';

export { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH };

/**
 * Display text crosses authoring, release, Registry, and configuration
 * projections. These limits belong to the content contract so every boundary
 * accepts the same set instead of independently truncating or rejecting a
 * release that was already valid.
 */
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

export const packageTitleSchema = workshopDymodPackageDisplayNameSchemaV1;

export const packageSummaryInputSchema = normalizedTextSchema
  .max(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH);

export const packageSummarySchema = labelSchema
  .max(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH);

export const blobIdSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const assetIdSchema = z.string().regex(WORKSHOP_ASSET_ID_PATTERN);

/** The virtual path of a package image. */
export const assetPathSchemaV1 = z.string()
  .max(240)
  .regex(/^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/);

export const stylePathSchemaV1 = z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/u);

export const entryIdSchema = z.string().regex(WORKSHOP_RELEASE_ENTRY_ID_PATTERN);

export const packageTypeSchemaV1 = z.enum(WORKSHOP_PACKAGE_TYPES);

export const dlcPackageIdSchemaV1 = z.string().regex(WORKSHOP_DLC_PACKAGE_ID_PATTERN);

export const modPackageIdSchemaV1 = z.string().regex(WORKSHOP_MOD_PACKAGE_ID_PATTERN);

/** The package ID every versioned schema accepts: a DLC or a MOD ID. */
export const packageIdSchemaV1 = z.string().regex(WORKSHOP_PACKAGE_ID_PATTERN);

export const publisherIdSchema = z.string().regex(WORKSHOP_PUBLISHER_ID_PATTERN);
export const packageVersionSchema = workshopDymodVersionSchemaV1;

export const dlcPackageSchemaV1 = z.strictObject({
  type: z.literal('dlc'),
  id: dlcPackageIdSchemaV1,
  name: z.string().regex(WORKSHOP_DLC_PACKAGE_NAME_PATTERN),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
});

export const modPackageSchemaV1 = z.strictObject({
  type: z.literal('mod'),
  id: modPackageIdSchemaV1,
  name: z.string().regex(WORKSHOP_MOD_PACKAGE_NAME_PATTERN),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  publisherId: publisherIdSchema,
});

export const packageIdentitySchemaV1 = z.discriminatedUnion('type', [
  dlcPackageSchemaV1,
  modPackageSchemaV1,
]);

export type BlobId = z.infer<typeof blobIdSchema>;
export type AssetId = z.infer<typeof assetIdSchema>;

/** The two relation maps of a manifest, as findings, diffs and locators name a relation. */
export const workshopRelationKindSchema = z.enum(['dependency', 'conflict']);
export type WorkshopRelationKind = z.infer<typeof workshopRelationKindSchema>;
