import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
} from '@daoyuan/content/wiki-dataset';
import { WORKSHOP_SEARCH_SOURCE, workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { WORKSHOP_SEARCH_DOCUMENT_BYTES } from '@daoyuan/content/workshop-search-build';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  readPublishedWorkshopEntryRevision,
  readPublishedWorkshopPackage,
  WikiCatalogPointerConflictError,
  wikiEntryDocumentRevision,
  WikiPublicationSourceError,
  type WikiPublicationSelections,
} from '@daoyuan/wiki-authoring/publication';
import type { WikiPublicationSelectionReaders } from './publish';
import { createMemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEdition, selectedEntry, selectionReaders } from './testing/selections';

const builtinManifest = 'b'.repeat(64);

/** Both selection readers over the same selections, as the Workflow's snapshot reads give them. */
function selections(
  entries: WikiPublicationSelections['entries'],
  builtin: WikiPublicationSelections['builtin'] = [],
): WikiPublicationSelectionReaders {
  return selectionReaders({ builtin, entries });
}

function kinds(keys: readonly string[]): string[] {
  return keys.map((key) => parseWikiDatasetKey(key)?.kind ?? key);
}

const image = {
  url: 'https://images.example/a.webp',
  width: 640,
  height: 960,
  blurDataURL: 'data:image/webp;base64,AA',
  og: { url: 'https://images.example/a.jpg', width: 1200, height: 630 },
  theme: '立绘',
  tags: [],
};

/**
 * Points `wiki:current` at a catalog an earlier build published, listing one
 * Dataset at this manifest beside empty Workshop indexes.
 */
async function publishEarlier(
  store: ReturnType<typeof createMemoryWikiDatasetStore>,
  manifestJson: string,
): Promise<void> {
  const metadata = { writtenAt: new Date(0).toISOString() };
  const manifest = 'e'.repeat(64);
  await store.put(wikiDatasetKeys.dataset(manifest), manifestJson, { metadata });
  const indexes: Record<string, string> = {};
  for (const [field, value] of Object.entries({
    workshopEntries: wikiWorkshopEntryIndexCodec.encode({ datasets: {} }),
    workshopCharacters: wikiWorkshopCharacterIndexCodec.encode({ packages: [], characters: [] }),
    workshopLore: wikiWorkshopLoreIndexCodec.encode({ packages: [], lore: [] }),
  })) {
    const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
    await store.put(wikiDatasetKeys.resource(sha256), canonicalJson, { metadata });
    indexes[field] = sha256;
  }
  const catalog = 'f'.repeat(64);
  await store.put(wikiDatasetKeys.catalog(catalog), wikiCatalogCodec.encodeJson({
    fingerprint: '0'.repeat(64),
    datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest }],
    ...indexes,
  }), { metadata });
  await store.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog }), { metadata });
}

/** The same revision, its document also citing these entries of the test package. */
function citing<Revision extends Readonly<{ document: unknown }>>(revision: Revision, ...cited: string[]): Revision {
  const data = wikiEntryDocumentCodec.decode(revision.document).data;
  return {
    ...revision,
    document: wikiEntryDocumentCodec.encode({
      ...data,
      sources: [
        ...data.sources,
        ...cited.map((entryId) => ({
          kind: 'entry' as const,
          datasetId: 'workshop:dlc:daoyuan.pack',
          id: `workshop:${entryId}`,
          entryKind: 'lore' as const,
        })),
      ],
    }),
  };
}

/** The manifest of the one Workshop Dataset the current catalog lists. */
async function currentManifest(store: ReturnType<typeof createMemoryWikiDatasetStore>) {
  const current = await readCurrentWikiCatalog({ store, pointer: store.pointer });
  return wikiDatasetManifestCodec.decodeJson(
    (await store.get(wikiDatasetKeys.dataset(current!.catalog.datasets[0]!.manifest)))!,
  ).data;
}

describe('publishWikiCatalog', () => {
  it('writes documents, then the manifest, then the catalog, then the pointer', async () => {
    const store = createMemoryWikiDatasetStore();
    const result = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1), selectedEntry(2)]),
    });

    expect(result).toMatchObject({ status: 'published', writes: 14, withoutSearch: false });
    // The entry, character, Lore and citation indexes; then two search scopes,
    // each an index and a document set, then the search manifest.
    expect(kinds(store.writes)).toEqual([
      'entry', 'entry', 'dataset', 'resource', 'resource', 'resource', 'resource',
      'search', 'search', 'search', 'search', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const current = await readCurrentWikiCatalog({ store, pointer: store.pointer });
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
      pointer: store.pointer,
      ...selections(
        [selectedEntry(1)],
        [{ datasetId: 'builtin:v55', manifestRevision: builtinManifest }],
      ),
    });

    const current = await readCurrentWikiCatalog({ store, pointer: store.pointer });
    expect(current?.catalog.datasets).toContainEqual({
      datasetId: 'builtin:v55',
      source: 'builtin',
      manifest: builtinManifest,
    });
    expect(store.values.has(wikiDatasetKeys.dataset(builtinManifest))).toBe(false);
  });

  it('reads no selected document when the fingerprint matches the served catalog', async () => {
    const store = createMemoryWikiDatasetStore();
    const readers = selections([selectedEntry(1)]);
    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    const result = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      readSelections: readers.readSelections,
      readEntries: () => Promise.reject(new Error('documents were read')),
    });
    expect(result).toMatchObject({ status: 'unchanged', writes: 0 });
  });

  it('finishes without writing when the selections are already published', async () => {
    const store = createMemoryWikiDatasetStore();
    const readers = selections([selectedEntry(1)]);
    const first = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });
    store.writes.length = 0;

    const second = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(second).toEqual({
      status: 'unchanged',
      catalog: first.catalog,
      fingerprint: first.fingerprint,
      writes: 0,
      withoutSearch: false,
    });
    expect(store.writes).toEqual([]);
  });

  it('replays the advance when a retried run finds its catalog already served', async () => {
    const store = createMemoryWikiDatasetStore();
    const answerLost = new Error('The Wiki answer was lost');
    let loseAnswer = true;
    const pointer = {
      ...store.pointer,
      advance: async (...args: Parameters<typeof store.pointer.advance>) => {
        await store.pointer.advance(...args);
        if (!loseAnswer) return;
        loseAnswer = false;
        throw answerLost;
      },
    };
    const readers = selections([selectedEntry(1)]);
    await expect(publishWikiCatalog({ store, pointer, ...readers })).rejects.toBe(answerLost);

    const retried = await publishWikiCatalog({ store, pointer, ...readers });

    expect(retried).toMatchObject({ status: 'unchanged', writes: 0 });
    expect(store.pointer.advances).toEqual([
      { from: null, to: retried.catalog },
      { from: retried.catalog, to: retried.catalog },
    ]);
  });

  it('fails a run with nothing new when the Wiki rejects its replayed advance, so the step retries', async () => {
    const store = createMemoryWikiDatasetStore();
    const replayRejected = new Error('The Wiki could not restore the refresh alarm');
    const pointer = {
      ...store.pointer,
      advance: async (...args: Parameters<typeof store.pointer.advance>) => {
        const [from, to] = args;
        if (from === to) throw replayRejected;
        await store.pointer.advance(...args);
      },
    };
    const readers = selections([selectedEntry(1)]);
    await publishWikiCatalog({ store, pointer, ...readers });

    await expect(publishWikiCatalog({ store, pointer, ...readers })).rejects.toBe(replayRejected);
  });

  it('writes only the changed document of a Dataset, builds no search index and leaves other Datasets alone', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1), selectedEntry(2), other]),
    });
    store.writes.length = 0;

    const edited = selectedEntry(2, {
      revisionId: '0198c0de-2222-7000-8000-000000000002',
      body: 'Corrected',
    });
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1), edited, other]),
    });

    // A body is in no index or search document, so only the document and its manifest change.
    expect(kinds(store.writes)).toEqual(['entry', 'dataset', 'catalog', wikiDatasetKeys.current]);
  });

  it.each(['missing', 'wrong digest'])('restores a search manifest (%s) when only the entry body changed', async (damage) => {
    const store = createMemoryWikiDatasetStore();
    const published = { store, pointer: store.pointer };
    await publishWikiCatalog({ ...published, ...selections([selectedEntry(1)]) });
    const before = (await readCurrentWikiCatalog(published))!.catalog.workshopSearch!;
    const key = wikiDatasetKeys.resource(before.manifest);
    const original = (await store.get(key))!;
    if (damage === 'missing') await store.delete(key);
    else await store.put(key, original + '\n', { metadata: { writtenAt: new Date(0).toISOString() } });

    const edited = selectedEntry(1, { revisionId: '0198c0de-2222-7000-8000-000000000001', body: 'Corrected' });
    await publishWikiCatalog({ ...published, ...selections([edited]) });

    const after = (await readCurrentWikiCatalog(published))!.catalog.workshopSearch!;
    expect(await store.get(wikiDatasetKeys.resource(after.manifest))).toBe(original);
  });

  it('builds the scope whose documents changed and references the unchanged one again', async () => {
    const store = createMemoryWikiDatasetStore();
    const character = selectedEntry(5, { character: { facets: {} } });
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1), character]) });
    const before = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog.workshopSearch!;
    store.writes.length = 0;

    const edited = selectedEntry(1, { revisionId: '0198c0de-2222-7000-8000-000000000001', summary: 'A gate.' });
    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...selections([edited, character]) });

    expect(result.withoutSearch).toBe(false);
    // The Lore index and document set, then the search manifest; the indexes list no summary.
    expect(kinds(store.writes)).toEqual([
      'entry', 'dataset', 'search', 'search', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const after = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog.workshopSearch!;
    expect(after.manifest).not.toBe(before.manifest);
    const scope = (search: typeof before, name: string) => search.artifacts.filter((artifact) => artifact.scope === name);
    expect(scope(after, 'characters')).toEqual(scope(before, 'characters'));
    expect(scope(after, 'lore')).not.toEqual(scope(before, 'lore'));
  });

  it('publishes one search of every Workshop entry and leaves it out of the Dataset manifests', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1), other]) });

    const current = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    for (const { manifest } of current.datasets) {
      const data = wikiDatasetManifestCodec.decodeJson((await store.get(wikiDatasetKeys.dataset(manifest)))!).data;
      expect([data.resources, data.search]).toEqual([[], []]);
    }
    const reference = current.workshopSearch!;
    const search = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(
      (await store.get(wikiDatasetKeys.resource(reference.manifest)))!,
    ));
    if (!search.success) throw search.error;
    expect(search.data.data.sourceVersion).toBe(WORKSHOP_SEARCH_SOURCE);
    expect(search.data.data.scopes.lore?.documentCount).toBe(2);
    expect(reference.artifacts.map(({ scope, kind }) => `${scope}:${kind}`)).toEqual([
      'characters:documents', 'characters:orama', 'lore:documents', 'lore:orama',
    ]);
    for (const { scope, kind, resource } of reference.artifacts) {
      expect(store.values.has(wikiDatasetKeys.search(resource, scope))).toBe(true);
      expect(`sha256:${resource}`)
        .toBe(search.data.data.scopes[scope]?.artifacts[kind === 'orama' ? 'orama' : 'legacy'].sha256);
    }
  });

  it('publishes the character and Lore indexes of every Workshop package', async () => {
    const store = createMemoryWikiDatasetStore();
    const described = selectedEntry(1, {
      images: [image],
      character: { facets: { world: '玄天界' }, extras: { 灵根: '木' } },
    });
    const bare = selectedEntry(2, { character: { facets: {} } });
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([described, bare, selectedEntry(3), other]) });

    const current = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    const characters = wikiWorkshopCharacterIndexCodec.decodeJson(
      (await store.get(wikiDatasetKeys.resource(current.workshopCharacters!)))!,
    ).data;
    expect(characters).toEqual({
      packages: [{ packageId: 'dlc:daoyuan.pack', title: 'Pack' }],
      characters: [
        {
          id: `workshop:${described.entryId}`,
          packageId: 'dlc:daoyuan.pack',
          title: 'Entry 1',
          summary: '',
          image,
          facets: { world: '玄天界' },
          extras: { 灵根: '木' },
        },
        { id: `workshop:${bare.entryId}`, packageId: 'dlc:daoyuan.pack', title: 'Entry 2', summary: '' },
      ],
    });
    const lore = wikiWorkshopLoreIndexCodec.decodeJson(
      (await store.get(wikiDatasetKeys.resource(current.workshopLore!)))!,
    ).data;
    expect(lore).toEqual({
      packages: [{ packageId: 'dlc:daoyuan.other', title: 'Other' }, { packageId: 'dlc:daoyuan.pack', title: 'Pack' }],
      lore: [
        { id: `workshop:${other.entryId}`, packageId: 'dlc:daoyuan.other', title: 'Entry 9', aliases: [], category: 'places' },
        { id: `workshop:${selectedEntry(3).entryId}`, packageId: 'dlc:daoyuan.pack', title: 'Entry 3', aliases: [], category: 'places' },
      ],
    });
  });

  it('rewrites a Dataset manifest an earlier build published with search of its own', async () => {
    const store = createMemoryWikiDatasetStore();
    const readers = selections([selectedEntry(1)]);
    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });
    const published = await currentManifest(store);
    await publishEarlier(store, wikiDatasetManifestCodec.encodeJson({
      ...published,
      resources: [{ name: 'search-manifest', resource: 'c'.repeat(64) }],
      search: [{ scope: 'lore', kind: 'orama', resource: 'd'.repeat(64) }],
    }));
    store.writes.length = 0;

    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(kinds(store.writes)).toContain('dataset');
    expect(await currentManifest(store)).toEqual(published);
  });

  it('lists a character\'s facets and extras in its summary, and neither when it has none', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([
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
    const readers = selections([selectedEntry(1, { character: { facets: { gender: '女' } } })]);
    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });
    const published = await currentManifest(store);
    // The same selections, as a build before summaries carried facets published them.
    const earlier = wikiDatasetManifestCodec.encodeJson({
      ...published,
      entries: published.entries.map(({ facets: _facets, ...summary }) => summary),
    });
    await publishEarlier(store, earlier);

    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(await currentManifest(store)).toEqual(published);
  });

  it('publishes the other search scope when a single Workshop entry exceeds the shard budget', async () => {
    const store = createMemoryWikiDatasetStore();
    const large = selectedEntry(1, { summary: '道'.repeat(WORKSHOP_SEARCH_DOCUMENT_BYTES / 3 + 1) });
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other', character: { facets: {} } });
    const readers = selections([large, other]);

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(result.withoutSearch).toBe(true);
    expect(result.searchFailures?.[0]).toContain(large.entryId);
    const current = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    expect(current.workshopSearch?.artifacts.map(({ scope }) => scope)).toEqual(['characters', 'characters']);
    expect(current.datasets.map(({ datasetId }) => datasetId))
      .toEqual(['workshop:dlc:daoyuan.other', 'workshop:dlc:daoyuan.pack']);
    for (const field of ['workshopEntries', 'workshopCharacters', 'workshopLore'] as const) {
      expect(store.values.has(wikiDatasetKeys.resource(current[field]!))).toBe(true);
    }
    await expect(publishWikiCatalog({ store, pointer: store.pointer, ...readers })).resolves.toMatchObject({
      status: 'unchanged',
      withoutSearch: true,
    });
  });

  it('drops a Dataset whose entries are no longer selected', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1)]) });

    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([]) });

    const current = await readCurrentWikiCatalog({ store, pointer: store.pointer });
    expect(current?.catalog).toEqual({ fingerprint: current?.catalog.fingerprint, datasets: [] });
  });

  it('reports the entries the catalog publishes for a package with their source releases', async () => {
    const store = createMemoryWikiDatasetStore();
    expect(await readPublishedWorkshopPackage({ store, pointer: store.pointer }, 'dlc:daoyuan.pack')).toBeNull();
    const lore = selectedEntry(1);
    const character = selectedEntry(2, { character: { facets: {} } });

    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([lore, character]) });

    const published = await readPublishedWorkshopPackage({ store, pointer: store.pointer }, 'dlc:daoyuan.pack');
    expect(published?.entries).toHaveLength(2);
    expect(published?.entries).toEqual(expect.arrayContaining([
      { entryId: lore.entryId, kind: 'lore', releaseId: lore.sourceReleaseId, version: '1.0.0' },
      { entryId: character.entryId, kind: 'character', releaseId: character.sourceReleaseId, version: '1.0.0' },
    ]));
    expect(await readPublishedWorkshopPackage({ store, pointer: store.pointer }, 'dlc:daoyuan.other')).toBeNull();
  });

  it('answers a listed Dataset whose manifest is unreadable with no entries', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishEarlier(store, '{"schemaVersion":1,"data":{}}');

    expect(await readPublishedWorkshopPackage({ store, pointer: store.pointer }, 'dlc:daoyuan.pack')).toEqual({ entries: [] });
  });

  it('reports the document revision the catalog publishes for a Workshop entry', async () => {
    const store = createMemoryWikiDatasetStore();
    const entry = selectedEntry(1);
    const identity = { packageId: entry.packageId, entryId: entry.entryId };
    expect(await readPublishedWorkshopEntryRevision({ store, pointer: store.pointer }, identity)).toBeNull();

    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([entry]) });

    const published = await readPublishedWorkshopEntryRevision({ store, pointer: store.pointer }, identity);
    expect(published).toBe(wikiEntryDocumentRevision(entry.document));
    expect(store.values.has(wikiDatasetKeys.entry(published!))).toBe(true);
    expect(await readPublishedWorkshopEntryRevision({ store, pointer: store.pointer }, { ...identity, entryId: selectedEntry(2).entryId }))
      .toBeNull();
    expect(wikiEntryDocumentRevision({ schemaVersion: 1, data: {} })).toBeNull();
  });

  it('projects the latest selections when an interrupted run is retried', async () => {
    const store = createMemoryWikiDatasetStore();
    let failAdvance = true;
    const flaky = {
      ...store.pointer,
      advance: (...args: Parameters<typeof store.pointer.advance>) => {
        if (failAdvance) {
          failAdvance = false;
          return Promise.reject(new Error('The Wiki is unavailable'));
        }
        return store.pointer.advance(...args);
      },
    };
    let current = [selectedEntry(1)];
    const readers: WikiPublicationSelectionReaders = {
      readSelections: () => selections(current).readSelections(),
      readEntries: (entries) => selections(current).readEntries(entries),
    };

    await expect(publishWikiCatalog({ store, pointer: flaky, ...readers })).rejects.toThrow('unavailable');
    expect(await readCurrentWikiCatalog({ store, pointer: store.pointer })).toBeNull();
    expect(store.values.has(wikiDatasetKeys.current)).toBe(false);
    current = [selectedEntry(1), selectedEntry(2)];
    await publishWikiCatalog({ store, pointer: flaky, ...readers });

    const published = await readCurrentWikiCatalog({ store, pointer: store.pointer });
    const manifest = wikiDatasetManifestCodec.safeDecodeJson(
      (await store.get(wikiDatasetKeys.dataset(published?.catalog.datasets[0]?.manifest ?? ''))) ?? '',
    );
    expect(manifest.success && manifest.data.data.entries).toHaveLength(2);
    expect(store.pointer.advances).toEqual([{ from: null, to: published?.revision }]);
  });

  it('advances the pointer from the catalog it replaced', async () => {
    const store = createMemoryWikiDatasetStore();
    const first = await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1)]) });
    const second = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1), selectedEntry(2)]),
    });

    expect(store.pointer.advances).toEqual([
      { from: null, to: first.catalog },
      { from: first.catalog, to: second.catalog },
    ]);
    expect(wikiCurrentPointerCodec.decodeJson(store.values.get(wikiDatasetKeys.current)!.value).data)
      .toEqual({ catalog: second.catalog });
  });

  it('keeps serving the previous catalog when a new search artifact fails to write', async () => {
    const store = createMemoryWikiDatasetStore();
    const published = { store, pointer: store.pointer };
    const first = await publishWikiCatalog({ ...published, ...selections([selectedEntry(1)]) });
    const latest = selections([selectedEntry(1), selectedEntry(2)]);
    const failure = new Error('KV write interrupted');
    let searchWrites = 0;
    const failingStore = {
      ...store,
      put: (...args: Parameters<typeof store.put>) => {
        if (parseWikiDatasetKey(args[0])?.kind === 'search' && ++searchWrites === 2) throw failure;
        return store.put(...args);
      },
    };
    await expect(publishWikiCatalog({ ...published, store: failingStore, ...latest })).rejects.toBe(failure);
    expect((await readCurrentWikiCatalog(published))?.revision).toBe(first.catalog);
    expect((await currentManifest(store)).entries).toHaveLength(1);

    await publishWikiCatalog({ ...published, ...latest });
    expect((await currentManifest(store)).entries).toHaveLength(2);
  });

  it('fails a run whose pointer another writer moved', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1)]) });
    const stale = { ...store.pointer, read: () => Promise.resolve(null) };

    await expect(publishWikiCatalog({ store, pointer: stale, ...selections([selectedEntry(2)]) }))
      .rejects.toBeInstanceOf(WikiCatalogPointerConflictError);
  });

  it('rebuilds an emptied store with the same keys', async () => {
    const store = createMemoryWikiDatasetStore();
    const readers = selections([selectedEntry(1), selectedEntry(2)]);
    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });
    const keys = [...store.values.keys()].sort();
    store.values.clear();

    await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect([...store.values.keys()].sort()).toEqual(keys);
  });

  it('publishes the same catalog bytes after reusing resources as when built into an empty store', async () => {
    const reused = createMemoryWikiDatasetStore();
    const character = selectedEntry(5, { character: { facets: { gender: '女' } } });
    await publishWikiCatalog({ store: reused, pointer: reused.pointer, ...selections([selectedEntry(1), character]) });
    const latest = selections([
      selectedEntry(1, { revisionId: '0198c0de-2222-7000-8000-000000000001', summary: 'A gate.' }),
      character,
      selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' }),
    ]);
    const incremental = await publishWikiCatalog({ store: reused, pointer: reused.pointer, ...latest });
    const fresh = createMemoryWikiDatasetStore();
    const rebuilt = await publishWikiCatalog({ store: fresh, pointer: fresh.pointer, ...latest });

    expect(rebuilt.catalog).toBe(incremental.catalog);
    const catalogKey = wikiDatasetKeys.catalog(rebuilt.catalog);
    expect(fresh.values.get(catalogKey)?.value).toBe(reused.values.get(catalogKey)?.value);
    for (const key of fresh.values.keys()) {
      expect(reused.values.get(key)?.value, key).toBe(fresh.values.get(key)?.value);
    }
  });

  it('publishes an entry\u2019s editions of earlier releases beside its document, and only once', async () => {
    const store = createMemoryWikiDatasetStore();
    const current = { release: { releaseId: '0198c0de-0000-7000-8000-0000000000bb', version: '2.0.0' } };
    const editions = [selectedEdition(1, '1.5.0', 'As of 1.5.0'), selectedEdition(1, '1.0.0', 'As of 1.0.0')];
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1, { ...current, editions }), selectedEntry(2)]),
    });

    const [first, second] = (await currentManifest(store)).entries;
    expect(first).toMatchObject({
      source: { version: '2.0.0' },
      editions: [{ source: { version: '1.5.0' } }, { source: { version: '1.0.0' } }],
    });
    expect(first!.editions!.map(({ document }) => document))
      .toEqual(editions.map(({ document }) => wikiEntryDocumentRevision(document)));
    for (const { document } of first!.editions!) expect(store.values.has(wikiDatasetKeys.entry(document))).toBe(true);
    expect(second).not.toHaveProperty('editions');
    // Lists and search show the selected document alone.
    const catalog = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    const lore = wikiWorkshopLoreIndexCodec.decodeJson((await store.get(wikiDatasetKeys.resource(catalog.workshopLore!)))!);
    expect(lore.data.lore).toHaveLength(2);

    // A new edition is a new publication, which writes that document and no other.
    store.writes.length = 0;
    const added = selectedEdition(1, '0.9.0', 'As of 0.9.0');
    const next = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1, { ...current, editions: [...editions, added] }), selectedEntry(2)]),
    });
    expect(next.status).toBe('published');
    expect(kinds(store.writes).filter((kind) => kind === 'entry')).toHaveLength(1);
    expect(store.writes).toContain(wikiDatasetKeys.entry(wikiEntryDocumentRevision(added.document)!));
  });

  it('publishes the citation index beside the Workshop indexes and reuses it when unchanged', async () => {
    const store = createMemoryWikiDatasetStore();
    const cited = selectedEntry(2);
    const entries = [
      citing(selectedEntry(1), cited.entryId),
      cited,
      selectedEntry(3, {
        release: { releaseId: '0198c0de-0000-7000-8000-0000000000bb', version: '2.0.0' },
        editions: [citing(selectedEdition(3, '1.0.0', 'As of 1.0.0'), cited.entryId)],
      }),
    ];
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections(entries) });

    const first = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    const key = wikiDatasetKeys.resource(first.workshopCitations!);
    expect(wikiWorkshopCitationIndexCodec.decodeJson((await store.get(key))!).data).toEqual({
      cited: [{
        datasetId: 'workshop:dlc:daoyuan.pack',
        id: `workshop:${cited.entryId}`,
        citedBy: [
          { datasetId: 'workshop:dlc:daoyuan.pack', id: `workshop:${selectedEntry(1).entryId}`, kind: 'lore' },
          {
            datasetId: 'workshop:dlc:daoyuan.pack',
            id: `workshop:${selectedEntry(3).entryId}`,
            kind: 'lore',
            version: '1.0.0',
          },
        ],
      }],
    });

    // A new entry that cites nothing leaves the index as it is.
    store.writes.length = 0;
    const next = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([...entries, selectedEntry(4)]),
    });
    expect(next.status).toBe('published');
    const second = (await readCurrentWikiCatalog({ store, pointer: store.pointer }))!.catalog;
    expect(second.workshopCitations).toBe(first.workshopCitations);
    expect(second.workshopLore).not.toBe(first.workshopLore);
    expect(store.writes).not.toContain(key);
  });

  it('leaves out an edition that does not describe its entry and release', async () => {
    const store = createMemoryWikiDatasetStore();
    const foreign = { ...selectedEdition(1, '0.5.0', 'Foreign'), document: selectedEdition(2, '0.5.0', 'Foreign').document };
    await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1, { editions: [foreign, selectedEdition(1, '0.4.0', 'Kept')] })]),
    });

    expect((await currentManifest(store)).entries[0]!.editions).toMatchObject([{ source: { version: '0.4.0' } }]);
  });

  it('keeps the public catalog when a selected document does not describe its entry', async () => {
    const store = createMemoryWikiDatasetStore();
    const first = await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1)]) });
    const foreign = selectedEntry(2, { document: selectedEntry(3).document });

    await expect(publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections([selectedEntry(1), foreign]),
    })).rejects.toBeInstanceOf(WikiPublicationSourceError);

    expect((await readCurrentWikiCatalog({ store, pointer: store.pointer }))?.revision).toBe(first.catalog);
  });
});
