import { imageSchemaV2 } from '@daoyuan/content/images';
import {
  MODAL_ASSET_SCHEMA_VERSION,
  wikiModalAssetDataSchemaV4,
} from '@daoyuan/content/modal/asset';
import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/domain/dymod/contracts';
import {
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/domain/dymod/identity-contracts';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntityEntryKindSchemaAt,
} from '@daoyuan/domain/entry-content';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const workshopModalImageDimensionSchemaV4 = z.number().int().positive()
  .max(WORKSHOP_DYMOD_LIMITS.imageMaxEdge).safe();

/**
 * Workshop modal images extend the shared image contract with the normalized
 * dimensions the ReleaseDocument already verifies. Dimensions stay optional
 * because images outside the release asset set have no trusted measurement.
 */
export const workshopModalImageSchemaV4 = imageSchemaV2.extend({
  width: workshopModalImageDimensionSchemaV4.optional(),
  height: workshopModalImageDimensionSchemaV4.optional(),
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
  packageId: workshopDymodPackageIdSchemaV1,
  version: workshopDymodVersionSchemaV1,
  entryId: workshopDymodEntryIdSchemaV1,
  entryType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  document: workshopModalDocumentSchemaV4,
});

/** Both surfaces share one current envelope version and discriminated data. */
export const modalAssetDataSchemaV4 = z.discriminatedUnion('type', [
  wikiModalAssetDataSchemaV4,
  workshopModalAssetDataSchemaV4,
]);

export const modalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: modalAssetDataSchemaV4,
});

/** Strict branch decoder for a Workshop RSC entry projection. */
export const workshopModalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: workshopModalAssetDataSchemaV4,
});

export type WorkshopModalAssetDataV4 = z.infer<typeof workshopModalAssetDataSchemaV4>;
export type WorkshopModalAssetEnvelopeV4 = z.infer<
  typeof workshopModalAssetCodecV4.currentSchema
>;
