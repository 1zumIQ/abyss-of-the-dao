import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiWorkshopEntryIndexCodec,
} from '@daoyuan/content/wiki-dataset';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  readPublishedWorkshopEntryRevision,
  wikiEntryDocumentRevision,
  WikiPublicationSourceError,
  type WikiPublicationSelections,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry } from './testing/selections';

const builtinManifest = 'b'.repeat(64);

function selections(
  entries: WikiPublicationSelections['entries'],
  builtin: WikiPublicationSelections['builtin'] = [],
): () => Promise<WikiPublicationSelections> {
  return () => Promise.resolve({ builtin, entries });
}

function kinds(keys: readonly string[]): string[] {
  return keys.map((key) => parseWikiDatasetKey(key)?.kind ?? key);
}

describe('publishWikiCatalog', () => {
  it('writes documents, then the manifest, then the catalog, then the pointer', async () => {
    const store = createMemoryWikiDatasetStore();
    const result = await publishWikiCatalog({
      store,
      readSelections: selections([selectedEntry(1), selectedEntry(2)]),
    });

    expect(result).toMatchObject({ status: 'published', writes: 6 });
    expect(kinds(store.writes)).toEqual([
      'entry', 'entry', 'dataset', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const current = await readCurrentWikiCatalog(store);
    expect(current?.revision).toBe(result.catalog);
    // The catalog names the index that gives each Workshop entry its Dataset.
    const index = wikiWorkshopEntryIndexCodec.decodeJson(
      (await store.get(wikiDatasetKeys.resource(current!.catalog.workshopEntries!)))!,
    );
    expect(index.data.datasets).toEqual(Object.fromEntries(
      [selectedEntry(1), selectedEntry(2)].map(({ entryId }) => [`workshop:${entryId}`, 'workshop:mod:author.pack']),
    ));
    expect(current?.catalog.datasets).toMatchObject([
      { datasetId: 'workshop:mod:author.pack', source: 'workshop' },
    ]);
  });

  it('references builtin manifests without reading or copying them', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({
      store,
      readSelections: selections(
        [selectedEntry(1)],
        [{ datasetId: 'builtin:v55', manifestRevision: builtinManifest }],
      ),
    });

    const current = await readCurrentWikiCatalog(store);
    expect(current?.catalog.datasets).toContainEqual({
      datasetId: 'builtin:v55',
      source: 'builtin',
      manifest: builtinManifest,
    });
    expect(store.values.has(wikiDatasetKeys.dataset(builtinManifest))).toBe(false);
  });

  it('finishes without writing when the selections are already published', async () => {
    const store = createMemoryWikiDatasetStore();
    const readSelections = selections([selectedEntry(1)]);
    const first = await publishWikiCatalog({ store, readSelections });
    store.writes.length = 0;

    const second = await publishWikiCatalog({ store, readSelections });

    expect(second).toEqual({
      status: 'unchanged',
      catalog: first.catalog,
      fingerprint: first.fingerprint,
      writes: 0,
    });
    expect(store.writes).toEqual([]);
  });

  it('writes only the changed document of a Dataset and leaves other Datasets alone', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(9, { packageId: 'mod:author.other', packageTitle: 'Other' });
    await publishWikiCatalog({
      store,
      readSelections: selections([selectedEntry(1), selectedEntry(2), other]),
    });
    store.writes.length = 0;

    const edited = selectedEntry(2, {
      revisionId: '0198c0de-2222-7000-8000-000000000002',
      body: 'Corrected',
    });
    await publishWikiCatalog({
      store,
      readSelections: selections([selectedEntry(1), edited, other]),
    });

    expect(kinds(store.writes)).toEqual(['entry', 'dataset', 'resource', 'catalog', wikiDatasetKeys.current]);
  });

  it('drops a Dataset whose entries are no longer selected', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });

    await publishWikiCatalog({ store, readSelections: selections([]) });

    const current = await readCurrentWikiCatalog(store);
    expect(current?.catalog.datasets).toEqual([]);
    expect(current?.catalog.workshopEntries).toBeUndefined();
  });

  it('reports the document revision the catalog publishes for a Workshop entry', async () => {
    const store = createMemoryWikiDatasetStore();
    const entry = selectedEntry(1);
    const identity = { packageId: entry.packageId, entryId: entry.entryId };
    expect(await readPublishedWorkshopEntryRevision(store, identity)).toBeNull();

    await publishWikiCatalog({ store, readSelections: selections([entry]) });

    const published = await readPublishedWorkshopEntryRevision(store, identity);
    expect(published).toBe(wikiEntryDocumentRevision(entry.document));
    expect(store.values.has(wikiDatasetKeys.entry(published!))).toBe(true);
    expect(await readPublishedWorkshopEntryRevision(store, { ...identity, entryId: selectedEntry(2).entryId }))
      .toBeNull();
    expect(wikiEntryDocumentRevision({ schemaVersion: 1, data: {} })).toBeNull();
  });

  it('projects the latest selections when an interrupted run is retried', async () => {
    const store = createMemoryWikiDatasetStore();
    const put = store.put;
    let failPointer = true;
    const flaky = {
      ...store,
      put: (...args: Parameters<typeof put>) => {
        if (args[0] === wikiDatasetKeys.current && failPointer) {
          failPointer = false;
          return Promise.reject(new Error('KV write throttled'));
        }
        return put(...args);
      },
    };
    let current = [selectedEntry(1)];
    const readSelections = () => Promise.resolve({ builtin: [], entries: current });

    await expect(publishWikiCatalog({ store: flaky, readSelections })).rejects.toThrow('throttled');
    expect(await readCurrentWikiCatalog(store)).toBeNull();
    current = [selectedEntry(1), selectedEntry(2)];
    await publishWikiCatalog({ store: flaky, readSelections });

    const published = await readCurrentWikiCatalog(store);
    const manifest = wikiDatasetManifestCodec.safeDecodeJson(
      (await store.get(wikiDatasetKeys.dataset(published?.catalog.datasets[0]?.manifest ?? ''))) ?? '',
    );
    expect(manifest.success && manifest.data.data.entries).toHaveLength(2);
  });

  it('rebuilds an emptied store with the same keys', async () => {
    const store = createMemoryWikiDatasetStore();
    const readSelections = selections([selectedEntry(1), selectedEntry(2)]);
    await publishWikiCatalog({ store, readSelections });
    const keys = [...store.values.keys()].sort();
    store.values.clear();

    await publishWikiCatalog({ store, readSelections });

    expect([...store.values.keys()].sort()).toEqual(keys);
  });

  it('keeps the public catalog when a selected document does not describe its entry', async () => {
    const store = createMemoryWikiDatasetStore();
    const first = await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });
    const foreign = selectedEntry(2, { document: selectedEntry(3).document });

    await expect(publishWikiCatalog({
      store,
      readSelections: selections([selectedEntry(1), foreign]),
    })).rejects.toBeInstanceOf(WikiPublicationSourceError);

    expect((await readCurrentWikiCatalog(store))?.revision).toBe(first.catalog);
  });
});
