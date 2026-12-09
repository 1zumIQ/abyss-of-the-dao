import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { publishWikiCatalog, type WikiSelectedEntry } from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry, selectionReaders } from './testing/selections';

const PACKAGES = [
  { packageId: 'dlc:daoyuan.pack', packageTitle: 'Pack' },
  { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' },
] as const;

/** Up to four entries, each in one of two packages at one of two texts. */
const selectionArb = fc.array(
  fc.option(fc.record({ pack: fc.integer({ min: 0, max: 1 }), text: fc.integer({ min: 0, max: 1 }) }), { nil: null }),
  { minLength: 4, maxLength: 4 },
);
type Selection = readonly ({ pack: number; text: number } | null)[];

function entriesOf(selection: Selection): WikiSelectedEntry[] {
  return selection.flatMap((choice, index) => choice === null ? [] : [selectedEntry(index + 1, {
    ...PACKAGES[choice.pack]!,
    body: `text ${choice.text}`,
    revisionId: `0198c0de-4444-7000-8000-${String(index).padStart(6, '0')}${String(choice.text).padStart(6, '0')}`,
  })]);
}

/** Publishes the selection and returns the entry IDs whose documents it read. */
async function publish(store: MemoryWikiDatasetStore, selection: Selection) {
  const readers = selectionReaders({ builtin: [], entries: entriesOf(selection) });
  const read: string[] = [];
  const result = await publishWikiCatalog({
    store,
    pointer: store.pointer,
    now: () => new Date(Date.UTC(2026, 10, 1)),
    readSelections: readers.readSelections,
    readEntries: async (entries) => {
      read.push(...entries.map(({ entryId }) => entryId));
      return readers.readEntries(entries);
    },
  });
  return { result, read };
}

describe('publishWikiCatalog', () => {
  it('reads no document and writes nothing when it publishes the selections in service again', async () => {
    await fc.assert(
      fc.asyncProperty(selectionArb, async (selection) => {
        const store = createMemoryWikiDatasetStore();
        await publish(store, selection);
        const keys = [...store.values.keys()].sort();

        const again = await publish(store, selection);
        expect(again.result).toMatchObject({ status: 'unchanged', writes: 0 });
        expect(again.read).toEqual([]);
        expect([...store.values.keys()].sort()).toEqual(keys);
      }),
      { numRuns: 60, seed: 20261233 },
    );
  });

  it('reads documents only of the packages whose selections changed', async () => {
    await fc.assert(
      fc.asyncProperty(selectionArb, selectionArb, async (before, after) => {
        const store = createMemoryWikiDatasetStore();
        await publish(store, before);
        const { read } = await publish(store, after);

        const changed = new Set<string>(PACKAGES.map(({ packageId }) => packageId).filter((packageId) => {
          const listed = (selection: Selection) => entriesOf(selection)
            .filter((entry) => entry.packageId === packageId)
            .map(({ entryId, revisionId }) => `${entryId}@${revisionId}`).sort().join();
          return listed(before) !== listed(after);
        }));
        const readPackages = new Set(entriesOf(after).filter(({ entryId }) => read.includes(entryId)).map(({ packageId }) => packageId));
        expect([...readPackages].filter((packageId) => !changed.has(packageId))).toEqual([]);
      }),
      { numRuns: 60, seed: 20261234 },
    );
  });
});
