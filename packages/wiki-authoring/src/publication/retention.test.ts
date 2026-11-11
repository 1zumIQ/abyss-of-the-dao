import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { wikiDatasetKeys, wikiDatasetManifestCodec } from '@daoyuan/content/wiki-dataset';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  retainWikiDatasets,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry } from './testing/selections';

const DAY = 24 * 60 * 60 * 1_000;
const start = Date.parse('2026-11-01T00:00:00.000Z');
const at = (days: number) => () => new Date(start + days * DAY);

function publish(store: MemoryWikiDatasetStore, days: number, bodies: readonly string[]) {
  return publishWikiCatalog({
    store,
    now: at(days),
    readSelections: () => Promise.resolve({
      builtin: [],
      entries: bodies.map((body, index) => selectedEntry(index + 1, {
        body,
        revisionId: `0198c0de-3333-7000-8000-${String(days).padStart(6, '0')}${String(index).padStart(6, '0')}`,
      })),
    }),
  });
}

describe('retainWikiDatasets', () => {
  it('deletes nothing while no catalog is published', async () => {
    const store = createMemoryWikiDatasetStore();
    const uploaded = wikiDatasetKeys.dataset('c'.repeat(64));
    await store.put(uploaded, '{}', { metadata: { writtenAt: at(0)().toISOString() } });

    expect(await retainWikiDatasets({ store, now: at(30) }))
      .toEqual({ status: 'no_catalog', scanned: 0, deleted: 0, remaining: 0 });
    expect(store.values.has(uploaded)).toBe(true);
  });

  it('keeps a superseded catalog and its resources for the whole window', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['old']);
    // The entry index names the same entry in both catalogs, so the second one keeps it.
    const index = wikiDatasetKeys.resource((await readCurrentWikiCatalog(store))!.catalog.workshopEntries!);
    const first = [...store.values.keys()];
    // The first catalog served for 20 days, then was replaced.
    await publish(store, 20, ['new']);
    // The second manifest still names the index of the empty character scope.
    const manifest = wikiDatasetManifestCodec.decodeJson((await store.get(wikiDatasetKeys.dataset(
      (await readCurrentWikiCatalog(store))!.catalog.datasets[0]!.manifest,
    )))!).data;
    const shared = new Set([
      wikiDatasetKeys.current,
      index,
      ...manifest.search.map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
    ]);
    const superseded = first.filter((key) => !shared.has(key));
    expect(superseded).toHaveLength(6);

    const early = await retainWikiDatasets({ store, now: at(26) });
    expect(early).toMatchObject({ status: 'retained', deleted: 0 });
    expect(superseded.every((key) => store.values.has(key))).toBe(true);

    const late = await retainWikiDatasets({ store, now: at(28) });
    expect(late).toMatchObject({ deleted: superseded.length, remaining: 0 });
    expect(superseded.some((key) => store.values.has(key))).toBe(false);
    expect(store.values.has(index)).toBe(true);
  });

  it('deletes the entry index of a superseded catalog once nothing names it', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['only']);
    const index = wikiDatasetKeys.resource((await readCurrentWikiCatalog(store))!.catalog.workshopEntries!);
    await publishWikiCatalog({
      store, now: at(20), readSelections: () => Promise.resolve({ builtin: [], entries: [] }),
    });

    await retainWikiDatasets({ store, now: at(26) });
    expect(store.values.has(index)).toBe(true);
    await retainWikiDatasets({ store, now: at(28) });
    expect(store.values.has(index)).toBe(false);
  });

  it('keeps everything the current catalog reaches, however old', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['kept', 'changes']);
    await publish(store, 1, ['kept', 'changed']);
    const before = new Set(store.values.keys());

    await retainWikiDatasets({ store, now: at(400) });

    // Only the first catalog, its manifest, the replaced document and the
    // Lore index built from it (search manifest, index and document set) left.
    expect([...before].filter((key) => !store.values.has(key))).toHaveLength(6);
    const current = await readCurrentWikiCatalog(store);
    const manifest = wikiDatasetManifestCodec.safeDecodeJson(
      (await store.get(wikiDatasetKeys.dataset(current?.catalog.datasets[0]?.manifest ?? ''))) ?? '',
    );
    const documents = manifest.success ? manifest.data.data.entries : [];
    expect(documents).toHaveLength(2);
    expect(documents.every(({ document }) => store.values.has(wikiDatasetKeys.entry(document))))
      .toBe(true);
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
      now: at(0),
      readSelections: () => Promise.resolve({
        builtin: [{ datasetId: 'builtin:v55', manifestRevision }],
        entries: [],
      }),
    });

    expect(await retainWikiDatasets({ store, now: at(400) })).toMatchObject({ deleted: 1 });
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

    expect(await retainWikiDatasets({ store, now: at(10) })).toMatchObject({ deleted: 0 });
    expect(await retainWikiDatasets({ store, now: at(17) })).toMatchObject({ deleted: 1 });
    expect(store.values.has(uploaded)).toBe(false);
    expect(store.values.has(unstamped)).toBe(true);
    expect(store.values.has(foreign)).toBe(true);
  });

  it('limits one run and reports what remains', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, 0, ['a', 'b', 'c']);
    await publish(store, 1, ['d', 'e', 'f']);

    const first = await retainWikiDatasets({ store, now: at(30), maxDeletes: 2 });
    expect(first).toMatchObject({ deleted: 2, remaining: 6 });
    const second = await retainWikiDatasets({ store, now: at(30) });
    expect(second).toMatchObject({ deleted: 6, remaining: 0 });
  });

  it('refuses to delete when a retained catalog cannot be read', async () => {
    const store = createMemoryWikiDatasetStore();
    const { catalog } = await publish(store, 0, ['a']);
    await publish(store, 1, ['b']);
    const size = store.values.size;
    store.values.set(wikiDatasetKeys.catalog(catalog), { value: 'corrupt', metadata: undefined });

    await expect(retainWikiDatasets({ store, now: at(30) })).rejects.toThrow('cannot read');
    expect(store.values.size).toBe(size);
  });
});
