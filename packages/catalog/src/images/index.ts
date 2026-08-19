import { z } from 'zod';

export const IMAGE_INDEX_SCHEMA_VERSION = 2 as const;
export const IMAGE_NAME_MAX_LENGTH = 100;
export const IMAGE_COMMENT_MAX_LENGTH = 500;

const imageTextPattern = /^\S(?:[\s\S]*\S)?$/u;

export const imageNameSchema = z.string()
  .min(1)
  .max(IMAGE_NAME_MAX_LENGTH)
  .regex(imageTextPattern);

export const imageCommentSchema = z.string()
  .min(1)
  .max(IMAGE_COMMENT_MAX_LENGTH)
  .regex(imageTextPattern);

export const imageUrlSchema = z.string().regex(/^https:\/\/[^\s|]+$/u);

export const imageSchemaV2 = z.strictObject({
  url: imageUrlSchema,
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: imageCommentSchema.optional(),
});

export const imageEntitySchemaV2 = z.strictObject({
  type: z.enum(['character', 'sect']),
  images: z.tuple([imageSchemaV2], imageSchemaV2).readonly(),
});

export const imageIndexSchemaV2 = z.strictObject({
  schemaVersion: z.literal(IMAGE_INDEX_SCHEMA_VERSION),
  data: z.strictObject({
    entities: z.record(imageNameSchema, imageEntitySchemaV2).refine(
      (entities) => Object.keys(entities).length > 0,
      'Image index entities must not be empty',
    ),
  }),
});

export type ImageV2 = z.infer<typeof imageSchemaV2>;
export type ImageEntityV2 = z.infer<typeof imageEntitySchemaV2>;
export type ImageIndexV2 = z.infer<typeof imageIndexSchemaV2>;
