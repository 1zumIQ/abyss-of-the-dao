import { isPlainJsonObject } from '@daoyuan/schema/canonical-json';
import { isWellFormedUnicode, normalizedTextSchema } from '@daoyuan/schema/text';
import * as z from 'zod';
import {
  workshopEntryTextSchema as entryTextSchema,
  workshopEntryLabelSchema as entryLabelSchema,
} from '@daoyuan/domain/dymod/content-text';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { assetIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { imageCommentSchema, imageNameSchema, imageSchemaV2 } from '@daoyuan/content/images';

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
  outlet_name: entryTextSchema,
  group: entryTextSchema,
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
  automation_id: entryTextSchema,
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

/** The card's `position` for a Tavern position code: only code 0 is before the character definitions. */
export function worldbookCardPosition(extensionPosition: number): 'before_char' | 'after_char' {
  return extensionPosition === 0 ? 'before_char' : 'after_char';
}

export const worldbookEntrySchemaV1 = z.strictObject({
  id: z.number().int().nonnegative(),
  keys: z.array(normalizedTextSchema),
  secondary_keys: z.array(normalizedTextSchema),
  comment: entryTextSchema,
  content: normalizedTextSchema,
  constant: z.boolean(),
  selective: z.boolean(),
  insertion_order: z.number().int().min(0).max(9_999),
  enabled: z.boolean(),
  position: z.enum(['before_char', 'after_char']),
  use_regex: z.literal(true),
  extensions: worldbookExtensionsSchemaV1,
}).superRefine(({ position, extensions }, context) => {
  const expectedPosition = worldbookCardPosition(extensions.position);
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
  scriptName: entryLabelSchema,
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

/**
 * Structural nesting bound of script `data`. It matches the local JSON
 * admission depth, so recursive validation stays bounded for every input.
 */
export const WORKSHOP_SCRIPT_DATA_MAX_DEPTH = 32;

export type WorkshopScriptJsonValueV1 =
  | null
  | boolean
  | number
  | string
  | WorkshopScriptJsonValueV1[]
  | { [key: string]: WorkshopScriptJsonValueV1 };
export type WorkshopScriptDataV1 = { [key: string]: WorkshopScriptJsonValueV1 };

function isScriptJsonValue(value: unknown, depth: number): boolean {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return isWellFormedUnicode(value);
  if (typeof value !== 'object' || depth >= WORKSHOP_SCRIPT_DATA_MAX_DEPTH) return false;
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) return false;
    return value.every((item) => isScriptJsonValue(item, depth + 1));
  }
  return isScriptJsonObject(value, depth);
}

function isScriptJsonObject(value: object, depth: number): boolean {
  if (!isPlainJsonObject(value) || Object.getOwnPropertySymbols(value).length > 0) {
    return false;
  }
  // Zod records and object spreads silently drop an own `__proto__` member,
  // so it is rejected instead of losing authored data.
  return Object.entries(value).every(([key, item]) => (
    key !== '__proto__'
    && isWellFormedUnicode(key)
    && isScriptJsonValue(item, depth + 1)
  ));
}

/**
 * Native Tavern Helper keeps `data` as `z.record(z.string(), z.any())` in
 * character JSON. Workshop admits the JSON subset that survives canonical
 * serialization unchanged, without cloning or coercing the authored value.
 */
export const workshopScriptDataSchemaV1 = z.custom<WorkshopScriptDataV1>(
  (value) => typeof value === 'object'
    && value !== null
    && !Array.isArray(value)
    && isScriptJsonObject(value, 0),
  'Script data must be a JSON object with finite numbers, well-formed text and no __proto__ key',
);

export const scriptButtonSchemaV1 = z.strictObject({
  name: entryTextSchema,
  visible: z.boolean(),
});

/**
 * Released Tavern Helper script body. It mirrors the native Script fields
 * except `type` (the Workshop entry kind) and `id` (a host locator assigned at
 * installation). `enabled` is the author default; the reviewed installation
 * plan carries the installed switch.
 */
export const scriptEntrySchemaV1 = z.strictObject({
  name: entryLabelSchema,
  enabled: z.boolean(),
  content: normalizedTextSchema,
  info: normalizedTextSchema,
  button: z.strictObject({
    enabled: z.boolean(),
    buttons: z.array(scriptButtonSchemaV1),
  }),
  data: workshopScriptDataSchemaV1,
  export_with: z.strictObject({
    data: z.boolean(),
    button: z.boolean(),
  }),
});

const sourceImageSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  theme: imageNameSchema,
  tags: z.array(imageNameSchema).superRefine(addDuplicateIssues),
  comment: imageCommentSchema.optional(),
});


/** Released Worldbook entity body; Character entries share it. */
export const worldbookEntitySchemaV1 = z.strictObject({
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  worldbook: worldbookEntrySchemaV1,
  images: z.array(sourceImageSchemaV1),
});

/** @alias Character entries share the worldbook entity shape. */
export const characterEntrySchemaV1 = worldbookEntitySchemaV1;

/**
 * Published Worldbook entity body, as signed in `.dymod` entry documents and
 * restated by ReleaseDocuments: images carry their published URL.
 */
export const publishedWorldbookEntitySchemaV1 = worldbookEntitySchemaV1.extend({
  images: z.array(imageSchemaV2),
});

/** An absent switch retains the original opt-in behavior for that pool. */
export const characterInjectionSchema = z.strictObject({
  beautyRankings: z.boolean().optional(),
  automaticEncounters: z.boolean().optional(),
});
export const characterFieldsV3 = { injection: characterInjectionSchema.optional() };
export const characterEntrySchemaV3 = characterEntrySchemaV1.extend(characterFieldsV3);

/** Absent keeps the installed title unmarked and lets MVU use its default routing. */
export const mvuScopeSchema = z.enum(['plot', 'update']);

type Injection = z.infer<typeof characterInjectionSchema>;

export function participatesInPool(injection: Injection | undefined, pool: keyof Injection): boolean {
  return injection?.[pool] !== false;
}

export type WorldbookEntityV1 = z.infer<typeof worldbookEntitySchemaV1>;
export type WorldbookTriggerV1 = z.infer<typeof worldbookTriggerSchemaV1>;
export type WorldbookEntryV1 = z.infer<typeof worldbookEntrySchemaV1>;
export type RegexPlacementV1 = z.infer<typeof regexPlacementSchemaV1>;
export type RegexEntryV1 = z.infer<typeof regexEntrySchemaV1>;
export type ScriptEntryV1 = z.infer<typeof scriptEntrySchemaV1>;
