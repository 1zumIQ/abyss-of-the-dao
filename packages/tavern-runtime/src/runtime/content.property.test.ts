// @vitest-environment node

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWorkshopContentRuntime, type WorkshopRuntimeEntity } from './content';
import { runPromise } from '@daoyuan/effect-kit/run';

const members = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;
const placeholders = members.map(({ slot }) => `[${slot}]`);
const names = ['青禾', '林雪', '苏晚', '白芷', '墨渊', '云岫', '沈砚', '顾辞', '柳烟', '温言'] as const;
const workshopOrigin = 'https://workshop.example.com';
afterEach(() => { vi.unstubAllGlobals(); });

type Installed = Readonly<{
  name: (typeof names)[number];
  kind: 'character' | 'worldbook';
  injection: Partial<Record<'automaticEncounters' | 'beautyRankings', boolean>>;
}>;

const entityArb = fc.record({
  name: fc.constantFrom(...names),
  kind: fc.constantFrom<'character' | 'worldbook'>('character', 'character', 'character', 'worldbook'),
  injection: fc.record({
    automaticEncounters: fc.boolean(),
    beautyRankings: fc.boolean(),
  }, { requiredKeys: [] }),
});
// One Character per name in a chosen pool membership: overlapping pools are where a
// first-come assignment strands a slot that another distinct name could fill.
const membershipArb = fc.array(
  fc.constantFrom('none', 'encounters', 'rankings', 'both'),
  { minLength: names.length, maxLength: names.length },
).map((memberships) => memberships.flatMap((membership, index): Installed[] => (
  membership === 'none' ? [] : [{
    name: names[index]!,
    kind: 'character',
    injection: {
      automaticEncounters: membership !== 'rankings',
      beautyRankings: membership !== 'encounters',
    },
  }]
)));
const installedArb = fc.oneof(membershipArb, fc.array(entityArb, { maxLength: 14, size: 'max' }));
const seedArb = fc.record({
  coreVersion: fc.constant('5.3.0'),
  chatId: fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,15}$/u),
  turn: fc.nat({ max: 10_000 }),
});

function entity(input: Installed, index: number): WorkshopRuntimeEntity {
  return {
    packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.example',
    packageDisplayName: 'Fixture',
    version: '1.0.0',
    entryId: `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`,
    kind: input.kind,
    displayName: input.name,
    injection: input.injection,
    primaryKeys: [],
    worldbookName: 'Managed',
    uid: index,
    images: [],
  };
}

/** Names each slot may draw: an installed Character not opted out of the slot's pool. */
function candidatesBySlot(installed: readonly Installed[]): readonly ReadonlySet<string>[] {
  return members.map(({ pool }) => new Set(installed
    .filter((item) => item.kind === 'character' && item.injection[pool] !== false)
    .map(({ name }) => name)));
}

/** The largest number of slots that distinct names can fill, by exhaustive search over used names. */
function maximumFilledSlots(candidates: readonly ReadonlySet<string>[]): number {
  const memo = new Map<string, number>();
  const best = (slot: number, used: ReadonlySet<string>): number => {
    if (slot === candidates.length) return 0;
    const key = `${slot}:${[...used].sort().join(',')}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let result = best(slot + 1, used);
    for (const name of candidates[slot]!) {
      if (!used.has(name)) result = Math.max(result, 1 + best(slot + 1, new Set([...used, name])));
    }
    memo.set(key, result);
    return result;
  };
  return best(0, new Set());
}

const keyArb = fc.oneof(fc.constantFrom(...names), fc.constantFrom('问剑', '风雪城', '  ', '', '/剑.*/i', '/x/'));
const keyedArb = fc.array(fc.record({
  name: fc.constantFrom(...names),
  injection: fc.record({ automaticEncounters: fc.boolean(), beautyRankings: fc.boolean() }, { requiredKeys: [] }),
  keys: fc.array(keyArb, { maxLength: 4 }),
}), { maxLength: 10, size: 'max' });

describe('Workshop random Character selection', () => {
  it('fills as many slots as distinct eligible names allow, each from its own pool', async () => {
    await fc.assert(
      fc.asyncProperty(installedArb, seedArb, async (installed, seed) => {
        const runtime = createWorkshopContentRuntime();
        runtime.replaceContent(installed.map(entity), workshopOrigin, []);
        const selection = await runPromise(runtime.characters.randLegacy(seed));
        const candidates = candidatesBySlot(installed);
        if (candidates.every((slot) => slot.size === 0)) {
          expect(selection).toBeNull();
          return;
        }
        expect(selection).toHaveLength(members.length);
        const chosen = selection!.flatMap((name, slot) => {
          if (name === placeholders[slot]) return [];
          expect(candidates[slot]!.has(name)).toBe(true);
          return [name];
        });
        expect(new Set(chosen).size).toBe(chosen.length);
        expect(chosen).toHaveLength(maximumFilledSlots(candidates));
      }),
      { numRuns: 150, seed: 20261211 },
    );
  });

  it('draws a single Character from the eligible names and nothing when there are none', async () => {
    await fc.assert(
      fc.asyncProperty(installedArb, seedArb, async (installed, seed) => {
        const runtime = createWorkshopContentRuntime();
        runtime.replaceContent(installed.map(entity), workshopOrigin, []);
        const all = new Set(candidatesBySlot(installed).flatMap((slot) => [...slot]));
        const picked = await runPromise(runtime.characters.rand(seed));
        if (all.size === 0) expect(picked).toBeNull();
        else expect(all.has(picked!)).toBe(true);
      }),
      { numRuns: 100, seed: 20261212 },
    );
  });

  it('selects the same Characters whatever order the content arrives in', async () => {
    await fc.assert(
      fc.asyncProperty(
        installedArb.chain((installed) => fc.tuple(
          fc.constant(installed),
          fc.shuffledSubarray(installed.map(entity), { minLength: installed.length, maxLength: installed.length }),
        )),
        seedArb,
        async ([installed, shuffled], seed) => {
          const ordered = createWorkshopContentRuntime();
          ordered.replaceContent(installed.map(entity), workshopOrigin, []);
          const reordered = createWorkshopContentRuntime();
          reordered.replaceContent(shuffled, workshopOrigin, []);
          expect(await runPromise(reordered.characters.randLegacy(seed))).toEqual(await runPromise(ordered.characters.randLegacy(seed)));
          expect(await runPromise(reordered.characters.rand(seed))).toBe(await runPromise(ordered.characters.rand(seed)));
        },
      ),
      { numRuns: 100, seed: 20261213 },
    );
  });

  it('answers a seed again after any number of failed digests', async () => {
    const native = nativeSubtleForTest();
    await fc.assert(
      fc.asyncProperty(installedArb, seedArb, fc.integer({ min: 1, max: 3 }), async (installed, seed, failures) => {
        vi.unstubAllGlobals();
        const reference = createWorkshopContentRuntime();
        reference.replaceContent(installed.map(entity), workshopOrigin, []);
        const expected = [await runPromise(reference.characters.rand(seed)), await runPromise(reference.characters.randLegacy(seed))];

        let remaining = failures;
        vi.stubGlobal('crypto', {
          getRandomValues: crypto.getRandomValues.bind(crypto),
          subtle: {
            digest: (...args: Parameters<SubtleCrypto['digest']>) => (
              remaining-- > 0 ? Promise.reject(new Error('transient digest failure')) : native.digest(...args)
            ),
          },
        });
        const runtime = createWorkshopContentRuntime();
        runtime.replaceContent(installed.map(entity), workshopOrigin, []);
        for (let attempt = 0; attempt < failures; attempt += 1) await runPromise(runtime.characters.rand(seed));
        expect([await runPromise(runtime.characters.rand(seed)), await runPromise(runtime.characters.randLegacy(seed))]).toEqual(expected);
      }),
      { numRuns: 50, seed: 20261214 },
    );
  });

  it('scans each selected name once, adding only a text key of an eligible same-name entry that lacks the name', () => {
    fc.assert(
      fc.property(keyedArb, fc.array(fc.option(fc.constantFrom(...names), { nil: null }), {
        minLength: members.length, maxLength: members.length,
      }), fc.subarray(members.map((_, slot) => slot)), (keyed, picks, slots) => {
        const runtime = createWorkshopContentRuntime();
        runtime.replaceContent(keyed.map((item, index) => ({
          ...entity({ name: item.name, kind: 'character', injection: item.injection }, index),
          primaryKeys: item.keys,
        })), workshopOrigin, []);
        const selected = picks.map((name, slot) => name ?? placeholders[slot]!);
        const terms = runtime.scanTerms(selected, slots, '5.3.0');
        const scannedNames = slots.map((slot) => selected[slot]!).filter((name) => !placeholders.includes(name));

        expect(new Set(terms).size).toBe(terms.length);
        for (const name of scannedNames) expect(terms).toContain(name);
        for (const term of terms.filter((value) => !scannedNames.includes(value))) {
          expect(term).not.toMatch(/^\/.+\/[a-z]*$/u);
          expect(term.trim()).toBe(term);
          expect(term).not.toBe('');
          const sources = slots.flatMap((slot) => keyed.filter((item) => (
            item.name === selected[slot] && item.injection[members[slot]!.pool] !== false
            && item.keys.map((key) => key.trim()).includes(term) && !item.keys.map((key) => key.trim()).includes(item.name)
          )));
          expect(sources.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200, seed: 20261260 },
    );
  });
});
