import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

export const WORKSHOP_IMAGE_INDEX_SCHEMA_VERSION = 2 as const;
export const WORKSHOP_IMAGE_NAME_MAX_LENGTH = 100;
export const WORKSHOP_IMAGE_COMMENT_MAX_LENGTH = 500;

const workshopImageTextPattern = /^\S(?:[\s\S]*\S)?$/u;

export const workshopImageNameSchema = z.string()
  .min(1)
  .max(WORKSHOP_IMAGE_NAME_MAX_LENGTH)
  .regex(workshopImageTextPattern);

export const workshopImageEntityNameSchema = wellFormedUnicodeTextSchema
  .refine((value) => value.normalize('NFC') === value)
  .refine((value) => !value.includes('\r'))
  .pipe(workshopImageNameSchema);

export const workshopImageCommentSchema = z.string()
  .min(1)
  .max(WORKSHOP_IMAGE_COMMENT_MAX_LENGTH)
  .regex(workshopImageTextPattern);

export const workshopImageUrlSchema = z.string()
  .regex(/^https:\/\/[^\s|]+$/u);

export const workshopImageSchemaV2 = z.strictObject({
  url: workshopImageUrlSchema,
  theme: workshopImageNameSchema,
  tags: z.array(workshopImageNameSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: workshopImageCommentSchema.optional(),
});

export const workshopImageEntitySchemaV2 = z.strictObject({
  type: z.enum(['character', 'sect']),
  images: z.tuple([workshopImageSchemaV2], workshopImageSchemaV2).readonly(),
});

export const workshopImageIndexSchemaV2 = z.strictObject({
  schemaVersion: z.literal(WORKSHOP_IMAGE_INDEX_SCHEMA_VERSION),
  data: z.strictObject({
    entities: z.record(
      workshopImageEntityNameSchema,
      workshopImageEntitySchemaV2,
    ).refine(
      (entities) => Object.keys(entities).length > 0,
      'Image index entities must not be empty',
    ),
  }),
});

export type WorkshopImageV2 = z.infer<typeof workshopImageSchemaV2>;
export type WorkshopImageIndexV2 = z.infer<typeof workshopImageIndexSchemaV2>;
