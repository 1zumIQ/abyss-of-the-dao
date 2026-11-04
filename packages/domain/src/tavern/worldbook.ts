import { z } from 'zod';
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

// Host-ABI Worldbook entry schemas, composed by the snapshot, observable and
// installation lineages in contracts.ts. Worldbook and Character entries both
// install as one Worldbook entry.

const workshopTavernWorldbookTriggersSchema = z.array(z.enum([
  'normal',
  'continue',
  'impersonate',
  'swipe',
  'regenerate',
  'quiet',
])).max(6).refine((values) => new Set(values).size === values.length);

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

export type WorkshopTavernWorldbookStrategyType = z.infer<
  typeof workshopTavernWorldbookEntrySchemaV1
>['strategy']['type'];

/**
 * The secondary keys a Worldbook strategy keeps observable through the Tavern
 * Helper ABI. JS-Slash-Runner's writer stores `selective=false` for constant
 * and vectorized entries and the persisted projection reads secondary keys only
 * from a selective raw entry, so only a selective strategy can carry them.
 * Every target compared against a host observation uses this normal form.
 */
export function observableWorkshopTavernWorldbookSecondaryKeys<Key>(
  strategyType: WorkshopTavernWorldbookStrategyType,
  keys: readonly Key[],
): readonly Key[] {
  return strategyType === 'selective' ? keys : [];
}

/**
 * Current normalized Worldbook contract. V1 is a shipped compatibility
 * baseline and intentionally remains unchanged; V2 adds behavior that the
 * JS-Slash-Runner writer already persists even though its public TypeScript
 * WorldbookEntry contract does not declare these fields.
 */
export const workshopTavernWorldbookEntrySchemaV2 =
  workshopTavernWorldbookEntrySchemaV1.extend({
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
  });

/**
 * Bounded read model for values already accepted by the Tavern runtime. The
 * current read capacity also accepts historical observations without changing
 * their values or the strict package/write contracts above.
 */
export const workshopTavernObservedWorldbookEntrySchemaV1 =
  workshopTavernWorldbookEntrySchemaV1.extend({
    content: workshopContentTextSchema,
    strategy: workshopTavernWorldbookEntrySchemaV1.shape.strategy.extend({
      keys: workshopContentKeywordsSchema,
      keysSecondary: workshopTavernWorldbookEntrySchemaV1.shape.strategy.shape.keysSecondary.extend({
        keys: workshopContentKeywordsSchema,
      }),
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
    outletName: workshopContentTextSchema,
    group: workshopContentTextSchema,
    groupOverride: z.boolean(),
    groupWeight: finiteSafeNumberSchema,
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
  });

export function migrateWorkshopTavernObservedWorldbookEntryV1(
  input: z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV1>,
): z.infer<typeof workshopTavernObservedWorldbookEntrySchemaV2> {
  const entry = workshopTavernObservedWorldbookEntrySchemaV1.parse(input);
  return workshopTavernObservedWorldbookEntrySchemaV2.parse({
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
  });
}
