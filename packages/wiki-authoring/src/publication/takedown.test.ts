import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiDatasetEntryDocuments,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
} from '@daoyuan/content/wiki-dataset';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  takeDownWikiEntry,
  WikiTakedownRefusedError,
  readWikiEntryRevisionDocument,
  type WikiSelectedEntry,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEdition, selectedEntry, selectionReaders } from './testing/selections';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageId = 'dlc:daoyuan.pack';
/** The entry taken down, and one that stays published throughout. */
const taken = selectedEntry(1, { body: 'taken body', summary: 'taken summary' });
const kept = selectedEntry(2, { body: 'kept body', summary: 'kept summary' });
const entry = { packageId, entryId: taken.entryId };

let day = 0;
/** Publishes these entries as the next day's catalog and returns its key. */
async function publish(store: MemoryWikiDatasetStore, entries: readonly WikiSelectedEntry[]): Promise<string> {
  day += 1;
  const { catalog } = await publishWikiCatalog({
    store,
    pointer: store.pointer,
    now: () => new Date(Date.UTC(2026, 10, day)),
    ...selectionReaders({ builtin: [], entries }),
  });
  return wikiDatasetKeys.catalog(catalog);
}

/** Every key the catalog in service reaches. */
async function currentKeys(store: MemoryWikiDatasetStore): Promise<string[]> {
  const { revision, catalog } = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!;
  const keys = [wikiDatasetKeys.current, wikiDatasetKeys.catalog(revision)];
  for (const { manifest } of catalog.datasets) {
    keys.push(wikiDatasetKeys.dataset(manifest));
    const { entries } = wikiDatasetManifestCodec.decodeJson(store.values.get(wikiDatasetKeys.dataset(manifest))!.value).data;
    keys.push(...entries.flatMap(wikiDatasetEntryDocuments).map(wikiDatasetKeys.entry));
  }
  const search = catalog.workshopSearch;
  keys.push(
    ...[catalog.workshopEntries, catalog.workshopCharacters, catalog.workshopLore, search?.manifest]
      .concat(catalog.datasets.map(({ projection }) => projection))
      .flatMap((resource) => resource === undefined ? [] : [wikiDatasetKeys.resource(resource)]),
    ...(search?.artifacts ?? []).map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
  );
  return keys;
}

/** The stored values that still name the entry: its ID is in every document, manifest, index and search document of it. */
function valuesNamingEntry(store: MemoryWikiDatasetStore): string[] {
  return [...store.values].filter(([, { value }]) => value.includes(taken.entryId)).map(([key]) => key);
}

describe('takeDownWikiEntry', () => {
  it('deletes every retained key that holds the entry and keeps what other catalogs reach', async () => {
    const store = createMemoryWikiDatasetStore();
    const before = await publish(store, [kept]);
    const listing = await publish(store, [taken, kept]);
    const edited = await publish(store, [
      selectedEntry(1, { body: 'taken body, edited', revisionId: '0198c0de-1111-7000-8000-0000000000e1' }),
      kept,
    ]);
    await publish(store, [kept]);
    expect(valuesNamingEntry(store).length).toBeGreaterThan(0);

    const result = await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }));

    expect(result).toMatchObject({ status: 'taken_down', catalogs: 2, remaining: 0 });
    expect(result.deleted).toBeGreaterThan(2);
    expect(valuesNamingEntry(store)).toEqual([]);
    expect(store.values.has(listing)).toBe(false);
    expect(store.values.has(edited)).toBe(false);
    // The catalog in service is the one published before the entry existed: it and all it reaches stay.
    expect(wikiDatasetKeys.catalog((await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.revision)).toBe(before);
    expect((await currentKeys(store)).filter((key) => !store.values.has(key))).toEqual([]);

    // Nothing is left to take down.
    expect(await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }))).toEqual({ status: 'taken_down', catalogs: 0, deleted: 0, remaining: 0 });
  });

  it('keeps another package\'s projection that the catalog in service also names', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(3, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publish(store, [kept, other]);
    await publish(store, [taken, kept, other]);
    await publish(store, [kept, other]);

    await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }));

    expect(valuesNamingEntry(store)).toEqual([]);
    expect((await currentKeys(store)).filter((key) => !store.values.has(key))).toEqual([]);
  });

  it('deletes the editions of the entry with it', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, [{ ...taken, editions: [selectedEdition(1, '0.9.0', 'earlier taken body')] }, kept]);
    await publish(store, [kept]);
    expect([...store.values.values()].some(({ value }) => value.includes('earlier taken body'))).toBe(true);

    await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }));

    expect(valuesNamingEntry(store)).toEqual([]);
  });

  it('refuses, deleting nothing, while the catalog in service lists the entry', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, [taken]);
    await publish(store, [taken, kept]);
    const keys = [...store.values.keys()];

    await expect(runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }))).rejects.toBeInstanceOf(WikiTakedownRefusedError);

    expect([...store.values.keys()]).toEqual(keys);
  });

  it('finishes over several runs when one run may not delete everything', async () => {
    const store = createMemoryWikiDatasetStore();
    const listing = await publish(store, [taken, kept]);
    await publish(store, [kept]);

    // The first run stops after the entry's document and the manifest that listed it.
    const first = await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry, maxDeletes: 2 }));
    expect(first).toMatchObject({ status: 'taken_down', catalogs: 1, deleted: 2 });
    expect(first.remaining).toBeGreaterThan(0);
    expect(store.values.has(listing)).toBe(true);

    // The catalog that remains names a manifest that is gone: it is still found and removed.
    const second = await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }));
    expect(second).toMatchObject({ status: 'taken_down', catalogs: 1, remaining: 0 });
    expect(store.values.has(listing)).toBe(false);
    expect(valuesNamingEntry(store)).toEqual([]);
    expect((await currentKeys(store)).filter((key) => !store.values.has(key))).toEqual([]);
  });

  it('finishes on a re-run after a document delete fails', async () => {
    const store = createMemoryWikiDatasetStore();
    const listing = await publish(store, [taken, kept]);
    await publish(store, [kept]);
    const document = wikiDatasetKeys.entry(readWikiEntryRevisionDocument(taken.document)!.revision);
    expect(store.values.has(document)).toBe(true);
    let failNextDocument = true;
    const failing: MemoryWikiDatasetStore = {
      ...store,
      delete: (key) => {
        if (!failNextDocument || parseWikiDatasetKey(key)?.kind !== 'entry') return store.delete(key);
        failNextDocument = false;
        return Promise.reject(new Error('The Wiki is unavailable'));
      },
    };

    await expect(runPromise(takeDownWikiEntry({ store: failing, pointer: store.pointer, entry }))).rejects.toThrow('unavailable');
    expect(store.values.has(listing)).toBe(true);

    expect(await runPromise(takeDownWikiEntry({ store: failing, pointer: store.pointer, entry })))
      .toMatchObject({ status: 'taken_down', catalogs: 1, remaining: 0 });
    expect(store.values.has(listing)).toBe(false);
    expect(store.values.has(document)).toBe(false);
    expect(valuesNamingEntry(store)).toEqual([]);
  });

  it('leaves another package with the same history alone', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(3, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publish(store, [taken, other]);
    await publish(store, [other]);

    await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry: { packageId: 'dlc:daoyuan.other', entryId: taken.entryId } }));

    // The entry belongs to another package's Dataset: no catalog lists it there.
    expect(valuesNamingEntry(store).length).toBeGreaterThan(0);
  });

  it('fails without deleting when a retained catalog cannot be read', async () => {
    const store = createMemoryWikiDatasetStore();
    await publish(store, [taken, kept]);
    await publish(store, [kept]);
    const unreadable = wikiDatasetKeys.catalog('c'.repeat(64));
    await store.put(unreadable, '{}', { metadata: { writtenAt: new Date(0).toISOString() } });
    const keys = [...store.values.keys()].sort();

    await expect(runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }))).rejects.toThrow(`Wiki takedown cannot read ${unreadable}`);

    expect([...store.values.keys()].sort()).toEqual(keys);
  });

  it('deletes nothing while no catalog is published', async () => {
    const store = createMemoryWikiDatasetStore();
    const uploaded = wikiDatasetKeys.catalog('c'.repeat(64));
    await store.put(uploaded, '{}', { metadata: { writtenAt: new Date(0).toISOString() } });

    expect(await runPromise(takeDownWikiEntry({ store, pointer: store.pointer, entry }))).toEqual({ status: 'no_catalog', catalogs: 0, deleted: 0, remaining: 0 });
    expect(store.values.has(uploaded)).toBe(true);
  });
});
