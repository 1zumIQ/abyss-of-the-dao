// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createSillyTavernWorkshopAdapter } from './silly-tavern';
import { runPromise } from '@daoyuan/effect-kit/run';

type RawEntry = Record<string, unknown> & {
  strategy: Record<string, unknown> & { keys_secondary: Record<string, unknown> };
  position: Record<string, unknown>;
  recursion: Record<string, unknown>;
};

/** A stored entry with every field SillyTavern can default written out at that default. */
function explicitEntry(positionType: 'before_character_definition' | 'at_depth'): RawEntry {
  return {
    uid: 0,
    name: '',
    enabled: true,
    strategy: {
      type: 'selective',
      keys: [],
      keys_secondary: { logic: 'and_any', keys: [] },
      scan_depth: 'same_as_global',
    },
    position: { type: positionType, role: 'system', depth: 4, order: 100 },
    content: '',
    probability: 100,
    recursion: { prevent_incoming: false, prevent_outgoing: false, delay_until: null },
    effect: { sticky: null, cooldown: null, delay: null },
  };
}

/** Fields whose absence SillyTavern activates and injects exactly as the default above. */
const defaultable: readonly Readonly<{ name: string; omit: (entry: RawEntry) => void; atDepth?: false }>[] = [
  { name: 'name', omit: (entry) => { delete entry.name; } },
  { name: 'content', omit: (entry) => { delete entry.content; } },
  { name: 'keys', omit: (entry) => { delete entry.strategy.keys; } },
  { name: 'secondary keys', omit: (entry) => { delete entry.strategy.keys_secondary.keys; } },
  { name: 'secondary logic', omit: (entry) => { delete entry.strategy.keys_secondary.logic; } },
  { name: 'prevent_incoming', omit: (entry) => { delete entry.recursion.prevent_incoming; } },
  { name: 'prevent_outgoing', omit: (entry) => { delete entry.recursion.prevent_outgoing; } },
  { name: 'order', omit: (entry) => { delete entry.position.order; } },
  { name: 'depth outside at_depth', omit: (entry) => { delete entry.position.depth; }, atDepth: false },
];

/** Fields whose absence no stored value reproduces: SillyTavern skips such an entry. */
const required: readonly Readonly<{ name: string; omit: (entry: RawEntry) => void; positionType?: 'at_depth' }>[] = [
  { name: 'position type', omit: (entry) => { delete entry.position.type; } },
  { name: 'at_depth depth', omit: (entry) => { delete entry.position.depth; }, positionType: 'at_depth' },
  { name: 'probability', omit: (entry) => { delete entry.probability; } },
];

function host(entries: readonly unknown[]) {
  return {
    getCurrentCharacterId: () => 'character.png',
    getCurrentCharacterName: () => 'Character',
    getWorldbookNames: () => ['Current'],
    getCharWorldbookNames: () => ({ primary: 'Current', additional: [] }),
    getWorldbook: () => entries,
    readWorkshopWorldbookSnapshot: () => ({
      status: 'present',
      raw: JSON.parse(JSON.stringify({ entries })),
      entries,
    }),
    captureWorkshopCharacterRegexes: () => ({ target: { sessionIndex: 2, avatar: 'character.png' }, rawRegexes: [] }),
    captureWorkshopRegexExecution: () => ({ extensionEnabled: true, characterAllowed: true, activePreset: null }),
    getWorkshopGlobalRegexes: () => [],
    getWorkshopPresetRegexes: () => [],
    mutateWorkshopCharacterRegexes: () => undefined,
    setWorkshopWorldbookEntriesEnabled: () => undefined,
    createOrReplaceWorldbook: () => undefined,
    rebindWorkshopCharacterWorldbooks: () => undefined,
  };
}

async function read(entry: RawEntry, skipUnusableEntries = false) {
  return runPromise(createSillyTavernWorkshopAdapter(host([entry])).readWorldbook('Current', { skipUnusableEntries }));
}

/** Every subset of `items`, by bitmask. */
function subsets<Item>(items: readonly Item[]): Item[][] {
  return Array.from({ length: 2 ** items.length }, (_, mask) => items.filter((_, bit) => (mask & (1 << bit)) !== 0));
}

describe('SillyTavern Worldbook entry projection', () => {
  it('for every set of absent defaultable fields, reads the entry as if each held its SillyTavern default', async () => {
    for (const positionType of ['before_character_definition', 'at_depth'] as const) {
      const expected = (await read(explicitEntry(positionType))).entries;
      const fields = defaultable.filter(({ atDepth }) => !(atDepth === false && positionType === 'at_depth'));
      for (const omitted of subsets(fields)) {
        const entry = structuredClone(explicitEntry(positionType));
        for (const { omit } of omitted) omit(entry);
        const { entries } = await read(entry);
        expect(entries, omitted.map(({ name }) => name).join(', ')).toEqual(expected);
      }
    }
  });

  it('for every absent field without an equivalent stored value, with any defaultable fields also absent, skips the entry as unusable', async () => {
    for (const missing of required) {
      for (const omitted of subsets(defaultable.filter(({ atDepth }) => atDepth === undefined))) {
        const entry = structuredClone(explicitEntry(missing.positionType ?? 'before_character_definition'));
        missing.omit(entry);
        for (const { omit } of omitted) omit(entry);
        const result = await read(entry, true);
        expect(result, `${missing.name} with ${omitted.map(({ name }) => name).join(', ')}`).toMatchObject({
          entries: [],
          unusableItems: [{ position: 1, id: 0 }],
        });
      }
    }
  });
});
