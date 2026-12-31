import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { wikiDatasetKeys, wikiDatasetManifestCodec, type WikiCatalog } from '@daoyuan/content/wiki-dataset';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  retainWikiDatasets,
  readWikiEntryRevisionDocument,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEdition, selectedEntry, selectionReaders } from './testing/selections';
import { runPromise } from '@daoyuan/effect-kit/run';

const DAY = 24 * 60 * 60 * 1_000;
const start = Date.parse('2026-11-01T00:00:00.000Z');
const at = (days: number) => () => new Date(start + days * DAY);

/** Publishes one Lore entry per text, as its body and its summary, so its search document changes with it. */
function publish(store: MemoryWikiDatasetStore, days: number, texts: readonly string[]) {
  return publishWikiCatalog({
    store,
    pointer: store.pointer,
    now: at(days),
    ...selectionReaders({
      builtin: [],
      entries: texts.map((text, index) => selectedEntry(index + 1, {
        body: text,
        summary: text,
        revisionId: `0198c0de-3333-7000-8000-${String(days).padStart(6, '0')}${String(index).padStart(6, '0')}`,
      })),
    }),
  });
}

/** The keys of a catalog's Workshop indexes, search and Dataset projections, as its fields name them. */
function workshopKeys(catalog: WikiCatalog): string[] {
  const search = catalog.workshopSearch;
  return [
    ...[catalog.workshopEntries, catalog.workshopCharacters, catalog.workshopLore, catalog.workshopCitations, search?.manifest]
      .concat(catalog.datasets.map(({ projection }) => projection))
      .filter((revision) => revision !== undefined)
      .map(wikiDatasetKeys.resource),
    ...(search?.artifacts ?? []).map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  ];
}

async function currentWorkshopKeys(store: MemoryWikiDatasetStore): Promise<string[]> {
  return workshopKeys((await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog);
}

describe('retainWikiDatasets', () => {
  it('deletes nothing while no catalog is published', async () => {
    const store = createMemoryWikiDatasetStore();
    const uploaded = wikiDatasetKeys.dataset('c'.repeat(64));
    await store.put(uploaded, '{}', { metadata: { writtenAt: at(0)().toISOString() } });

    expect(await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(30) })))
      .toEqual({ status: 'no_catalog', scanned: 0, deleted: 0, remaining: 0 });
    expect(store.values.has(uploaded)).toBe(true);
  });

  it('keeps a superseded catalog and its resources for the whole window', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['old']);
    const first = [...store.values.keys()];
    // The first catalog served for 20 days, then was replaced.
    await publish(store, 20, ['new']);
    // The second catalog names the same indexes, which list no summary, and
    // the same index and document set of the empty character scope.
    const shared = new Set([wikiDatasetKeys.current, ...await currentWorkshopKeys(store)]);
    const superseded = first.filter((key) => !shared.has(key));
    // The entry, the manifest, the Dataset projection, the Lore search scope's
    // two artifacts, the search manifest and the catalog.
    expect(superseded).toHaveLength(7);
    expect(superseded.filter((key) => key.startsWith('wiki:search:'))).toHaveLength(2);

    const early = await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(26) }));
    expect(early).toMatchObject({ status: 'retained', deleted: 0 });
    expect(superseded.every((key) => store.values.has(key))).toBe(true);

    const late = await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(28) }));
    expect(late).toMatchObject({ deleted: superseded.length, remaining: 0 });
    expect(superseded.some((key) => store.values.has(key))).toBe(false);
    expect([...shared].every((key) => store.values.has(key))).toBe(true);
  });

  it('deletes the Workshop indexes and search of a superseded catalog once nothing names them', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['only']);
    const workshop = await currentWorkshopKeys(store);
    // The entry, character, Lore and citation indexes, the search manifest,
    // four search artifacts and the Dataset projection.
    expect(workshop).toHaveLength(10);
    await publishWikiCatalog({
      store,
      pointer: store.pointer, now: at(20), ...selectionReaders({ builtin: [], entries: [] }),
    });

    await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(26) }));
    expect(workshop.every((key) => store.values.has(key))).toBe(true);
    await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(28) }));
    expect(workshop.some((key) => store.values.has(key))).toBe(false);
  });

  it('keeps everything the current catalog reaches, however old', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['kept', 'changes']);
    await publish(store, 1, ['kept', 'changed']);
    const before = new Set(store.values.keys());

    await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(400) }));

    // Only the first catalog, its manifest, its Dataset projection, the replaced
    // document and the Lore search built from it (search manifest, index and
    // document set) left.
    expect([...before].filter((key) => !store.values.has(key))).toHaveLength(7);
    expect((await currentWorkshopKeys(store)).every((key) => store.values.has(key))).toBe(true);
    const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
    const manifest = wikiDatasetManifestCodec.safeDecodeJson(
      (await store.get(wikiDatasetKeys.dataset(current?.catalog.datasets[0]?.manifest ?? ''))) ?? '',
    );
    const documents = manifest.success ? manifest.data.data.entries : [];
    expect(documents).toHaveLength(2);
    expect(documents.every(({ document }) => store.values.has(wikiDatasetKeys.entry(document))))
      .toBe(true);
  });

  it('keeps the Dataset projection the current catalog names, however old', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' };
    const publishBoth = (days: number, otherSummary: string) => publishWikiCatalog({
      store,
      pointer: store.pointer,
      now: at(days),
      ...selectionReaders({
        builtin: [],
        entries: [
          selectedEntry(1),
          selectedEntry(9, { ...other, summary: otherSummary, revisionId: `0198c0de-3333-7000-8000-${String(days).padStart(12, '0')}` }),
        ],
      }),
    });
    const projectionOf = async (datasetId: string) => {
      const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
      return wikiDatasetKeys.resource(current!.catalog.datasets.find((dataset) => dataset.datasetId === datasetId)!.projection!);
    };
    await publishBoth(0, 'first');
    const [kept, replaced] = await Promise.all(['workshop:dlc:daoyuan.pack', 'workshop:dlc:daoyuan.other'].map(projectionOf));
    await publishBoth(1, 'second');

    await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(400) }));

    expect(await projectionOf('workshop:dlc:daoyuan.pack')).toBe(kept);
    expect(store.values.has(kept!)).toBe(true);
    expect(store.values.has(replaced!)).toBe(false);
  });

  it('keeps the editions the current catalog lists, however old', async () => {
    const store = createMemoryWikiDatasetStore();
    const edition = selectedEdition(1, '0.9.0', 'As of 0.9.0');
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      now: at(0),
      ...selectionReaders({ builtin: [], entries: [selectedEntry(1, { editions: [edition] })] }),
    });

    await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(400) }));

    expect(store.values.has(wikiDatasetKeys.entry(readWikiEntryRevisionDocument(edition.document)!.revision))).toBe(true);
  });

  it('keeps the named resources and search artifacts of a selected builtin manifest', async () => {
    const store = createMemoryWikiDatasetStore();
    const metadata = { writtenAt: at(0)().toISOString() };
    const revision = (fill: string) => fill.repeat(64);
    const named = wikiDatasetKeys.resource(revision('1'));
    const search = wikiDatasetKeys.search(revision('2'), 'lore');
    const entry = wikiDatasetKeys.entry(revision('3'));
    const stale = wikiDatasetKeys.resource(revision('4'));
    for (const key of [named, search, entry, stale]) await store.put(key, '{}', { metadata });
    const manifest = wikiDatasetManifestCodec.encodeJson({
      datasetId: 'builtin:v55',
      presentation: { kind: 'builtin', version: 'v55' },
      entries: [{
        id: 'wiki:0',
        kind: 'lore',
        title: 'Rules',
        aliases: [],
        category: 'rules',
        document: revision('3'),
        source: { kind: 'builtin', version: 'v55', gitRevision: 'b'.repeat(40) },
      }],
      resources: [{ name: 'lore-index', resource: revision('1') }],
      search: [{ scope: 'lore', kind: 'orama', resource: revision('2') }],
    });
    const manifestRevision = createHash('sha256').update(manifest).digest('hex');
    await store.put(wikiDatasetKeys.dataset(manifestRevision), manifest, { metadata });
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      now: at(0),
      ...selectionReaders({
        builtin: [{ datasetId: 'builtin:v55', manifestRevision }],
        entries: [],
      }),
    });

    expect(await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(400) }))).toMatchObject({ deleted: 1 });
    expect([named, search, entry, wikiDatasetKeys.dataset(manifestRevision)]
      .every((key) => store.values.has(key))).toBe(true);
    expect(store.values.has(stale)).toBe(false);
  });

  it('keeps resources uploaded ahead of their selection and keys without a write time', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['a']);
    const uploaded = wikiDatasetKeys.dataset('c'.repeat(64));
    const unstamped = wikiDatasetKeys.entry('d'.repeat(64));
    const foreign = 'wiki:notes';
    await store.put(uploaded, '{}', { metadata: { writtenAt: at(9)().toISOString() } });
    store.values.set(unstamped, { value: '{}', metadata: undefined });
    await store.put(foreign, '{}', { metadata: { writtenAt: at(0)().toISOString() } });

    expect(await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(10) }))).toMatchObject({ deleted: 0 });
    expect(await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(17) }))).toMatchObject({ deleted: 1 });
    expect(store.values.has(uploaded)).toBe(false);
    expect(store.values.has(unstamped)).toBe(true);
    expect(store.values.has(foreign)).toBe(true);
  });

  it('limits one run and reports what remains', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['a', 'b', 'c']);
    await publish(store, 1, ['d', 'e', 'f']);

    const first = await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(30), maxDeletes: 2 }));
    expect(first).toMatchObject({ deleted: 2, remaining: 7 });
    const second = await runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(30) }));
    expect(second).toMatchObject({ deleted: 7, remaining: 0 });
  });

  it('deletes expired keys concurrently, at most eight at a time', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['a', 'b', 'c']);
    await publish(store, 1, ['d', 'e', 'f']);
    let inFlight = 0;
    let maxInFlight = 0;
    const counted: MemoryWikiDatasetStore = {
      ...store,
      delete: async (key) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        await store.delete(key);
        inFlight -= 1;
      },
    };

    // Three entries, the manifest, the Dataset projection, the Lore search
    // index and document set, the search manifest and the catalog.
    expect(await runPromise(retainWikiDatasets({ store: counted, pointer: store.pointer, now: at(30) })))
      .toMatchObject({ deleted: 9 });
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(8);
  });

  it('refuses to delete when a retained catalog cannot be read', async () => {
    const store = createMemoryWikiDatasetStore();
    const { catalog } = await publish(store, 0, ['a']);
    await publish(store, 1, ['b']);
    const size = store.values.size;
    store.values.set(wikiDatasetKeys.catalog(catalog), { value: 'corrupt', metadata: undefined });

    await expect(runPromise(retainWikiDatasets({ store, pointer: store.pointer, now: at(30) }))).rejects.toMatchObject({ reason: 'undecodable' });
    expect(store.values.size).toBe(size);
  });
});
