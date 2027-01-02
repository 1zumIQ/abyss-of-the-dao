import * as z from 'zod';
import { worldbookCardPosition, worldbookTriggerSchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  workshopContentKeywordsSchema,
  workshopContentNameSchema,
  workshopContentTextSchema,
} from '@daoyuan/domain/dymod/content-text';

import {
  finiteSafeNumberSchema,
  nonNegativeSafeIntegerSchema,
  nullablePositiveFiniteSafeNumberSchema,
  nullablePositiveSafeIntegerSchema,
  positiveSafeIntegerSchema,
} from './host-primitives';

/** A primary entry's first line is its title. Following lines are local annotations. */
export function workshopWorldbookTitle(name: string): string {
  return name.split(/[\r\n]/u, 1)[0]!;
}

/** A book's entries by UID: null for a UID that repeats or that an unusable stored entry also holds. */
export function indexWorldbookEntries<Entry extends Readonly<{ uid: number }>>(book: Readonly<{
  entries: readonly Entry[];
  unusableItems: readonly Readonly<{ id: unknown }>[];
}>): ReadonlyMap<number, Entry | null> {
  const byUid = new Map<number, Entry | null>();
  for (const entry of book.entries) byUid.set(entry.uid, byUid.has(entry.uid) ? null : entry);
  for (const { id } of book.unusableItems) if (typeof id === 'number') byUid.set(id, null);
  return byUid;
}

// Host-ABI Worldbook entry schemas, composed by the snapshot, observable and
// installation lineages in contracts.ts. Worldbook and Character entries both
// install as one Worldbook entry.

const workshopTavernWorldbookTriggersSchema = z.array(worldbookTriggerSchemaV1)
  .max(worldbookTriggerSchemaV1.options.length)
  .refine((values) => new Set(values).size === values.length);

export const workshopTavernWorldbookEntrySchemaV1 = z.strictObject({
  uid: nonNegativeSafeIntegerSchema,
  name: workshopContentNameSchema,
  enabled: z.boolean(),
  strategy: z.strictObject({
    type: z.enum(['constant', 'selective', 'vectorized']),
    keys: workshopContentKeywordsSchema,
    keysSecondary: z.strictObject({
      logic: z.enum(['and_any', 'and_all', 'not_all', 'not_any']),
      keys: workshopContentKeywordsSchema,
    }),
    scanDepth: z.union([
      z.literal('same_as_global'),
      nonNegativeSafeIntegerSchema,
    ]),
  }),
  position: z.strictObject({
    type: z.enum([
      'before_character_definition',
      'after_character_definition',
      'before_example_messages',
      'after_example_messages',
      'before_author_note',
      'after_author_note',
      'at_depth',
      'outlet',
    ]),
    role: z.enum(['system', 'assistant', 'user']),
    depth: nonNegativeSafeIntegerSchema,
    order: z.number().int().safe(),
  }),
  content: workshopContentTextSchema,
  probability: z.number().int().min(0).max(100),
  recursion: z.strictObject({
    preventIncoming: z.boolean(),
    preventOutgoing: z.boolean(),
    delayUntil: nullablePositiveSafeIntegerSchema,
  }),
  effect: z.strictObject({
    sticky: nullablePositiveSafeIntegerSchema,
    cooldown: nullablePositiveSafeIntegerSchema,
    delay: nullablePositiveSafeIntegerSchema,
  }),
});

export type WorkshopTavernWorldbookEntryV1 = z.infer<typeof workshopTavernWorldbookEntrySchemaV1>;

export type WorkshopTavernWorldbookStrategyType = WorkshopTavernWorldbookEntryV1['strategy']['type'];

/**
 * The number SillyTavern stores for each name is its index here: the host's
 * ABI and the signed Worldbook body share these codes, so an order never
 * changes and a new code is appended.
 */
export const TAVERN_WORLDBOOK_POSITIONS = Object.freeze([
  'before_character_definition',
  'after_character_definition',
  'before_author_note',
  'after_author_note',
  'at_depth',
  'before_example_messages',
  'after_example_messages',
  'outlet',
] as const satisfies readonly WorkshopTavernWorldbookEntryV1['position']['type'][]);
export const TAVERN_WORLDBOOK_ROLES = Object.freeze([
  'system',
  'user',
  'assistant',
] as const satisfies readonly WorkshopTavernWorldbookEntryV1['position']['role'][]);
export const TAVERN_WORLDBOOK_SECONDARY_LOGIC = Object.freeze([
  'and_any',
  'not_all',
  'not_any',
  'and_all',
] as const satisfies readonly WorkshopTavernWorldbookEntryV1['strategy']['keysSecondary']['logic'][]);

/**
 * Constant entries activate before keyword matching. Both selective and
 * vectorized entries can use secondary keys during the native keyword scan.
 */
export function observableWorkshopTavernWorldbookSecondaryKeys<Key>(
  strategyType: WorkshopTavernWorldbookStrategyType,
  keys: readonly Key[],
): readonly Key[] {
  return strategyType === 'constant' ? [] : keys;
}

/**
 * Current normalized Worldbook contract. V1 is a shipped compatibility
 * baseline and intentionally remains unchanged; V2 adds behavior that the
 * JS-Slash-Runner writer already persists even though its public TypeScript
 * WorldbookEntry contract does not declare these fields.
 */
const worldbookV2Fields = {
  outletName: workshopContentTextSchema,
  group: workshopContentTextSchema,
  groupOverride: z.boolean(),
  groupWeight: positiveSafeIntegerSchema,
  useGroupScoring: z.union([
    z.literal('same_as_global'),
    z.boolean(),
  ]),
  matchWholeWords: z.boolean().nullable(),
  caseSensitive: z.boolean().nullable(),
  automationId: workshopContentTextSchema,
  matchPersonaDescription: z.boolean(),
  matchCharacterDescription: z.boolean(),
  matchCharacterPersonality: z.boolean(),
  matchCharacterDepthPrompt: z.boolean(),
  matchScenario: z.boolean(),
  matchCreatorNotes: z.boolean(),
  triggers: workshopTavernWorldbookTriggersSchema,
  ignoreBudget: z.boolean(),
};

export const workshopTavernWorldbookEntrySchemaV2 =
  workshopTavernWorldbookEntrySchemaV1.extend(worldbookV2Fields);

export type WorkshopTavernWorldbookEntryV2 = z.infer<typeof workshopTavernWorldbookEntrySchemaV2>;

/**
 * Bounded read model for values already accepted by the Tavern runtime. The
 * current read capacity also accepts historical observations without changing
 * their values or the strict package/write contracts above.
 */
export const workshopTavernObservedWorldbookEntrySchemaV1 =
  workshopTavernWorldbookEntrySchemaV1.extend({
    strategy: workshopTavernWorldbookEntrySchemaV1.shape.strategy.extend({
      scanDepth: z.union([
        z.literal('same_as_global'),
        finiteSafeNumberSchema,
      ]),
    }),
    position: workshopTavernWorldbookEntrySchemaV1.shape.position.extend({
      depth: finiteSafeNumberSchema,
      order: finiteSafeNumberSchema,
    }),
    probability: finiteSafeNumberSchema,
    recursion: workshopTavernWorldbookEntrySchemaV1.shape.recursion.extend({
      delayUntil: nullablePositiveFiniteSafeNumberSchema,
    }),
    effect: workshopTavernWorldbookEntrySchemaV1.shape.effect.extend({
      sticky: nullablePositiveFiniteSafeNumberSchema,
      cooldown: nullablePositiveFiniteSafeNumberSchema,
      delay: nullablePositiveFiniteSafeNumberSchema,
    }),
  });

export const workshopTavernObservedWorldbookEntrySchemaV2 =
  workshopTavernObservedWorldbookEntrySchemaV1.extend({
    ...worldbookV2Fields,
    groupWeight: finiteSafeNumberSchema,
  });

export type WorkshopTavernObservedWorldbookEntryV1 = z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV1>;
export type WorkshopTavernObservedWorldbookEntryV2 = z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV2>;

type WorldbookContent = Omit<
  z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV2>,
  'uid' | 'name' | 'enabled' | 'useGroupScoring'
>;

/**
 * The card body whose Tavern entry is `content`: the inverse of the forward
 * projection on every field Tavern keeps. Identity and the switch belong to
 * the caller, and so do the two settings Tavern's entry does not decide:
 * whether secondary keys filter, and a group scoring the card can state.
 *
 * Fields the forward projection does not keep take fixed values:
 * - `extensions.vectorized` is `false` for a constant entry, whose constant
 *   activation dominates;
 * - `extensions.useProbability` is `true`, with `probability` the Tavern
 *   probability, which also holds `100` for an entry that ignored it;
 * - `extensions.sticky`, `cooldown` and `delay` are `null` when Tavern has
 *   no effect, never `0`;
 * - `extensions.delay_until_recursion` is `false` for no delay and `true`
 *   for a delay of `1`;
 * - `extensions.display_index` is `0`: a display order that never reaches
 *   Tavern behavior;
 * - `position` is derived from `extensions.position` and `use_regex` is
 *   `true`, as the body's schema requires.
 */
export function tavernWorldbookCardContent(
  content: WorldbookContent,
  { selective, useGroupScoring }: Readonly<{ selective: boolean; useGroupScoring: boolean }>,
) {
  const position = TAVERN_WORLDBOOK_POSITIONS.indexOf(content.position.type);
  const { delayUntil } = content.recursion;
  return {
    keys: [...content.strategy.keys],
    secondary_keys: [...content.strategy.keysSecondary.keys],
    content: content.content,
    constant: content.strategy.type === 'constant',
    selective,
    insertion_order: content.position.order,
    position: worldbookCardPosition(position),
    use_regex: true,
    extensions: {
      position,
      exclude_recursion: content.recursion.preventIncoming,
      display_index: 0,
      probability: content.probability,
      useProbability: true,
      depth: content.position.depth,
      selectiveLogic: TAVERN_WORLDBOOK_SECONDARY_LOGIC.indexOf(content.strategy.keysSecondary.logic),
      outlet_name: content.outletName,
      group: content.group,
      group_override: content.groupOverride,
      group_weight: content.groupWeight,
      prevent_recursion: content.recursion.preventOutgoing,
      delay_until_recursion: delayUntil === null ? false : delayUntil === 1 ? true : delayUntil,
      scan_depth: content.strategy.scanDepth === 'same_as_global' ? null : content.strategy.scanDepth,
      match_whole_words: content.matchWholeWords,
      use_group_scoring: useGroupScoring,
      case_sensitive: content.caseSensitive,
      automation_id: content.automationId,
      role: TAVERN_WORLDBOOK_ROLES.indexOf(content.position.role),
      vectorized: content.strategy.type === 'vectorized',
      sticky: content.effect.sticky,
      cooldown: content.effect.cooldown,
      delay: content.effect.delay,
      match_persona_description: content.matchPersonaDescription,
      match_character_description: content.matchCharacterDescription,
      match_character_personality: content.matchCharacterPersonality,
      match_character_depth_prompt: content.matchCharacterDepthPrompt,
      match_scenario: content.matchScenario,
      match_creator_notes: content.matchCreatorNotes,
      triggers: [...content.triggers],
      ignore_budget: content.ignoreBudget,
    },
  };
}

/** Reads a validated V1 entry; its caller validates the migrated result. */
export function migrateWorkshopTavernObservedWorldbookEntryV1(
  entry: z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV1>,
): z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV2> {
  return {
    ...entry,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    // The shipped V1 writer omitted this hidden field, so JS-Slash-Runner
    // persisted its actual null/default value rather than an explicit false.
    useGroupScoring: 'same_as_global',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  };
}
