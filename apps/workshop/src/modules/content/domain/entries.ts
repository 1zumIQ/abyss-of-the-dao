import {
  IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH,
  imageCommentSchema,
  imageNameSchema,
} from '@daoyuan/catalog/images';
import { worldbookEntrySchemaV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/content-schemas';
import { z } from 'zod';
import { assetIdSchema, labelSchema } from './primitives';

export {
  timedEffectSchemaV1,
  worldbookTriggerSchemaV1,
  worldbookExtensionsSchemaV1,
  worldbookEntrySchemaV1,
  regexPlacementSchemaV1,
  regexEntrySchemaV1,
  type TimedEffectV1,
  type WorldbookTriggerV1,
  type WorldbookExtensionsV1,
  type WorldbookEntryV1,
  type RegexPlacementV1,
  type RegexEntryV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/content-schemas';

const addDuplicateIssues = <Item extends string | number>(
  items: readonly Item[],
  context: z.RefinementCtx,
) => {
  const seen = new Set<Item>();
  items.forEach((item, index) => {
    if (seen.has(item)) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: `Duplicate value: ${item}`,
      });
      return;
    }
    seen.add(item);
  });
};

export const sourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).superRefine(addDuplicateIssues),
  comment: imageCommentSchema.optional(),
});

export const worldbookEntityDisplayNameSchemaV1 = labelSchema
  .max(IMAGE_NAME_MAX_LENGTH);
export {
  IMAGE_COMMENT_MAX_LENGTH as WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH as WORKSHOP_IMAGE_NAME_MAX_LENGTH,
};

export const worldbookEntitySchemaV1 = z.strictObject({
  displayName: worldbookEntityDisplayNameSchemaV1,
  worldbook: worldbookEntrySchemaV1,
  images: z.array(sourceImageSchemaV1),
});

export const characterEntrySchemaV1 = worldbookEntitySchemaV1;

export type SourceImageV1 = z.infer<typeof sourceImageSchemaV1>;
export type WorldbookEntityV1 = z.infer<typeof worldbookEntitySchemaV1>;
export type CharacterEntryV1 = z.infer<typeof characterEntrySchemaV1>;
