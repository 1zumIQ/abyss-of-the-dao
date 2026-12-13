import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  wikiCatalogCodec,
  wikiDatasetEntryDocuments,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
} from '@daoyuan/content/wiki-dataset';

import { publishWikiCatalog, retainWikiDatasets } from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry, selectionReaders } from './testing/selections';
import { runPromise } from '@daoyuan/effect-kit/run';

const DAY = 24 * 60 * 60 * 1_000;
/** The shipped window: a week. */
const RETENTION_MS = 7 * DAY;
const start = Date.parse('2026-11-01T00:00:00.000Z');

/** One publication: days after the last one, and which of three entries it lists at which of two texts. */
const publicationArb = fc.record({
  gapDays: fc.integer({ min: 1, max: 10 }),
  entries: fc.array(fc.option(fc.integer({ min: 0, max: 1 }), { nil: null }), { minLength: 3, maxLength: 3 }),
});
const historyArb = fc.array(publicationArb, { minLength: 1, maxLength: 5 });
type Publication = Readonly<{ gapDays: number; entries: readonly (number | null)[] }>;

async function replay(history: readonly Publication[]) {
  const store = createMemoryWikiDatasetStore();
  /** Each publication's catalog and when it went into service. */
  const served: { catalog: string; at: number }[] = [];
  let day = 0;
  for (const { gapDays, entries } of history) {
    day += gapDays;
    const now = start + day * DAY;
    const { catalog } = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      now: () => new Date(now),
      ...selectionReaders({
        builtin: [],
        entries: entries.flatMap((text, index) => text === null ? [] : [selectedEntry(index + 1, {
          body: `text ${text}`,
          summary: `text ${text}`,
          revisionId: `0198c0de-3333-7000-8000-${String(index).padStart(6, '0')}${String(text).padStart(6, '0')}`,
        })]),
      }),
    });
    served.push({ catalog: wikiDatasetKeys.catalog(catalog), at: now });
  }
  // A key uploaded without write-time metadata, which the store's own puts always write.
  store.values.set(wikiDatasetKeys.dataset('c'.repeat(64)), { value: '{}', metadata: undefined });
  return { store, served, lastDay: day };
}

/**
 * The catalogs a browser may still be pinned to: each one in service at the
 * cutoff or later, from the publication log rather than the store's metadata.
 */
function catalogsServedSince(served: readonly { catalog: string; at: number }[], cutoff: number): string[] {
  return served.flatMap(({ catalog }, index) => {
    const successor = served.slice(index + 1).find((later) => later.catalog !== catalog);
    return successor === undefined || successor.at >= cutoff ? [catalog] : [];
  });
}

/** Every key a stored catalog reaches. */
function reachedKeys(store: MemoryWikiDatasetStore, catalogKey: string): string[] {
  const catalog = wikiCatalogCodec.decodeJson(store.values.get(catalogKey)!.value).data;
  const search = catalog.workshopSearch;
  return [
    catalogKey,
    ...catalog.datasets.flatMap(({ manifest }) => {
      const key = wikiDatasetKeys.dataset(manifest);
      const { entries } = wikiDatasetManifestCodec.decodeJson(store.values.get(key)!.value).data;
      return [key, ...entries.flatMap(wikiDatasetEntryDocuments).map(wikiDatasetKeys.entry)];
    }),
    ...[catalog.workshopEntries, catalog.workshopCharacters, catalog.workshopLore, catalog.workshopCitations, search?.manifest]
      .concat(catalog.datasets.map(({ projection }) => projection))
      .flatMap((resource) => resource === undefined ? [] : [wikiDatasetKeys.resource(resource)]),
    ...(search?.artifacts ?? []).map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  ];
}

function writtenAt(metadata: unknown): number | null {
  const value = (metadata as { writtenAt?: unknown } | undefined)?.writtenAt;
  return typeof value === 'string' ? Date.parse(value) : null;
}

describe('retainWikiDatasets', () => {
  it('keeps what any catalog served inside the window reaches, what was written inside it and what is undated, and limited runs end where one unlimited run does', async () => {
    await fc.assert(
      fc.asyncProperty(
        historyArb,
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 1, max: 4 }),
        async (history, daysLater, maxDeletes) => {
          const once = await replay(history);
          const now = () => new Date(start + (once.lastDay + daysLater) * DAY);
          const cutoff = now().getTime() - RETENTION_MS;
          const protectedKeys = [
            ...catalogsServedSince(once.served, cutoff).flatMap((catalog) => reachedKeys(once.store, catalog)),
            ...[...once.store.values].filter(([, { metadata }]) => {
              const time = writtenAt(metadata);
              return time === null || time >= cutoff;
            }).map(([key]) => key),
          ];

          await runPromise(retainWikiDatasets({ store: once.store, pointer: once.store.pointer, now }));
          expect(protectedKeys.filter((key) => !once.store.values.has(key))).toEqual([]);
          expect(await runPromise(retainWikiDatasets({ store: once.store, pointer: once.store.pointer, now })))
            .toMatchObject({ deleted: 0, remaining: 0 });

          const limited = await replay(history);
          let remaining = Number.POSITIVE_INFINITY;
          for (let run = 0; run < 200 && remaining > 0; run += 1) {
            ({ remaining } = await runPromise(retainWikiDatasets({ store: limited.store, pointer: limited.store.pointer, now, maxDeletes })));
          }
          expect(remaining).toBe(0);
          expect([...limited.store.values.keys()].sort()).toEqual([...once.store.values.keys()].sort());
        },
      ),
      { numRuns: 50, seed: 20261219 },
    );
  });
});
