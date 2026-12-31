import { createHash } from 'node:crypto';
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
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { WORKSHOP_SEARCH_DOCUMENT_BYTES } from '@daoyuan/content/workshop-search-build';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import {
  publishWikiCatalog,
  readCurrentWikiCatalog,
  readPublishedWorkshopEntryRevision,
  readPublishedWorkshopPackage,
  WikiCatalogPointerConflictError,
  readWikiEntryRevisionDocument,
  WikiPublicationSourceError,
  type WikiPublicationSelections,
  type WikiSelectedEntry,
} from '@daoyuan/wiki-authoring/publication';
import { wikiWorkshopDatasetProjectionCodec } from './dataset-projection';
import type { WikiPublicationSelectionReaders } from './publish';
import { createMemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEdition, selectedEntry, selectionReaders } from './testing/selections';
import { runPromise } from '@daoyuan/effect-kit/run';

const builtinManifest = 'b'.repeat(64);

/**
 * Literal persisted bytes. The canonical JSON the selection hash of one
 * Workshop Dataset holding one entry with an edition hashes, as catalogs in
 * service list it.
 */
const SELECTION_SOURCE = '{"datasetId":"workshop:dlc:daoyuan.pack","entries":[{"editions":["0198c0de-2222-7000-8000-0a1827c608c9"],'
  + '"id":"workshop:0198c0de-0000-7000-8000-000000000001","revision":"0198c0de-1111-7000-8000-000000000001"}],"title":"Pack",'
  + '"workshopProjectionFormat":9}';
/**
 * Literal persisted bytes. The canonical JSON the selection fingerprint of
 * one builtin Dataset and that Workshop Dataset hashes, as catalogs in
 * service carry it.
 */
const FINGERPRINT_SOURCE = '{"builtin":[{"datasetId":"builtin:v55","manifest":"' + 'b'.repeat(64) + '"}],'
  + '"workshop":[{"datasetId":"workshop:dlc:daoyuan.pack","selection":"' + createHash('sha256').update(SELECTION_SOURCE).digest('hex') + '"}],'
  + '"workshopProjectionFormat":9,"workshopSearchFormat":{"documentSchemaVersion":2,"engineVersion":"3.1.18",'
  + '"oramaSchemaFingerprint":"orama-schema:v2:id,title,aliases[],keywords[],content,pinyin[],pinyinInitials:sort=disabled",'
  + '"persistenceFormatVersion":2,"rankingFingerprint":"catalog-ranking:v3:exact,important,pinyin,content,initials:'
  + 'boost=3,2,1:threshold=0:unique-query-tokens:text-exact:pinyin-prefix:legacy-union:bm25",'
  + '"tokenizerFingerprint":"orama-tokenizer:v1:mandarin@3.1.18:content-stopwords@3.1.18:important-preserved:'
  + 'pinyin-pro@3.28.2:dictionary=sha256:2edf62e6868cdfa22fef9e5b235ac5a7c24d686391b4019948678797e844b28f"}}';
/** The revision of the projection-format fixture's Dataset manifest. */
const MANIFEST_REVISION = '45d8506228e0a183cc073f172d6f41c8c931c45497ce5d2d5c32e168d133774c';
/** Literal persisted bytes: the stored projection of the projection-format fixture's Dataset. */
const PROJECTION_V1 = '{"data":{"editions":[{"id":"workshop:0198c0de-0000-7000-8000-000000000002","kind":"lore","sources":['
  + '{"entryId":"0198c0de-0000-7000-8000-000000000002","kind":"workshop","releaseId":"0198c0de-0000-7000-8000-92521fc3cbd9","version":"1.0.0"},'
  + '{"datasetId":"workshop:dlc:daoyuan.pack","entryKind":"character","id":"workshop:0198c0de-0000-7000-8000-000000000001","kind":"entry"}]}],'
  + '"entries":[{"aliases":["青衣"],"extras":{"境界修为":"金丹","灵根":"木"},"facets":{"world":"玄天界"},'
  + '"id":"workshop:0198c0de-0000-7000-8000-000000000001","image":{"blurDataURL":"data:image/webp;base64,AA","height":960,'
  + '"og":{"height":630,"url":"https://images.example/a.jpg","width":1200},"tags":[],"theme":"立绘","url":"https://images.example/a.webp","width":640},'
  + '"keywords":["剑修"],"kind":"character","sources":[{"entryId":"0198c0de-0000-7000-8000-000000000001","kind":"workshop",'
  + '"releaseId":"0198c0de-0000-7000-8000-0000000000aa","version":"1.0.0"}],"summary":"A sword cultivator.","title":"Entry 1"},'
  + '{"aliases":[],"category":"places","id":"workshop:0198c0de-0000-7000-8000-000000000002","keywords":[],"kind":"lore","sources":['
  + '{"entryId":"0198c0de-0000-7000-8000-000000000002","kind":"workshop","releaseId":"0198c0de-0000-7000-8000-0000000000bb","version":"2.0.0"},'
  + '{"datasetId":"workshop:dlc:daoyuan.pack","entryKind":"character","id":"workshop:0198c0de-0000-7000-8000-000000000001","kind":"entry"}],'
  + '"summary":"A gate.","title":"Entry 2"}],"manifest":"' + MANIFEST_REVISION + '",'
  + '"presentation":{"kind":"workshop","packageId":"dlc:daoyuan.pack","title":"Pack"},'
  + '"selection":"55562a597260d09eec5378c4dd7a7e80ba639499cebe2d3778db7d5940bb9618"},"schemaVersion":1}';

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

/** The same revision, its document also citing these entries of the test package, which are of this kind. */
function citingAs(entryKind: WikiEntryKind) {
  return <Revision extends Readonly<{ document: unknown }>>(revision: Revision, ...cited: string[]): Revision => {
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
            entryKind,
          })),
        ],
      }),
    };
  };
}
const citing = citingAs('lore');

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const epoch = { metadata: { writtenAt: new Date(0).toISOString() } };
const otherPackage = { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' };
const thirdPackage = { packageId: 'dlc:daoyuan.third', packageTitle: 'Third' };

/** The Dataset the current catalog lists under this ID. */
async function listed(store: ReturnType<typeof createMemoryWikiDatasetStore>, datasetId: string) {
  const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
  return current!.catalog.datasets.find((dataset) => dataset.datasetId === datasetId)!;
}

/**
 * Stores `json` at its digest and points `wiki:current` at a copy of the
 * current catalog whose Dataset names it as its projection.
 */
async function nameProjection(
  store: ReturnType<typeof createMemoryWikiDatasetStore>,
  datasetId: string,
  json: string,
): Promise<void> {
  const projection = sha256(json);
  await store.put(wikiDatasetKeys.resource(projection), json, epoch);
  const { catalog } = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!;
  const { canonicalJson, sha256: revision } = canonicalJsonIdentity(wikiCatalogCodec.encode({
    ...catalog,
    datasets: catalog.datasets.map((dataset) => dataset.datasetId === datasetId ? { ...dataset, projection } : dataset),
  }));
  await store.put(wikiDatasetKeys.catalog(revision), canonicalJson, epoch);
  await store.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog: revision }), epoch);
}

/** The selection readers, recording the revision of every entry whose documents are read. */
function recording(readers: WikiPublicationSelectionReaders) {
  const read: string[] = [];
  return {
    read,
    readers: {
      ...readers,
      readEntries: async (entries: Parameters<WikiPublicationSelectionReaders['readEntries']>[0]) => {
        read.push(...entries.map(({ revisionId }) => revisionId));
        return readers.readEntries(entries);
      },
    },
  };
}

/** Both packages of the reuse tests: the default one, which stays unchanged, and another, which changes. */
const unchanged = [
  selectedEntry(1, { character: { facets: {} } }),
  selectedEntry(2),
];
const changing = selectedEntry(9, otherPackage);
const changed = selectedEntry(9, { ...otherPackage, revisionId: '0198c0de-2222-7000-8000-000000000009', summary: 'Changed.' });

/** The manifest of the one Workshop Dataset the current catalog lists. */
async function currentManifest(store: ReturnType<typeof createMemoryWikiDatasetStore>) {
  const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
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

    expect(result).toMatchObject({ status: 'published', writes: 15, withoutSearch: false, projectedDatasets: 1 });
    // The Dataset projection; the entry, character, Lore and citation indexes;
    // then two search scopes, each an index and a document set, then the search manifest.
    expect(kinds(store.writes)).toEqual([
      'entry', 'entry', 'dataset', 'resource', 'resource', 'resource', 'resource', 'resource',
      'search', 'search', 'search', 'search', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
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

    const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
    expect(current?.catalog.datasets).toContainEqual({
      datasetId: 'builtin:v55',
      source: 'builtin',
      manifest: builtinManifest,
    });
    expect(store.values.has(wikiDatasetKeys.dataset(builtinManifest))).toBe(false);
  });

  it('reads no selected document and no stored key but the served catalog when the fingerprint matches', async () => {
    const store = createMemoryWikiDatasetStore();
    const readers = selections([selectedEntry(1)]);
    const first = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });
    const reads: string[] = [];
    const recordingStore = {
      ...store,
      get: (key: string) => {
        reads.push(key);
        return store.get(key);
      },
    };

    const result = await publishWikiCatalog({
      store: recordingStore,
      pointer: store.pointer,
      readSelections: readers.readSelections,
      readEntries: () => Promise.reject(new Error('documents were read')),
    });
    expect(result).toMatchObject({ status: 'unchanged', writes: 0 });
    // No Dataset projection or manifest is read before the fingerprint check.
    expect(reads).toEqual([wikiDatasetKeys.catalog(first.catalog)]);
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
      selections: 'all',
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

    // A body is in no index or search document, so only the document, its manifest and its Dataset's projection change.
    expect(kinds(store.writes)).toEqual(['entry', 'dataset', 'resource', 'catalog', wikiDatasetKeys.current]);
  });

  it.each(['missing', 'wrong digest'])('restores a search manifest (%s) when only the entry body changed', async (damage) => {
    const store = createMemoryWikiDatasetStore();
    const published = { store, pointer: store.pointer };
    await publishWikiCatalog({ ...published, ...selections([selectedEntry(1)]) });
    const before = (await runPromise(readCurrentWikiCatalog(published)))!.catalog.workshopSearch!;
    const key = wikiDatasetKeys.resource(before.manifest);
    const original = (await store.get(key))!;
    if (damage === 'missing') await store.delete(key);
    else await store.put(key, original + '\n', { metadata: { writtenAt: new Date(0).toISOString() } });

    const edited = selectedEntry(1, { revisionId: '0198c0de-2222-7000-8000-000000000001', body: 'Corrected' });
    await publishWikiCatalog({ ...published, ...selections([edited]) });

    const after = (await runPromise(readCurrentWikiCatalog(published)))!.catalog.workshopSearch!;
    expect(await store.get(wikiDatasetKeys.resource(after.manifest))).toBe(original);
  });

  it('builds the scope whose documents changed and references the unchanged one again', async () => {
    const store = createMemoryWikiDatasetStore();
    const character = selectedEntry(5, { character: { facets: {} } });
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1), character]) });
    const before = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog.workshopSearch!;
    store.writes.length = 0;

    const edited = selectedEntry(1, { revisionId: '0198c0de-2222-7000-8000-000000000001', summary: 'A gate.' });
    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...selections([edited, character]) });

    expect(result.withoutSearch).toBe(false);
    // The Dataset projection, the Lore index and document set, then the search
    // manifest; the indexes list no summary.
    expect(kinds(store.writes)).toEqual([
      'entry', 'dataset', 'resource', 'search', 'search', 'resource', 'catalog', wikiDatasetKeys.current,
    ]);
    const after = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog.workshopSearch!;
    expect(after.manifest).not.toBe(before.manifest);
    const scope = (search: typeof before, name: string) => search.artifacts.filter((artifact) => artifact.scope === name);
    expect(scope(after, 'characters')).toEqual(scope(before, 'characters'));
    expect(scope(after, 'lore')).not.toEqual(scope(before, 'lore'));
  });

  it('publishes one search of every Workshop entry and leaves it out of the Dataset manifests', async () => {
    const store = createMemoryWikiDatasetStore();
    const other = selectedEntry(9, { packageId: 'dlc:daoyuan.other', packageTitle: 'Other' });
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([selectedEntry(1), other]) });

    const current = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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

    const current = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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
    const current = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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

    const current = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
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
    expect(published).toBe(readWikiEntryRevisionDocument(entry.document)?.revision);
    expect(store.values.has(wikiDatasetKeys.entry(published!))).toBe(true);
    expect(await readPublishedWorkshopEntryRevision({ store, pointer: store.pointer }, { ...identity, entryId: selectedEntry(2).entryId }))
      .toBeNull();
    expect(readWikiEntryRevisionDocument({ schemaVersion: 1, data: {} })).toBeNull();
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
    expect(await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }))).toBeNull();
    expect(store.values.has(wikiDatasetKeys.current)).toBe(false);
    current = [selectedEntry(1), selectedEntry(2)];
    await publishWikiCatalog({ store, pointer: flaky, ...readers });

    const published = await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer }));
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
    expect((await runPromise(readCurrentWikiCatalog(published)))?.revision).toBe(first.catalog);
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
      .toEqual(editions.map(({ document }) => readWikiEntryRevisionDocument(document)?.revision));
    for (const { document } of first!.editions!) expect(store.values.has(wikiDatasetKeys.entry(document))).toBe(true);
    expect(second).not.toHaveProperty('editions');
    // Lists and search show the selected document alone.
    const catalog = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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
    expect(store.writes).toContain(wikiDatasetKeys.entry(readWikiEntryRevisionDocument(added.document)!.revision));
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

    const first = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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
    const second = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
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

    expect((await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))?.revision).toBe(first.catalog);
  });

  it('reads no document of a Workshop Dataset whose selections did not change', async () => {
    const store = createMemoryWikiDatasetStore();
    const third = selectedEntry(7, thirdPackage);
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing, third]) });
    const before = await Promise.all(['workshop:dlc:daoyuan.pack', 'workshop:dlc:daoyuan.third'].map((id) => listed(store, id)));
    const readers = selections([...unchanged, changed, third]);
    const untouched = new Set([...unchanged, third].map(({ revisionId }) => revisionId));

    const result = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      readSelections: readers.readSelections,
      readEntries: (entries) => entries.some(({ revisionId }) => untouched.has(revisionId))
        ? Promise.reject(new Error('documents of an unchanged Dataset were read'))
        : readers.readEntries(entries),
    });

    expect(result).toMatchObject({ status: 'published', projectedDatasets: 1 });
    for (const dataset of before) {
      expect(dataset.projection).toBeDefined();
      expect(await listed(store, dataset.datasetId)).toEqual(dataset);
    }
  });

  it('publishes the same bytes reusing an unchanged Dataset as when built into an empty store', async () => {
    const reused = createMemoryWikiDatasetStore();
    const character = selectedEntry(1, {
      images: [image],
      aliases: ['青衣'],
      keywords: ['剑修'],
      // Inserted as PostgreSQL's JSONB orders keys, by length; canonical JSON orders them by code unit.
      character: { facets: { world: '玄天界' }, extras: { 灵根: '木', 境界修为: '金丹' } },
    });
    const lore = citingAs('character')(selectedEntry(2, { summary: 'A gate.' }), character.entryId);
    const edited = selectedEntry(3, {
      release: { releaseId: '0198c0de-0000-7000-8000-0000000000bb', version: '2.0.0' },
      editions: [citing(selectedEdition(3, '1.0.0', 'As of 1.0.0'), lore.entryId)],
    });
    await publishWikiCatalog({ store: reused, pointer: reused.pointer, ...selections([character, lore, edited, changing]) });
    const latest = selections([character, lore, edited, changed]);

    const incremental = await publishWikiCatalog({ store: reused, pointer: reused.pointer, ...latest });
    const fresh = createMemoryWikiDatasetStore();
    const rebuilt = await publishWikiCatalog({ store: fresh, pointer: fresh.pointer, ...latest });

    expect(incremental.projectedDatasets).toBe(1);
    expect(incremental.catalog).toBe(rebuilt.catalog);
    for (const key of fresh.values.keys()) {
      expect(reused.values.get(key)?.value, key).toBe(fresh.values.get(key)?.value);
    }
  });

  it.each([
    ['is missing', async (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string) => {
      await store.delete(key);
    }],
    ['holds other bytes', async (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string, original: string) => {
      await store.put(key, original + '\n', epoch);
    }],
    ['is a future version', async (store: ReturnType<typeof createMemoryWikiDatasetStore>, _key: string, original: string) => {
      await nameProjection(store, 'workshop:dlc:daoyuan.pack', original.replace('"schemaVersion":1', '"schemaVersion":2'));
    }],
    ['names another manifest', async (store: ReturnType<typeof createMemoryWikiDatasetStore>, _key: string, original: string) => {
      const envelope = JSON.parse(original) as { data: Record<string, unknown> };
      envelope.data.manifest = 'e'.repeat(64);
      await nameProjection(store, 'workshop:dlc:daoyuan.pack', canonicalJsonIdentity(envelope).canonicalJson);
    }],
    // What a new projection format looks like to a stored projection.
    ['names other selections', async (store: ReturnType<typeof createMemoryWikiDatasetStore>, _key: string, original: string) => {
      const envelope = JSON.parse(original) as { data: Record<string, unknown> };
      envelope.data.selection = 'f'.repeat(64);
      await nameProjection(store, 'workshop:dlc:daoyuan.pack', canonicalJsonIdentity(envelope).canonicalJson);
    }],
  ])('projects a Dataset again when its stored projection %s', async (_case, damage) => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const key = wikiDatasetKeys.resource((await listed(store, 'workshop:dlc:daoyuan.pack')).projection!);
    await damage(store, key, (await store.get(key))!);
    const latest = selections([...unchanged, changed]);
    const { read, readers } = recording(latest);

    const incremental = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(read).toEqual(expect.arrayContaining(unchanged.map(({ revisionId }) => revisionId)));
    const fresh = createMemoryWikiDatasetStore();
    const rebuilt = await publishWikiCatalog({ store: fresh, pointer: fresh.pointer, ...latest });
    expect(incremental.catalog).toBe(rebuilt.catalog);
    const projection = wikiDatasetKeys.resource((await listed(fresh, 'workshop:dlc:daoyuan.pack')).projection!);
    expect(await store.get(projection)).toBe(await fresh.get(projection));
  });

  it.each([
    ['is missing', (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string) => store.delete(key)],
    ['holds other bytes', (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string, original: string) => (
      store.put(key, original + '\n', epoch)
    )],
  ])('rewrites the manifest of an unchanged Dataset that %s when another Dataset changes', async (_case, damage) => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const key = wikiDatasetKeys.dataset((await listed(store, 'workshop:dlc:daoyuan.pack')).manifest);
    const original = (await store.get(key))!;
    await damage(store, key, original);
    const latest = selections([...unchanged, changed]);
    const { read, readers } = recording(latest);

    const incremental = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(read).toEqual(expect.arrayContaining(unchanged.map(({ revisionId }) => revisionId)));
    expect(await store.get(key)).toBe(original);
    const fresh = createMemoryWikiDatasetStore();
    expect(incremental.catalog).toBe((await publishWikiCatalog({ store: fresh, pointer: fresh.pointer, ...latest })).catalog);
  });

  it('projects a Dataset again when only its package title changes', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const renamed = unchanged.map((entry) => ({ ...entry, packageTitle: 'Renamed' }));
    const { read, readers } = recording(selections([...renamed, changing]));

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...readers });

    expect(result).toMatchObject({ status: 'published', projectedDatasets: 1 });
    expect(read).toEqual(unchanged.map(({ revisionId }) => revisionId));
    const manifest = wikiDatasetManifestCodec.decodeJson(
      (await store.get(wikiDatasetKeys.dataset((await listed(store, 'workshop:dlc:daoyuan.pack')).manifest)))!,
    ).data;
    expect(manifest.presentation).toMatchObject({ title: 'Renamed' });
    const { catalog } = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!;
    const characters = wikiWorkshopCharacterIndexCodec.decodeJson((await store.get(wikiDatasetKeys.resource(catalog.workshopCharacters!)))!);
    const lore = wikiWorkshopLoreIndexCodec.decodeJson((await store.get(wikiDatasetKeys.resource(catalog.workshopLore!)))!);
    expect(characters.data.packages).toEqual([{ packageId: 'dlc:daoyuan.pack', title: 'Renamed' }]);
    expect(lore.data.packages).toContainEqual({ packageId: 'dlc:daoyuan.pack', title: 'Renamed' });
  });

  it('writes a new package cover into the manifest alone and keeps the served indexes', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const served = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
    const packageCover = { url: 'https://images.example/cover.webp', blurDataURL: 'data:image/webp;base64,AAAA' };

    await expect(publishWikiCatalog({
      store, pointer: store.pointer, ...selections([...unchanged.map((entry) => ({ ...entry, packageCover })), changing]),
    })).resolves.toMatchObject({ status: 'published', projectedDatasets: 1 });

    const { catalog } = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!;
    const { manifest } = await listed(store, 'workshop:dlc:daoyuan.pack');
    expect(wikiDatasetManifestCodec.decodeJson((await store.get(wikiDatasetKeys.dataset(manifest)))!).data.presentation)
      .toMatchObject({ cover: packageCover });
    expect(catalog).toMatchObject({ workshopCharacters: served.workshopCharacters, workshopLore: served.workshopLore });
  });

  it('stores a Dataset\'s projection and manifest in the shape of the current projection format', async () => {
    // Unchanged Datasets reuse these bytes across deployments. A change here
    // needs a new `WIKI_WORKSHOP_PROJECTION_FORMAT` (`projection.ts`), or
    // Datasets whose selections do not change keep the old shape. The fixture
    // sets every field a projection stores; extend it with any new one.
    const store = createMemoryWikiDatasetStore();
    const character = selectedEntry(1, {
      images: [image],
      aliases: ['青衣'],
      keywords: ['剑修'],
      summary: 'A sword cultivator.',
      character: { facets: { world: '玄天界' }, extras: { 灵根: '木', 境界修为: '金丹' } },
    });
    const lore = citingAs('character')(selectedEntry(2, {
      summary: 'A gate.',
      release: { releaseId: '0198c0de-0000-7000-8000-0000000000bb', version: '2.0.0' },
      editions: [citingAs('character')(selectedEdition(2, '1.0.0', 'As of 1.0.0'), character.entryId)],
    }), character.entryId);

    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([character, lore]) });

    expect(await store.get(wikiDatasetKeys.resource(sha256(PROJECTION_V1)))).toBe(PROJECTION_V1);
    expect(await listed(store, 'workshop:dlc:daoyuan.pack')).toEqual({
      datasetId: 'workshop:dlc:daoyuan.pack',
      source: 'workshop',
      manifest: MANIFEST_REVISION,
      projection: sha256(PROJECTION_V1),
      selection: wikiWorkshopDatasetProjectionCodec.decodeJson(PROJECTION_V1).data.selection,
    });
  });

  it('publishes the selection fingerprint of catalogs already in service', async () => {
    // Every catalog in service carries this value; a change republishes everything.
    const store = createMemoryWikiDatasetStore();
    const result = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...selections(
        [selectedEntry(1, { editions: [selectedEdition(1, '0.9.0', 'As of 0.9.0')] })],
        [{ datasetId: 'builtin:v55', manifestRevision: builtinManifest }],
      ),
    });

    expect(result.fingerprint).toBe(sha256(FINGERPRINT_SOURCE));
    expect(await listed(store, 'workshop:dlc:daoyuan.pack')).toMatchObject({ selection: sha256(SELECTION_SOURCE) });
  });
});

describe('publishWikiCatalog with named packages', () => {
  /** A Lore entry of its own package, one per unrelated Dataset. */
  const unrelated = (count: number) => Array.from({ length: count }, (_, index) => selectedEntry(100 + index, {
    packageId: `dlc:daoyuan.unrelated${String(index).padStart(3, '0')}`,
    packageTitle: `Unrelated ${index}`,
    summary: `Unrelated ${index}.`,
  }));
  const edited = (summary: string) => selectedEntry(9, {
    ...otherPackage,
    revisionId: '0198c0de-2222-7000-8000-000000000009',
    summary,
    body: 'Edited body',
  });

  /** The store, counting every read of a key. */
  function counting(store: ReturnType<typeof createMemoryWikiDatasetStore>) {
    const gets: string[] = [];
    return { gets, store: { ...store, get: (key: string) => (gets.push(key), store.get(key)) } };
  }

  /** The catalog a run that reads every package publishes into an empty store. */
  async function rebuilt(readers: WikiPublicationSelectionReaders) {
    const fresh = createMemoryWikiDatasetStore();
    return (await publishWikiCatalog({ store: fresh, pointer: fresh.pointer, ...readers })).catalog;
  }

  it('reads only the named packages and publishes the catalog a run that reads every package publishes', async () => {
    const store = createMemoryWikiDatasetStore();
    const third = selectedEntry(7, thirdPackage);
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing, third]) });
    const latest = selections([...unchanged, changed, third]);
    const asked: Array<readonly string[] | undefined> = [];

    const result = await publishWikiCatalog({
      store,
      pointer: store.pointer,
      ...latest,
      readSelections: (packageIds) => (asked.push(packageIds), latest.readSelections(packageIds)),
      packageIds: [otherPackage.packageId],
    });

    expect(asked).toEqual([[otherPackage.packageId]]);
    expect(result).toMatchObject({ status: 'published', selections: 'packages', projectedDatasets: 1, keptIndexes: false });
    expect(result.catalog).toBe(await rebuilt(latest));
  });

  it.each([
    ['a package without Wiki entries', 'dlc:daoyuan.none'],
    ['a package whose selections did not change', otherPackage.packageId],
  ])('leaves the catalog unchanged for %s, reading only the served catalog', async (_case, packageId) => {
    const base = createMemoryWikiDatasetStore();
    const readers = selections([...unchanged, changing, ...unrelated(8)]);
    await publishWikiCatalog({ store: base, pointer: base.pointer, ...readers });
    const { gets, store } = counting(base);

    const result = await publishWikiCatalog({ store, pointer: base.pointer, ...readers, packageIds: [packageId] });

    expect(result).toMatchObject({ status: 'unchanged', selections: 'packages' });
    expect(kinds(gets)).toEqual(['catalog']);
  });

  it('removes the Dataset of a named package whose last entry is no longer public', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const latest = selections(unchanged);

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...latest, packageIds: [otherPackage.packageId] });

    expect(result).toMatchObject({ status: 'published', selections: 'packages', projectedDatasets: 0 });
    expect(result.catalog).toBe(await rebuilt(latest));
  });

  it('keeps the served indexes and search when the named package changes no indexed field', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const before = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
    const bodyOnly = { ...changing, revisionId: '0198c0de-2222-7000-8000-000000000009', document: selectedEntry(9, { ...otherPackage, body: 'Edited body' }).document };
    const latest = selections([...unchanged, bodyOnly]);

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...latest, packageIds: [otherPackage.packageId] });

    expect(result).toMatchObject({ status: 'published', selections: 'packages', keptIndexes: true });
    const after = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!.catalog;
    const { datasets: _before, fingerprint: _previous, ...indexes } = before;
    expect(after).toMatchObject(indexes);
    expect(result.catalog).toBe(await rebuilt(latest));
  });

  it('reads every package while the served catalog lists a Dataset without its selection hash', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const { catalog } = (await runPromise(readCurrentWikiCatalog({ store, pointer: store.pointer })))!;
    const { canonicalJson, sha256: revision } = canonicalJsonIdentity(wikiCatalogCodec.encode({
      ...catalog,
      datasets: catalog.datasets.map(({ selection: _selection, ...dataset }) => dataset),
    }));
    await store.put(wikiDatasetKeys.catalog(revision), canonicalJson, epoch);
    await store.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog: revision }), epoch);
    const latest = selections([...unchanged, changed]);

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...latest, packageIds: [otherPackage.packageId] });

    expect(result).toMatchObject({ status: 'published', selections: 'all', projectedDatasets: 1 });
    expect(result.catalog).toBe(await rebuilt(latest));
  });

  it.each([
    ['is missing', (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string) => store.delete(key)],
    ['holds other bytes', (store: ReturnType<typeof createMemoryWikiDatasetStore>, key: string, original: string) => (
      store.put(key, original + '\n', epoch)
    )],
  ])('reads every package when a carried Dataset\u2019s projection %s', async (_case, damage) => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const key = wikiDatasetKeys.resource((await listed(store, 'workshop:dlc:daoyuan.pack')).projection!);
    const original = (await store.get(key))!;
    await damage(store, key, original);
    const latest = selections([...unchanged, edited('Changed.')]);

    const result = await publishWikiCatalog({ store, pointer: store.pointer, ...latest, packageIds: [otherPackage.packageId] });

    expect(result).toMatchObject({ status: 'published', selections: 'all' });
    expect(result.catalog).toBe(await rebuilt(latest));
    expect(await store.get(key)).toBe(original);
  });

  it('refuses to advance over a catalog another run published after it read the pointer', async () => {
    const store = createMemoryWikiDatasetStore();
    await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing]) });
    const served = await store.pointer.read();
    const newer = await publishWikiCatalog({ store, pointer: store.pointer, ...selections([...unchanged, changing, selectedEntry(7, thirdPackage)]) });
    const stale = { ...store.pointer, read: () => Promise.resolve(served) };

    await expect(publishWikiCatalog({
      store,
      pointer: stale,
      ...selections([...unchanged, changed]),
      packageIds: [otherPackage.packageId],
    })).rejects.toBeInstanceOf(WikiCatalogPointerConflictError);
    expect(await store.pointer.read()).toBe(newer.catalog);
  });

  it('reads a constant number of keys for an isolated change as unrelated Datasets grow', async () => {
    /** Key reads of one run after a catalog of `count` unrelated Datasets, the default package and the changing one. */
    const measure = async (count: number, change: WikiSelectedEntry, packageIds?: readonly string[]) => {
      const base = createMemoryWikiDatasetStore();
      await publishWikiCatalog({ store: base, pointer: base.pointer, ...selections([...unchanged, changing, ...unrelated(count)]) });
      const { gets, store } = counting(base);
      const result = await publishWikiCatalog({
        store,
        pointer: base.pointer,
        ...selections([...unchanged, change, ...unrelated(count)]),
        ...(packageIds === undefined ? {} : { packageIds }),
      });
      return { gets: gets.length, writes: result.writes };
    };
    const named = [otherPackage.packageId];
    const rows: Record<string, Record<number, Readonly<{ gets: number; writes: number }>>> = {};
    for (const [label, change, packageIds] of [
      ['every package, body edit', edited(''), undefined],
      ['named package, body edit', edited(''), named],
      ['every package, summary edit', edited('Changed.'), undefined],
      ['named package, summary edit', edited('Changed.'), named],
    ] as const) {
      rows[label] = { 4: await measure(4, change, packageIds), 16: await measure(16, change, packageIds) };
    }

    const growth = (label: string) => rows[label]![16]!.gets - rows[label]![4]!.gets;
    // Every package: each unrelated Dataset's projection and manifest digest.
    expect(growth('every package, body edit')).toBe(24);
    expect(growth('every package, summary edit')).toBe(24);
    // Named package: nothing for unchanged indexes, and only each carried projection when they change.
    expect(growth('named package, body edit')).toBe(0);
    expect(growth('named package, summary edit')).toBe(12);
    expect(rows['named package, body edit']![16]!.writes).toBeLessThan(rows['named package, summary edit']![16]!.writes);
  });
});
