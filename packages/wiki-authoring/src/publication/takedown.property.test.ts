import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  wikiCatalogCodec,
  wikiDatasetEntryDocuments,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
} from '@daoyuan/content/wiki-dataset';

import {
  publishWikiCatalog,
  takeDownWikiEntry,
  type WikiSelectedEntry,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry, selectionReaders } from './testing/selections';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageId = 'dlc:daoyuan.pack';
const kept = selectedEntry(2, { body: 'kept body', summary: 'kept summary' });
const other = selectedEntry(3, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
/** Distinct editorial versions of the entry taken down. */
const takenVersions = [0, 1, 2].map((version) => selectedEntry(1, {
  body: `taken body ${version}`,
  summary: `taken summary ${version}`,
  revisionId: `0198c0de-1111-7000-8000-00000000e${version}01`,
}));
const takenId = takenVersions[0]!.entryId;
const entry = { packageId, entryId: takenId };

/** Every key a stored catalog reaches. */
function reachedKeys(store: MemoryWikiDatasetStore, catalogKey: string): string[] {
  const catalog = wikiCatalogCodec.decodeJson(store.values.get(catalogKey)!.value).data;
  const keys = [catalogKey];
  for (const { manifest } of catalog.datasets) {
    const manifestKey = wikiDatasetKeys.dataset(manifest);
    keys.push(manifestKey);
    const { entries } = wikiDatasetManifestCodec.decodeJson(store.values.get(manifestKey)!.value).data;
    keys.push(...entries.flatMap(wikiDatasetEntryDocuments).map(wikiDatasetKeys.entry));
  }
  const search = catalog.workshopSearch;
  keys.push(
    ...[catalog.workshopEntries, catalog.workshopCharacters, catalog.workshopLore, catalog.workshopCitations, search?.manifest]
      .concat(catalog.datasets.map(({ projection }) => projection))
      .flatMap((resource) => resource === undefined ? [] : [wikiDatasetKeys.resource(resource)]),
    ...(search?.artifacts ?? []).map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  );
  return keys;
}

/** A publication: which version of the taken entry it lists, if any, and which other entries. */
const publicationArb = fc.record({
  taken: fc.option(fc.integer({ min: 0, max: takenVersions.length - 1 }), { nil: null }),
  kept: fc.boolean(),
  other: fc.boolean(),
});
/** Histories end with a catalog in service that no longer lists the entry. */
const historyArb = fc.tuple(
  fc.array(publicationArb, { minLength: 1, maxLength: 3 }),
  publicationArb.map((last) => ({ ...last, taken: null, kept: true })),
).map(([earlier, last]) => [...earlier, last]);
/** Which store deletes fail, by call order, while the Wiki is unavailable. */
const failuresArb = fc.array(fc.integer({ min: 0, max: 3 }).map((roll) => roll === 0), { maxLength: 60 });

describe('takeDownWikiEntry', () => {
  it('finishes after any failed or limited runs, leaving nothing of the entry and everything another catalog reaches', async () => {
    await fc.assert(
      fc.asyncProperty(
        historyArb,
        failuresArb,
        fc.integer({ min: 1, max: 3 }),
        fc.option(fc.integer({ min: 1, max: 6 }), { nil: undefined }),
        async (history, failures, faultyRuns, maxDeletes) => {
          const store = createMemoryWikiDatasetStore();
          const unrelated: string[] = [];
          for (const [day, publication] of history.entries()) {
            const entries: WikiSelectedEntry[] = [
              ...(publication.taken === null ? [] : [takenVersions[publication.taken]!]),
              ...(publication.kept ? [kept] : []),
              ...(publication.other ? [other] : []),
            ];
            const { catalog } = await publishWikiCatalog({
              store,
              pointer: store.pointer,
              now: () => new Date(Date.UTC(2026, 10, day + 1)),
              ...selectionReaders({ builtin: [], entries }),
            });
            if (publication.taken === null) unrelated.push(wikiDatasetKeys.catalog(catalog));
          }
          const reachedElsewhere = unrelated.flatMap((key) => reachedKeys(store, key));

          let call = 0;
          const unavailable: MemoryWikiDatasetStore = {
            ...store,
            delete: (key) => failures[call++] === true
              ? Promise.reject(new Error('The Wiki is unavailable'))
              : store.delete(key),
          };
          for (let run = 0; run < faultyRuns; run += 1) {
            await runPromise(takeDownWikiEntry({ store: unavailable, pointer: store.pointer, entry, maxDeletes })).catch(() => undefined);
          }
          // Once the store recovers, re-runs finish what the failed runs left.
          let remaining = Number.POSITIVE_INFINITY;
          for (let run = 0; run < 100 && remaining > 0; run += 1) {
            ({ remaining } = await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry, maxDeletes })));
          }

          expect(remaining).toBe(0);
          expect([...store.values].filter(([, { value }]) => value.includes(takenId)).map(([key]) => key)).toEqual([]);
          expect(reachedElsewhere.filter((key) => !store.values.has(key))).toEqual([]);
        },
      ),
      { numRuns: 60, seed: 20261218 },
    );
  });
});
