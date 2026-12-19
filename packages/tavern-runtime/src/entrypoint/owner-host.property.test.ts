// @vitest-environment node

import { sameHostValue } from '@daoyuan/domain/tavern';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { persistedWorldbookEntry } from './__fixtures__/worldbook-entry';
import {
  isExactPersistedJson,
  materializeManagedWorldbookRaw,
  projectPersistedWorldbookEntries,
  samePersistedHostValue,
} from './owner-host';

const sourceWindow = globalThis as unknown as Window;
const positiveOrNullArb = fc.option(fc.integer({ min: 1, max: 50 }), { nil: null });
const textArb = fc.string({ maxLength: 12 });

/** A Tavern Helper entry with every prompt-affecting field the native writer encodes. */
const helperEntryArb = fc.record({
  name: textArb,
  enabled: fc.boolean(),
  strategy: fc.record({
    type: fc.constantFrom('constant', 'selective', 'vectorized'),
    keys: fc.array(textArb, { maxLength: 3 }),
    keys_secondary: fc.record({
      logic: fc.constantFrom('and_any', 'not_all', 'not_any', 'and_all'),
      keys: fc.array(textArb, { maxLength: 3 }),
    }),
    scan_depth: fc.oneof(fc.constant('same_as_global' as const), fc.integer({ min: 0, max: 100 })),
  }),
  position: fc.record({
    type: fc.constantFrom(
      'before_character_definition', 'after_character_definition', 'before_author_note',
      'after_author_note', 'at_depth', 'before_example_messages', 'after_example_messages', 'outlet',
    ),
    role: fc.constantFrom('system', 'user', 'assistant'),
    depth: fc.integer({ min: 0, max: 1_000 }),
    order: fc.integer({ min: -1_000, max: 1_000 }),
  }),
  content: textArb,
  probability: fc.integer({ min: 0, max: 100 }),
  recursion: fc.record({
    prevent_incoming: fc.boolean(),
    prevent_outgoing: fc.boolean(),
    delay_until: positiveOrNullArb,
  }),
  effect: fc.record({ sticky: positiveOrNullArb, cooldown: positiveOrNullArb, delay: positiveOrNullArb }),
  group: textArb,
  groupOverride: fc.boolean(),
  groupWeight: fc.integer({ min: 1, max: 10_000 }),
  useGroupScoring: fc.option(fc.boolean(), { nil: null }),
  outletName: textArb,
  matchWholeWords: fc.option(fc.boolean(), { nil: null }),
  caseSensitive: fc.option(fc.boolean(), { nil: null }),
  automationId: textArb,
  matchPersonaDescription: fc.boolean(),
  matchCharacterDescription: fc.boolean(),
  matchCharacterPersonality: fc.boolean(),
  matchCharacterDepthPrompt: fc.boolean(),
  matchScenario: fc.boolean(),
  matchCreatorNotes: fc.boolean(),
  triggers: fc.uniqueArray(fc.constantFrom('normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'), { maxLength: 3 }),
  ignoreBudget: fc.boolean(),
});
const bookArb = fc.uniqueArray(fc.nat({ max: 50 }), { minLength: 1, maxLength: 5 }).chain((uids) => fc.tuple(
  ...uids.map((uid) => helperEntryArb.map((entry) => ({ uid, ...entry }))),
));

/**
 * SillyTavern reads secondary keywords only when its `selective` switch is on, and a
 * constant entry is written with it off; it activates the same with no secondary keys.
 */
function observed(entry: Readonly<{ strategy: Readonly<{ type: string; keys_secondary: object }> }>) {
  return entry.strategy.type === 'constant'
    ? { ...entry, strategy: { ...entry.strategy, keys_secondary: { ...entry.strategy.keys_secondary, keys: [] } } }
    : entry;
}

describe('native managed Worldbook persistence', () => {
  it('reads back every Helper entry it writes, in display order', () => {
    fc.assert(
      fc.property(bookArb, (targets) => {
        const raw = materializeManagedWorldbookRaw(targets, null);
        expect(projectPersistedWorldbookEntries(sourceWindow, raw)).toEqual(targets.map(observed));
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });

  it('rewrites a book it has read back without changing what reads back, and settles after one rewrite', () => {
    fc.assert(
      fc.property(bookArb, (targets) => {
        const raw = materializeManagedWorldbookRaw(targets, null);
        const reread = projectPersistedWorldbookEntries(sourceWindow, raw);
        // A constant entry's unread secondary keys are not projected, so the first rewrite may drop them.
        const rewritten = materializeManagedWorldbookRaw(reread, JSON.stringify(raw));
        expect(projectPersistedWorldbookEntries(sourceWindow, rewritten)).toEqual(reread);
        const settled = materializeManagedWorldbookRaw(
          projectPersistedWorldbookEntries(sourceWindow, rewritten),
          JSON.stringify(rewritten),
        );
        expect(settled).toEqual(rewritten);
      }),
      { numRuns: 150, seed: 20261227 },
    );
  });

  it.each([
    [true, 1], [false, null], [null, null], [-1, null], [0, null], [2, 2],
  ])('reads a stored recursion delay of %s as %s', (delayUntilRecursion, expected) => {
    const [entry] = projectPersistedWorldbookEntries(sourceWindow, {
      entries: { 1: persistedWorldbookEntry({ delayUntilRecursion }) },
    }) as [{ recursion: { delay_until: unknown } }];
    expect(entry.recursion.delay_until).toBe(expected);
  });
});

describe('persisted host value comparison without serializing', () => {
  /** What Tavern saves, decided by serializing both values. */
  const serializedEqual = (left: unknown, right: unknown): boolean => {
    try {
      const a = JSON.stringify(left);
      const b = JSON.stringify(right);
      return a !== undefined && b !== undefined && sameHostValue(JSON.parse(a), JSON.parse(b));
    } catch {
      return false;
    }
  };
  const persistedCopy = (value: unknown): unknown => {
    try {
      const json = JSON.stringify(value);
      return json === undefined ? value : JSON.parse(json);
    } catch {
      return value;
    }
  };
  const hostValueArb = fc.oneof(
    { weight: 5, arbitrary: fc.anything({
      maxDepth: 3,
      withBigInt: true,
      withBoxedValues: true,
      withDate: true,
      withMap: true,
      withNullPrototype: true,
      withObjectString: true,
      withSet: true,
      withSparseArray: true,
      withTypedArray: true,
    }) },
    { weight: 1, arbitrary: fc.constantFrom(() => 1, Object.assign(() => 0, { toJSON: () => 1 }), Symbol('s')) },
  );

  it('agrees with serializing on equal, persisted and unrelated values', () => {
    fc.assert(fc.property(hostValueArb, hostValueArb, (left, other) => {
      for (const right of [left, persistedCopy(left), other]) {
        expect(samePersistedHostValue(left, right)).toBe(serializedEqual(left, right));
        expect(samePersistedHostValue(right, left)).toBe(serializedEqual(right, left));
      }
    }), { numRuns: 500 });
  });

  it('proves a round trip exact only when it is, and decides plain JSON exactly', () => {
    fc.assert(fc.property(hostValueArb, (value) => {
      if (isExactPersistedJson(value)) expect(sameHostValue(value, persistedCopy(value))).toBe(true);
    }), { numRuns: 500 });
    fc.assert(fc.property(fc.jsonValue(), (value) => {
      expect(isExactPersistedJson(value)).toBe(sameHostValue(value, JSON.parse(JSON.stringify(value))));
    }), { numRuns: 500 });
  });
});
