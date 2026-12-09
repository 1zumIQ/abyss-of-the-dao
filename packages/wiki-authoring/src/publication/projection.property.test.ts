import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { planWikiPublication } from './projection';

const packageArb = fc.constantFrom('dlc:daoyuan.pack', 'dlc:daoyuan.other', 'dlc:daoyuan.third');
const revisionArb = fc.uuid({ version: 7 });
/** One snapshot: a package's title is its highest release's, the same on each of its entries. */
const selectionsArb = fc.record({
  titles: fc.record({
    'dlc:daoyuan.pack': fc.constantFrom('Pack', 'Pack II'),
    'dlc:daoyuan.other': fc.constantFrom('Other', '其他'),
    'dlc:daoyuan.third': fc.constant('Third'),
  }),
  entries: fc.uniqueArray(
    fc.record({
      packageId: packageArb,
      entryId: fc.uuid({ version: 7 }),
      revisionId: revisionArb,
      editions: fc.array(revisionArb.map((revisionId) => ({ revisionId })), { maxLength: 3 }),
    }),
    { maxLength: 12, selector: ({ packageId, entryId }) => `${packageId}/${entryId}` },
  ),
  builtin: fc.uniqueArray(
    fc.record({ datasetId: fc.constantFrom('builtin:cards', 'builtin:lore', 'builtin:rules'), manifestRevision: fc.stringMatching(/^[0-9a-f]{64}$/u) }),
    { maxLength: 3, selector: ({ datasetId }) => datasetId },
  ),
}).map(({ titles, entries, builtin }) => ({
  builtin,
  entries: entries.map((entry) => ({ ...entry, packageTitle: titles[entry.packageId as keyof typeof titles] })),
}));

describe('planWikiPublication', () => {
  it('plans the same publication whatever order a snapshot lists its selections in', () => {
    fc.assert(
      fc.property(
        selectionsArb.chain((selections) => fc.tuple(
          fc.constant(selections),
          fc.shuffledSubarray(selections.entries, { minLength: selections.entries.length }),
          fc.shuffledSubarray(selections.builtin, { minLength: selections.builtin.length }),
        )),
        ([selections, entries, builtin]) => {
          const plan = planWikiPublication(selections);
          const reordered = planWikiPublication({ builtin, entries });
          expect(reordered.fingerprint).toBe(plan.fingerprint);
          expect(reordered.workshop.map(({ datasetId, selection }) => ({ datasetId, selection })))
            .toEqual(plan.workshop.map(({ datasetId, selection }) => ({ datasetId, selection })));
        },
      ),
      { numRuns: 200, seed: 20261220 },
    );
  });

  it('changes the fingerprint and only the edited Dataset\'s selection when one entry selects another revision', () => {
    fc.assert(
      fc.property(
        selectionsArb.filter(({ entries }) => entries.length > 0),
        fc.nat(),
        revisionArb,
        (selections, pick, revisionId) => {
          const index = pick % selections.entries.length;
          const edited = selections.entries[index]!;
          fc.pre(revisionId !== edited.revisionId);
          const before = planWikiPublication(selections);
          const after = planWikiPublication({
            ...selections,
            entries: selections.entries.map((entry, position) => position === index ? { ...entry, revisionId } : entry),
          });
          expect(after.fingerprint).not.toBe(before.fingerprint);
          for (const dataset of after.workshop) {
            const previous = before.workshop.find(({ datasetId }) => datasetId === dataset.datasetId)!;
            expect(dataset.selection === previous.selection).toBe(dataset.packageId !== edited.packageId);
          }
        },
      ),
      { numRuns: 200, seed: 20261221 },
    );
  });
});
