import {
  IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH,
  imageCommentSchema,
  imageNameSchema,
} from '@daoyuan/content/images';
import { worldbookEntrySchemaV1 } from '@daoyuan/domain/dymod/content-schemas';
export {
  WORKSHOP_ENTRY_KINDS,
  isWorkshopEntityEntry,
  workshopEntryDefaultEnabled,
  workshopEntryOrderGroup,
  workshopEntryOrderingKey,
  workshopReleaseInventoryEntryIds,
  type WorkshopEntryKind,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/dymod/entry-kinds';
import { z } from 'zod';
import { assetIdSchema } from './primitives';
import { workshopDymodEntityDisplayNameSchemaV1 as worldbookEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

export {
  worldbookExtensionsSchemaV1,
  worldbookEntrySchemaV1,
  regexPlacementSchemaV1,
  regexEntrySchemaV1,
  scriptButtonSchemaV1,
  scriptEntrySchemaV1,
  workshopScriptDataSchemaV1,
  WORKSHOP_SCRIPT_DATA_MAX_DEPTH,
  type WorldbookTriggerV1,
  type WorldbookEntryV1,
  type RegexEntryV1,
  type ScriptEntryV1,
  type WorkshopScriptDataV1,
  type WorkshopScriptJsonValueV1,
} from '@daoyuan/domain/dymod/content-schemas';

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

const sourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).superRefine(addDuplicateIssues),
  comment: imageCommentSchema.optional(),
});

export { worldbookEntityDisplayNameSchemaV1 };
export {
  IMAGE_COMMENT_MAX_LENGTH as WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH as WORKSHOP_IMAGE_NAME_MAX_LENGTH,
};

export const worldbookEntitySchemaV1 = z.strictObject({
  displayName: worldbookEntityDisplayNameSchemaV1,
  worldbook: worldbookEntrySchemaV1,
  images: z.array(sourceImageSchemaV1),
});

/** @alias Character entries share the worldbook entity shape. */
export const characterEntrySchemaV1 = worldbookEntitySchemaV1;

export type WorldbookEntityV1 = z.infer<typeof worldbookEntitySchemaV1>;
