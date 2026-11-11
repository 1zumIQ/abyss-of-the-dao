import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiWorkshopEntryIndexCodec,
} from '@daoyuan/content/wiki-dataset';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { CATALOG_SEARCH_LIMITS } from '@daoyuan/search/contracts';

import {
  isWorkshopPackagePublished,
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

/** The manifest of the one Workshop Dataset the current catalog lists. */
async function currentManifest(store: ReturnType<typeof createMemoryWikiDatasetStore>) {
  const current = await readCurrentWikiCatalog(store);
  return wikiDatasetManifestCodec.decodeJson(
    (await store.get(wikiDatasetKeys.dataset(current!.catalog.datasets[0]!.manifest)))!,
  ).data;
}

describe('publishWikiCatalog', () => {
  it('writes documents, then the manifest, then the catalog, then the pointer', async () => {
    const store = createMemoryWikiDatasetStore();
    const result = await publishWikiCatalog({
      store,
      readSelections: selections([selectedEntry(1), selectedEntry(2)]),
    });

    expect(result).toMatchObject({ status: 'published', writes: 11, withoutSearch: [] });
    // Two scopes, each an index and a document set, then the search manifest.
    expect(kinds(store.writes)).toEqual([
      'entry', 'entry', 'search', 'search', 'search', 'search', 'resource',
      'dataset', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const current = await readCurrentWikiCatalog(store);
    expect(current?.revision).toBe(result.catalog);
    // The catalog names the index that gives each Workshop entry its Dataset.
    const index = wikiWorkshopEntryIndexCodec.decodeJson(
      (await store.get(wikiDatasetKeys.resource(current!.catalog.workshopEntries!)))!,
    );
    expect(index.data.datasets).toEqual(Object.fromEntries(
      [selectedEntry(1), selectedEntry(2)].map(({ entryId }) => [`workshop:${entryId}`, 'workshop:dlc:daoyuan.pack']),
    ));
    expect(current?.catalog.datasets).toMatchObject([
      { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop' },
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
      withoutSearch: [],
    });
    expect(store.writes).toEqual([]);
  });

  it('writes only the changed document of a Dataset and leaves other Datasets alone', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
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

    // The edited Dataset's Lore index is rebuilt; its empty character index and the other Dataset are not written.
    expect(kinds(store.writes)).toEqual([
      'entry', 'search', 'search', 'resource', 'dataset', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
  });

  it('publishes a search manifest that binds the Dataset and its artifacts', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });

    const manifest = await currentManifest(store);
    const [reference] = manifest.resources;
    expect(reference?.name).toBe('search-manifest');
    const search = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(
      (await store.get(wikiDatasetKeys.resource(reference!.resource)))!,
    ));
    if (!search.success) throw search.error;
    expect(search.data.data.sourceVersion).toBe('workshop:dlc:daoyuan.pack');
    expect(search.data.data.scopes.lore?.documentCount).toBe(1);
    expect(manifest.search.map(({ scope, kind }) => `${scope}:${kind}`)).toEqual([
      'characters:documents', 'characters:orama', 'lore:documents', 'lore:orama',
    ]);
    for (const { scope, kind, resource } of manifest.search) {
      expect(store.values.has(wikiDatasetKeys.search(resource, scope))).toBe(true);
      expect(`sha256:${resource}`)
        .toBe(search.data.data.scopes[scope]?.artifacts[kind === 'orama' ? 'orama' : 'legacy'].sha256);
    }
  });

  it('builds the index of a Dataset that was published without one', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });
    const published = await currentManifest(store);
    // The same entries, as a publication before search resources wrote them.
    const bare = wikiDatasetManifestCodec.encodeJson({ ...published, resources: [], search: [] });
    const bareRevision = 'e'.repeat(64);
    const metadata = { writtenAt: new Date(0).toISOString() };
    await store.put(wikiDatasetKeys.dataset(bareRevision), bare, { metadata });
    const catalog = 'f'.repeat(64);
    await store.put(wikiDatasetKeys.catalog(catalog), wikiCatalogCodec.encodeJson({
      fingerprint: '0'.repeat(64),
      datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: bareRevision }],
    }), { metadata });
    await store.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog }), { metadata });

    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });

    expect(await currentManifest(store)).toEqual(published);
  });

  it('lists a character\'s facets and extras in its summary, and neither when it has none', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({
      store,
      readSelections: selections([
        selectedEntry(1, { character: { facets: { world: '玄天界', realmTier: '金丹期' }, extras: { 灵根: '木' } } }),
        selectedEntry(2, { character: { facets: {} } }),
        selectedEntry(3),
      ]),
    });

    const [described, bare, lore] = (await currentManifest(store)).entries;
    expect(described).toMatchObject({
      kind: 'character',
      facets: { world: '玄天界', realmTier: '金丹期' },
      extras: { 灵根: '木' },
    });
    expect(bare?.kind).toBe('character');
    for (const summary of [bare, lore]) {
      expect(summary).not.toHaveProperty('facets');
      expect(summary).not.toHaveProperty('extras');
    }
  });

  it('projects again a Dataset an earlier build published in another shape', async () => {
    const store = createMemoryWikiDatasetStore();
    const readSelections = selections([selectedEntry(1, { character: { facets: { gender: '女' } } })]);
    await publishWikiCatalog({ store, readSelections });
    const published = await currentManifest(store);
    // The same selections, as a build before summaries carried facets published them.
    const earlier = wikiDatasetManifestCodec.encodeJson({
      ...published,
      entries: published.entries.map(({ facets: _facets, ...summary }) => summary),
    });
    const earlierRevision = 'e'.repeat(64);
    const metadata = { writtenAt: new Date(0).toISOString() };
    await store.put(wikiDatasetKeys.dataset(earlierRevision), earlier, { metadata });
    const catalog = 'f'.repeat(64);
    await store.put(wikiDatasetKeys.catalog(catalog), wikiCatalogCodec.encodeJson({
      fingerprint: '0'.repeat(64),
      datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: earlierRevision }],
    }), { metadata });
    await store.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog }), { metadata });

    await publishWikiCatalog({ store, readSelections });

    expect(await currentManifest(store)).toEqual(published);
  });

  it('publishes a Dataset too large for an index without search, and the others with it', async () => {
    const store = createMemoryWikiDatasetStore();
    const large = selectedEntry(1, { body: '道'.repeat(CATALOG_SEARCH_LIMITS.legacyBytes / 3 + 1) });
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });

    const result = await publishWikiCatalog({ store, readSelections: selections([large, other]) });

    expect(result.withoutSearch).toEqual(['workshop:dlc:daoyuan.pack']);
    const current = await readCurrentWikiCatalog(store);
    const manifests = await Promise.all(current!.catalog.datasets.map(async ({ manifest }) => (
      wikiDatasetManifestCodec.decodeJson((await store.get(wikiDatasetKeys.dataset(manifest)))!).data
    )));
    expect(manifests.map(({ datasetId, entries, search }) => [datasetId, entries.length, search.length])).toEqual([
      ['workshop:dlc:daoyuan.other', 1, 4],
      ['workshop:dlc:daoyuan.pack', 1, 0],
    ]);
  });

  it('drops a Dataset whose entries are no longer selected', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });

    await publishWikiCatalog({ store, readSelections: selections([]) });

    const current = await readCurrentWikiCatalog(store);
    expect(current?.catalog.datasets).toEqual([]);
    expect(current?.catalog.workshopEntries).toBeUndefined();
  });

  it('reports whether the catalog lists a package', async () => {
    const store = createMemoryWikiDatasetStore();
    expect(await isWorkshopPackagePublished(store, 'dlc:daoyuan.pack')).toBe(false);

    await publishWikiCatalog({ store, readSelections: selections([selectedEntry(1)]) });

    expect(await isWorkshopPackagePublished(store, 'dlc:daoyuan.pack')).toBe(true);
    expect(await isWorkshopPackagePublished(store, 'dlc:daoyuan.other')).toBe(false);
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
