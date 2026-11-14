import { imageCommentSchema, imageNameSchema } from '@daoyuan/content/images';
import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopEntryTextSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

import {
  regexEntrySchemaV1,
  regexPlacementSchemaV1,
  scriptEntrySchemaV1,
  worldbookEntrySchemaV1,
  worldbookExtensionsSchemaV1,
} from '@daoyuan/domain/entry-content/kind-content';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

/**
 * Draft (incomplete) forms of each kind's content. They relax the released
 * schemas in `kind-content` for fields an author may still be editing;
 * submission validates the released form.
 */
export const draftRegexEntrySchemaV1 = z.strictObject({
  ...regexEntrySchemaV1.shape,
  substituteRegex: z.union([z.number().int(), normalizedTextSchema]),
  minDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  maxDepth: z.union([z.number().int(), normalizedTextSchema, z.null()]),
  scriptName: workshopEntryTextSchema,
  findRegex: normalizedTextSchema,
  placement: z.array(regexPlacementSchemaV1),
});

const draftIntegerInputSchema = z.union([z.number().int(), normalizedTextSchema]);
const draftNullableIntegerInputSchema = z.union([
  z.number().int(),
  normalizedTextSchema,
  z.null(),
]);

const draftWorldbookExtensionsSchemaV1 = z.strictObject({
  ...worldbookExtensionsSchemaV1.shape,
  position: draftIntegerInputSchema,
  display_index: draftIntegerInputSchema,
  probability: draftIntegerInputSchema,
  depth: draftIntegerInputSchema,
  selectiveLogic: draftIntegerInputSchema,
  group_weight: draftIntegerInputSchema,
  delay_until_recursion: z.union([
    z.boolean(),
    z.number().int(),
    normalizedTextSchema,
  ]),
  scan_depth: draftNullableIntegerInputSchema,
  role: draftIntegerInputSchema,
  sticky: draftNullableIntegerInputSchema,
  cooldown: draftNullableIntegerInputSchema,
  delay: draftNullableIntegerInputSchema,
});

export const draftWorldbookEntrySchemaV1 = z.strictObject({
  ...worldbookEntrySchemaV1.shape,
  comment: workshopEntryTextSchema,
  insertion_order: draftIntegerInputSchema,
  position: z.union([z.enum(['before_char', 'after_char']), z.literal('')]),
  extensions: draftWorldbookExtensionsSchemaV1,
});

const draftImageNameInputSchema = z.union([
  imageNameSchema,
  z.literal(''),
]);

const draftImageCommentInputSchema = z.union([
  imageCommentSchema,
  z.literal(''),
]);

const draftEntityNameInputSchema = z.union([
  workshopDymodEntityDisplayNameSchemaV1,
  z.literal(''),
]);

export const draftSourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema.nullable(),
  theme: draftImageNameInputSchema,
  tags: z.array(draftImageNameInputSchema).refine(
    (tags) => new Set(tags).size === tags.length,
    'Image tags must be unique',
  ),
  comment: draftImageCommentInputSchema.optional(),
});

export const draftWorldbookEntitySchemaV1 = z.strictObject({
  displayName: draftEntityNameInputSchema,
  worldbook: draftWorldbookEntrySchemaV1,
  images: z.array(draftSourceImageSchemaV1),
});

/** @alias Character entries share the worldbook entity shape. */
export const draftCharacterEntrySchemaV1 = draftWorldbookEntitySchemaV1;

/** Incomplete Drafts may keep an empty script name; submission requires a label. */
export const draftScriptEntrySchemaV1 = z.strictObject({
  ...scriptEntrySchemaV1.shape,
  name: workshopEntryTextSchema,
});

export type DraftWorldbookEntityV1 = z.infer<typeof draftWorldbookEntitySchemaV1>;
export type DraftRegexEntryV1 = z.infer<typeof draftRegexEntrySchemaV1>;
export type DraftScriptEntryV1 = z.infer<typeof draftScriptEntrySchemaV1>;
