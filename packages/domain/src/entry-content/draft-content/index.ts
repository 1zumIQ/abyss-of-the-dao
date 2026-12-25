import { imageCommentSchema, imageNameSchema, imageSchemaV2 } from '@daoyuan/content/images';
import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopEntryTextSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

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
const draftIntegerInputSchema = z.union([z.number().int(), normalizedTextSchema]);
const draftNullableIntegerInputSchema = z.union([
  z.number().int(),
  normalizedTextSchema,
  z.null(),
]);

export const draftRegexEntrySchemaV1 = z.strictObject({
  ...regexEntrySchemaV1.shape,
  substituteRegex: draftIntegerInputSchema,
  minDepth: draftNullableIntegerInputSchema,
  maxDepth: draftNullableIntegerInputSchema,
  scriptName: workshopEntryTextSchema,
  findRegex: normalizedTextSchema,
  placement: z.array(regexPlacementSchemaV1),
});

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
  position: worldbookEntrySchemaV1.shape.position.or(z.literal('')),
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

// A replacement can keep a published image alongside newly selected Draft assets.
export const draftPatchImages = z.array(z.union([
  draftSourceImageSchemaV1,
  draftSourceImageSchemaV1.omit({ assetId: true }).extend({ url: imageSchemaV2.shape.url }),
]));

export const draftWorldbookEntitySchemaV1 = z.strictObject({
  displayName: draftEntityNameInputSchema,
  worldbook: draftWorldbookEntrySchemaV1,
  images: z.array(draftSourceImageSchemaV1),
});

/** @alias Character entries share the worldbook entity shape. */
export const draftCharacterEntrySchemaV1 = draftWorldbookEntitySchemaV1;

/** Incomplete Drafts may keep an empty script name; submission requires a label. */
export const draftScriptEntrySchemaV1 = scriptEntrySchemaV1.extend({
  name: workshopEntryTextSchema,
});

export type DraftWorldbookEntityV1 = z.infer<typeof draftWorldbookEntitySchemaV1>;
/** Text a submission turns into an integer, however large. */
export function isIntegerText(value: string): boolean {
  return /^-?(?:0|[1-9]\d*)$/u.test(value);
}

/** Tavern stores some integers as strings; submissions keep the number. */
export function normalizeInteger(value: number | string): number | string {
  if (typeof value === 'number') return value;
  if (!isIntegerText(value)) return value;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

export function normalizeNullableInteger(
  value: number | string | null,
): number | string | null {
  return value === null ? null : normalizeInteger(value);
}

/** A recursion delay as a submission reads it: level 1 is any level, which `true` states, and 0 is no delay. */
export function normalizeRecursionDelay(
  value: boolean | number | string,
): boolean | number | string {
  if (typeof value === 'boolean') return value;
  const normalized = normalizeInteger(value);
  if (normalized === 0) return false;
  if (normalized === 1) return true;
  return normalized;
}

function normalizeWorldbook(entry: DraftWorldbookEntityV1['worldbook']) {
  return {
    ...entry,
    insertion_order: normalizeInteger(entry.insertion_order),
    extensions: {
      ...entry.extensions,
      position: normalizeInteger(entry.extensions.position),
      display_index: normalizeInteger(entry.extensions.display_index),
      probability: normalizeInteger(entry.extensions.probability),
      depth: normalizeInteger(entry.extensions.depth),
      selectiveLogic: normalizeInteger(entry.extensions.selectiveLogic),
      group_weight: normalizeInteger(entry.extensions.group_weight),
      delay_until_recursion: normalizeRecursionDelay(entry.extensions.delay_until_recursion),
      scan_depth: normalizeNullableInteger(entry.extensions.scan_depth),
      role: normalizeInteger(entry.extensions.role),
      sticky: normalizeNullableInteger(entry.extensions.sticky),
      cooldown: normalizeNullableInteger(entry.extensions.cooldown),
      delay: normalizeNullableInteger(entry.extensions.delay),
    },
  };
}

// Shared by addition submission and the editor before it generates a patch.
// Leave unfinished numbers as text so that autosave can keep the draft.
export function normalizeDraftEntityContent(
  content: Omit<DraftWorldbookEntityV1, 'images'> & { images: z.input<typeof draftPatchImages> },
) {
  return {
    ...content,
    worldbook: normalizeWorldbook(content.worldbook),
    images: content.images.map(({ comment, ...image }) => ({
      ...image,
      ...(comment === undefined || comment.length === 0 ? {} : { comment }),
    })),
  };
}
