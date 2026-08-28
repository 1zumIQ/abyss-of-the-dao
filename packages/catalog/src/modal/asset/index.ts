import { characterRecordSchema } from '@daoyuan/catalog/character/domain/contracts';
import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';
import { imageSchemaV2 } from '@daoyuan/catalog/images';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

/** Current-only asset version shared by Wiki static files and Workshop RSC projections. */
export const MODAL_ASSET_SCHEMA_VERSION = 4 as const;

const publishedVersionSchema = z.enum(PUBLISHED_VERSION_KEYS);

function addWikiAvailabilityIssues(
  value: { sourceVersion: VersionKey; versionsWithCharacter: VersionKey[] },
  context: z.RefinementCtx,
): void {
  if (!value.versionsWithCharacter.includes(value.sourceVersion)) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Wiki modal character availability must include its source version',
    });
  }
  if (new Set(value.versionsWithCharacter).size !== value.versionsWithCharacter.length) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Wiki modal character availability must be unique',
    });
  }
}

export const wikiModalAssetDataSchemaV4 = z.object({
  type: z.literal('wiki'),
  sourceVersion: publishedVersionSchema,
  character: characterRecordSchema,
  versionsWithCharacter: z.array(publishedVersionSchema).max(
    PUBLISHED_VERSION_KEYS.length,
  ),
}).superRefine(addWikiAvailabilityIssues);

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
  entryType: z.enum(['character', 'worldbook']),
  document: workshopModalDocumentSchemaV4,
});

export const modalAssetDataSchemaV4 = z.discriminatedUnion('type', [
  wikiModalAssetDataSchemaV4,
  workshopModalAssetDataSchemaV4,
]);

export const modalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: modalAssetDataSchemaV4,
});

/** Strict branch decoder for Wiki's sourceVersion-bound immutable asset reader. */
export const wikiModalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: wikiModalAssetDataSchemaV4,
});

/** Strict branch decoder for a Workshop RSC entry projection. */
export const workshopModalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: workshopModalAssetDataSchemaV4,
});

export type ModalAssetDataV4 = z.infer<typeof modalAssetDataSchemaV4>;
export type WikiModalAssetDataV4 = z.infer<typeof wikiModalAssetDataSchemaV4>;
export type WorkshopModalAssetDataV4 = z.infer<typeof workshopModalAssetDataSchemaV4>;
export type ModalAssetEnvelopeV4 = z.infer<typeof modalAssetCodecV4.currentSchema>;
export type WorkshopModalAssetEnvelopeV4 = z.infer<
  typeof workshopModalAssetCodecV4.currentSchema
>;
