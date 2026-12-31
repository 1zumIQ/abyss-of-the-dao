import { publicReleaseImageDimensionsSchema, publicThumbnailSchemaV1 } from '@daoyuan/domain/assets';
import { imageSchemaV2 } from '@daoyuan/content/images';
import { WORKSHOP_DYMOD_LIMITS, workshopDymodWorldbookEntitySchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { workshopNormalizedImageEdgeSchema } from '@daoyuan/domain/normalized-image';
import { workshopDymodVersionSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { packageIdSchemaV1, entryIdSchema, packageTitleSchema, sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntityEntryKindSchemaAt,
} from '@daoyuan/domain/entry-content';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const WORKSHOP_MODAL_ASSET_SCHEMA_VERSION = 4 as const;

/**
 * Workshop modal images extend the shared image contract with the normalized
 * dimensions the ReleaseDocument already verifies. Dimensions stay optional
 * because images outside the release asset set have no trusted measurement.
 */
export const workshopModalImageSchemaV4 = imageSchemaV2.extend({
  width: workshopNormalizedImageEdgeSchema.optional(),
  height: workshopNormalizedImageEdgeSchema.optional(),
}).superRefine((image, context) => {
  if ((image.width === undefined) === (image.height === undefined)) return;
  context.addIssue({
    code: 'custom',
    message: 'Workshop modal image dimensions must come in width/height pairs',
  });
});

export const workshopModalDocumentSchemaV4 = workshopDymodWorldbookEntitySchemaV1
  .extend({ images: z.array(workshopModalImageSchemaV4) });

export const workshopModalAssetDataSchemaV4 = z.object({
  type: z.literal('workshop'),
  packageId: packageIdSchemaV1,
  version: workshopDymodVersionSchemaV1,
  entryId: entryIdSchema,
  entryType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  document: workshopModalDocumentSchemaV4,
  // Older v4 readers ignore these display hints. A missing source uses the
  // package's local name, and only the entry's own images are known.
  source: z.object({
    name: packageTitleSchema,
    documentSha256: sha256Schema,
    cover: publicThumbnailSchemaV1.nullable(),
  }).optional(),
  textImages: z.array(publicReleaseImageDimensionsSchema).max(WORKSHOP_DYMOD_LIMITS.imageCount).optional(),
});

/** Strict branch decoder for a Workshop RSC entry projection. */
export const workshopModalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: workshopModalAssetDataSchemaV4,
});

export type WorkshopModalAssetDataV4 = z.infer<typeof workshopModalAssetDataSchemaV4>;
export type WorkshopModalAssetEnvelopeV4 = z.infer<
  typeof workshopModalAssetCodecV4.currentSchema
>;
