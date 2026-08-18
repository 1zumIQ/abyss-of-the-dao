import {
  WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  workshopImageCommentSchema,
  workshopImageEntityNameSchema,
  workshopImageNameSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-images';
import { z } from 'zod';
import {
  assetIdSchema,
  displayLabelSchema,
  displayTextSchema,
  normalizedTextSchema,
} from './primitives';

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

export const timedEffectSchemaV1 = z.number().int().min(0).max(999_999).nullable();

export const worldbookTriggerSchemaV1 = z.enum([
  'normal',
  'continue',
  'impersonate',
  'swipe',
  'regenerate',
  'quiet',
]);

export const worldbookExtensionsSchemaV1 = z.strictObject({
  position: z.number().int().min(0).max(7),
  exclude_recursion: z.boolean(),
  display_index: z.number().int().nonnegative(),
  probability: z.number().int().min(0).max(100),
  useProbability: z.boolean(),
  depth: z.number().int().min(0).max(9_999),
  selectiveLogic: z.number().int().min(0).max(3),
  outlet_name: displayTextSchema,
  group: displayTextSchema,
  group_override: z.boolean(),
  group_weight: z.number().int().min(1).max(999_999),
  prevent_recursion: z.boolean(),
  delay_until_recursion: z.union([
    z.boolean(),
    z.number().int().min(2),
  ]),
  scan_depth: z.number().int().min(0).max(1_000).nullable(),
  match_whole_words: z.boolean().nullable(),
  use_group_scoring: z.boolean(),
  case_sensitive: z.boolean().nullable(),
  automation_id: displayTextSchema,
  role: z.number().int().min(0).max(2),
  vectorized: z.boolean(),
  sticky: timedEffectSchemaV1,
  cooldown: timedEffectSchemaV1,
  delay: timedEffectSchemaV1,
  match_persona_description: z.boolean(),
  match_character_description: z.boolean(),
  match_character_personality: z.boolean(),
  match_character_depth_prompt: z.boolean(),
  match_scenario: z.boolean(),
  match_creator_notes: z.boolean(),
  triggers: z.array(worldbookTriggerSchemaV1).superRefine(addDuplicateIssues),
  ignore_budget: z.boolean(),
});

export const worldbookEntrySchemaV1 = z.strictObject({
  id: z.number().int().nonnegative(),
  keys: z.array(normalizedTextSchema),
  secondary_keys: z.array(normalizedTextSchema),
  comment: displayTextSchema,
  content: normalizedTextSchema,
  constant: z.boolean(),
  selective: z.boolean(),
  insertion_order: z.number().int().min(0).max(9_999),
  enabled: z.boolean(),
  position: z.enum(['before_char', 'after_char']),
  use_regex: z.literal(true),
  extensions: worldbookExtensionsSchemaV1,
}).superRefine(({ position, extensions }, context) => {
  const expectedPosition = extensions.position === 0 ? 'before_char' : 'after_char';
  if (position !== expectedPosition) {
    context.addIssue({
      code: 'custom',
      path: ['position'],
      message: `Position must be ${expectedPosition} for extensions.position ${extensions.position}`,
    });
  }
});

export const regexPlacementSchemaV1 = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(5),
  z.literal(6),
]);

const regexPlacementListSchemaV1 = z.array(regexPlacementSchemaV1)
  .superRefine((placements, context) => {
    addDuplicateIssues(placements, context);
    for (let index = 1; index < placements.length; index += 1) {
      if (placements[index - 1] > placements[index]) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Regex placements must be in ascending numeric order',
        });
      }
    }
  });

const lowercaseUuidV4Schema = z.uuidv4().refine(
  (value) => value === value.toLowerCase(),
  { message: 'Regex ID must be a lowercase UUIDv4' },
);

export const regexEntrySchemaV1 = z.strictObject({
  id: lowercaseUuidV4Schema,
  scriptName: displayLabelSchema,
  disabled: z.boolean(),
  runOnEdit: z.boolean(),
  findRegex: normalizedTextSchema.min(1),
  trimStrings: z.array(normalizedTextSchema),
  replaceString: normalizedTextSchema,
  placement: regexPlacementListSchemaV1,
  substituteRegex: z.number().int().min(0).max(2),
  minDepth: z.number().int().min(-1).max(9_999).nullable(),
  maxDepth: z.number().int().min(0).max(9_999).nullable(),
  markdownOnly: z.boolean(),
  promptOnly: z.boolean(),
}).superRefine(({ minDepth, maxDepth }, context) => {
  if (minDepth !== null && maxDepth !== null && maxDepth <= minDepth) {
    context.addIssue({
      code: 'custom',
      path: ['maxDepth'],
      message: 'maxDepth must be greater than minDepth',
    });
  }
});

export const sourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  theme: workshopImageNameSchema,
  tags: z.array(workshopImageNameSchema).superRefine(addDuplicateIssues),
  comment: workshopImageCommentSchema.optional(),
});

export const worldbookEntityDisplayNameSchemaV1 = workshopImageEntityNameSchema;
export {
  WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
};

export const worldbookEntitySchemaV1 = z.strictObject({
  displayName: worldbookEntityDisplayNameSchemaV1,
  worldbook: worldbookEntrySchemaV1,
  images: z.array(sourceImageSchemaV1),
});

export const characterEntrySchemaV1 = worldbookEntitySchemaV1;

export type TimedEffectV1 = z.infer<typeof timedEffectSchemaV1>;
export type WorldbookTriggerV1 = z.infer<typeof worldbookTriggerSchemaV1>;
export type WorldbookExtensionsV1 = z.infer<typeof worldbookExtensionsSchemaV1>;
export type WorldbookEntryV1 = z.infer<typeof worldbookEntrySchemaV1>;
export type RegexPlacementV1 = z.infer<typeof regexPlacementSchemaV1>;
export type RegexEntryV1 = z.infer<typeof regexEntrySchemaV1>;
export type SourceImageV1 = z.infer<typeof sourceImageSchemaV1>;
export type WorldbookEntityV1 = z.infer<typeof worldbookEntitySchemaV1>;
export type CharacterEntryV1 = z.infer<typeof characterEntrySchemaV1>;
