import { AsyncLocalStorage } from 'node:async_hooks';

import { beforeAll, describe, expect, it } from 'vitest';

import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  wikiEntryOwnSource,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalogDataset,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import {
  createDatasetCatalogSource,
  createPinnedCatalogSource,
  createWikiDatasetReader,
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type WikiDatasetRequestLoads,
} from '@daoyuan/data/dataset-reader';
import { generatedCatalogSource } from '@daoyuan/data/server';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import {
  createMemoryWikiDatasetStore as createMemoryStore,
  listProducedWikiDatasets as listed,
  producedWikiDatasetValues,
  type MemoryWikiDatasetStore as MemoryStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const fingerprint = 'f'.repeat(64);

/** Request loads that share each key's load among the reads one request starts. */
function createRequests(): Readonly<{
  request: WikiDatasetRequestLoads;
  inRequest<T>(run: () => Promise<T>): Promise<T>;
}> {
  const scopes = new AsyncLocalStorage<Map<string, Promise<unknown>>>();
  return {
    request: <T>(key: string, load: () => Promise<T>) => {
      const loads = scopes.getStore();
      if (loads === undefined) return load();
      if (!loads.has(key)) loads.set(key, load());
      return loads.get(key) as Promise<T>;
    },
    inRequest: (run) => scopes.run(new Map(), run),
  };
}

/** Stores one canonical JSON value under its content-derived key and returns its revision. */
function putCanonical(to: MemoryStore, key: (revision: string) => string, value: unknown): string {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
  to.values.set(key(sha256), canonicalJson);
  return sha256;
}

const source = { kind: 'builtin', version: 'v55', gitRevision } as const;

function characterDocument(overrides: Partial<WikiEntryDocument> = {}): WikiEntryDocument {
  return {
    id: 'wiki:1',
    kind: 'character',
    title: 'Character',
    aliases: [],
    keywords: [],
    summary: '',
    body: '',
    images: [],
    sources: [source],
    facets: {},
    ...overrides,
  } as WikiEntryDocument;
}

/** One small Dataset whose manifest names one entry, one resource and one search artifact. */
function seedSmallDataset(to: MemoryStore, datasetId = 'builtin:v55', document = characterDocument()) {
  const documentRevision = putCanonical(to, wikiDatasetKeys.entry, wikiEntryDocumentCodec.encode(document));
  const resourceText = '{"named":true}';
  const resourceRevision = 'a'.repeat(64);
  to.values.set(wikiDatasetKeys.resource(resourceRevision), resourceText);
  const searchText = '{"search":true}';
  const searchRevision = 'b'.repeat(64);
  to.values.set(wikiDatasetKeys.search(searchRevision, 'characters'), searchText);
  const manifestRevision = putCanonical(to, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
    datasetId,
    presentation: { kind: 'builtin', version: 'v55' },
    entries: [{
      id: document.id,
      kind: document.kind,
      title: document.title,
      aliases: document.aliases,
      document: documentRevision,
      source,
    }],
    resources: [{ name: 'notes', resource: resourceRevision }],
    search: [{ scope: 'characters', kind: 'orama', resource: searchRevision }],
  }));
  return {
    listed: { datasetId, source: 'builtin', manifest: manifestRevision } as WikiCatalogDataset,
    documentRevision,
    resourceText,
    searchText,
  };
}

describe('Wiki Dataset reader', () => {
  it('reads entries, named resources and search artifacts of a listed Dataset', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const catalogRevision = memory.publish([seeded.listed]);
    const reader = createWikiDatasetReader({ store: memory });

    const catalog = await reader.catalog();
    expect(catalog).toMatchObject({ revision: catalogRevision, fingerprint, datasets: [seeded.listed] });
    const dataset = await reader.dataset('builtin:v55');
    expect(dataset?.manifestRevision).toBe(seeded.listed.manifest);
    await expect(dataset?.entry('wiki:1', 'character')).resolves.toEqual(characterDocument());
    await expect(dataset?.entry('wiki:1', 'lore')).resolves.toBeNull();
    await expect(dataset?.entry('wiki:2', 'character')).resolves.toBeNull();
    await expect(dataset?.resource('notes')).resolves.toBe(seeded.resourceText);
    await expect(dataset?.resource('absent')).resolves.toBeNull();
    await expect(dataset?.search('characters', 'orama')).resolves.toBe(seeded.searchText);
    await expect(dataset?.search('characters', 'documents')).resolves.toBeNull();
  });

  it('lists a Workshop Dataset\'s entries and finds the Dataset of a Workshop entry', async () => {
    const memory = createMemoryStore();
    const entryId = 'workshop:0198c0de-0000-7000-8000-000000000001';
    const document = characterDocument({
      id: entryId,
      sources: [{
        kind: 'workshop',
        releaseId: '0198c0de-0000-7000-8000-0000000000aa',
        entryId: entryId.slice('workshop:'.length),
        version: '1.0.0',
      }],
    });
    const documentRevision = putCanonical(memory, wikiDatasetKeys.entry, wikiEntryDocumentCodec.encode(document));
    const presentation = { kind: 'workshop', packageId: 'dlc:daoyuan.pack', title: 'Pack' } as const;
    const summary = {
      id: document.id,
      kind: document.kind,
      title: document.title,
      aliases: [],
      document: documentRevision,
      source: wikiEntryOwnSource(document),
    };
    const manifest = putCanonical(memory, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
      datasetId: 'workshop:dlc:daoyuan.pack',
      presentation,
      entries: [summary],
      resources: [],
      search: [],
    }));
    const builtin = seedSmallDataset(memory);
    memory.publish(
      [builtin.listed, { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest }],
      fingerprint,
      { [entryId]: 'workshop:dlc:daoyuan.pack' },
    );
    const reader = createWikiDatasetReader({ store: memory });

    const catalog = await reader.catalog();
    const dataset = await catalog.workshopEntryDataset(entryId);
    expect(dataset).toMatchObject({ datasetId: 'workshop:dlc:daoyuan.pack', presentation, entries: [summary] });
    await expect(dataset?.entry(entryId, 'character')).resolves.toEqual(document);
    await expect(catalog.workshopEntryDataset('workshop:0198c0de-0000-7000-8000-000000000002'))
      .resolves.toBeNull();
    // A builtin ID is no Workshop entry, whatever the index object inherits.
    await expect(catalog.workshopEntryDataset('wiki:1')).resolves.toBeNull();
    await expect(catalog.workshopEntryDataset('constructor')).resolves.toBeNull();

    // A catalog without Workshop Datasets carries no index and reads none.
    memory.publish([builtin.listed]);
    await expect((await reader.catalog()).workshopEntryDataset(entryId)).resolves.toBeNull();
  });

  it('reads the catalog\'s Workshop indexes once per revision and its Workshop search', async () => {
    const memory = createMemoryStore();
    const packages = [{ packageId: 'dlc:daoyuan.pack', title: 'Pack' }];
    const id = 'workshop:0198c0de-0000-7000-8000-000000000001';
    const characters = { packages, characters: [{ id, packageId: 'dlc:daoyuan.pack', title: '林', summary: '', facets: { gender: '女' } }] };
    const lore = { packages, lore: [{ id, packageId: 'dlc:daoyuan.pack', title: 'Gate', aliases: [], category: 'places' }] };
    const workshopCharacters = putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopCharacterIndexCodec.encode(characters));
    const workshopLore = putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopLoreIndexCodec.encode(lore));
    const manifest = 'c'.repeat(64);
    memory.values.set(wikiDatasetKeys.resource(manifest), '{"manifest":true}');
    const artifact = { scope: 'lore', kind: 'orama', resource: 'd'.repeat(64) } as const;
    memory.values.set(wikiDatasetKeys.search(artifact.resource, artifact.scope), '{"orama":true}');
    const workshopEntries = putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({ datasets: {} }));
    const catalogRevision = putCanonical(memory, wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
      fingerprint,
      datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: 'f'.repeat(64) }],
      workshopEntries,
      workshopCharacters,
      workshopLore,
      workshopSearch: { manifest, artifacts: [artifact] },
    }));
    memory.pointer = wikiCurrentPointerCodec.encodeJson({ catalog: catalogRevision });
    const reader = createWikiDatasetReader({ store: memory });

    const catalog = await reader.catalog();
    await expect(catalog.workshopCharacters()).resolves.toEqual(characters);
    await expect(catalog.workshopLore()).resolves.toEqual(lore);
    const reads = memory.reads.length;
    await expect(catalog.workshopCharacters()).resolves.toEqual(characters);
    await expect(catalog.workshopLore()).resolves.toEqual(lore);
    expect(memory.reads.length).toBe(reads);
    expect(catalog.workshopSearch).toMatchObject({ manifestRevision: manifest });
    await expect(catalog.workshopSearch?.manifest()).resolves.toBe('{"manifest":true}');
    await expect(reader.searchArtifactAt(artifact.resource, artifact.scope)).resolves.toBe('{"orama":true}');

    // A catalog without Workshop Datasets names no Workshop resource.
    memory.publish([]);
    const bare = await reader.catalog();
    await expect(bare.workshopCharacters()).resolves.toBeNull();
    await expect(bare.workshopLore()).resolves.toBeNull();
    expect(bare.workshopSearch).toBeNull();
  });

  it('reads the catalog\'s citation index once per revision, and null when it names none', async () => {
    const memory = createMemoryStore();
    const datasetId = 'workshop:dlc:daoyuan.pack';
    const citations = {
      cited: [{
        datasetId,
        id: 'workshop:0198c0de-0000-7000-8000-000000000002',
        citedBy: [{ datasetId, id: 'workshop:0198c0de-0000-7000-8000-000000000001', kind: 'lore' as const }],
      }],
    };
    const indexes = {
      workshopEntries: putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({ datasets: {} })),
      workshopCharacters: putCanonical(
        memory,
        wikiDatasetKeys.resource,
        wikiWorkshopCharacterIndexCodec.encode({ packages: [], characters: [] }),
      ),
      workshopLore: putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopLoreIndexCodec.encode({ packages: [], lore: [] })),
    };
    const workshopCatalog = (extra: Record<string, string>) => putCanonical(memory, wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
      fingerprint,
      datasets: [{ datasetId, source: 'workshop', manifest: 'f'.repeat(64) }],
      ...indexes,
      ...extra,
    }));
    const workshopCitations = putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopCitationIndexCodec.encode(citations));
    const reader = createWikiDatasetReader({ store: memory });

    const catalog = await reader.catalogAt(workshopCatalog({ workshopCitations }));
    await expect(catalog!.workshopCitations()).resolves.toEqual(citations);
    const reads = memory.reads.length;
    await expect(catalog!.workshopCitations()).resolves.toEqual(citations);
    expect(memory.reads.length).toBe(reads);

    // A catalog written before the citation index names none.
    const older = await reader.catalogAt(workshopCatalog({}));
    await expect(older!.workshopCitations()).resolves.toBeNull();
  });

  it('reports an undecodable Workshop index as retryable', async () => {
    const memory = createMemoryStore();
    const broken = 'e'.repeat(64);
    memory.values.set(wikiDatasetKeys.resource(broken), '{"schemaVersion":1,"data":{"packages":[]}}');
    const workshopEntries = putCanonical(memory, wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({ datasets: {} }));
    const workshopLore = putCanonical(
      memory,
      wikiDatasetKeys.resource,
      wikiWorkshopLoreIndexCodec.encode({ packages: [], lore: [] }),
    );
    const catalogRevision = putCanonical(memory, wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
      fingerprint,
      datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: 'f'.repeat(64) }],
      workshopEntries,
      workshopCharacters: broken,
      workshopLore,
    }));
    memory.pointer = wikiCurrentPointerCodec.encodeJson({ catalog: catalogRevision });

    const catalog = await createWikiDatasetReader({ store: memory }).catalog();
    await expect(catalog.workshopCharacters()).rejects.toMatchObject({
      name: 'WikiDatasetUnavailableError',
      key: wikiDatasetKeys.resource(broken),
    });
  });

  it('returns null for a Dataset the catalog does not list', async () => {
    const memory = createMemoryStore();
    memory.publish([seedSmallDataset(memory).listed]);
    const reader = createWikiDatasetReader({ store: memory });

    await expect(reader.dataset('builtin:v54')).resolves.toBeNull();
    await expect(createDatasetCatalogSource(reader).loadDatasetIndex('v54'))
      .rejects.toBeInstanceOf(WikiDatasetNotListedError);
  });

  it('reads the pointer once per request and sees a moved pointer in the next one', async () => {
    const memory = createMemoryStore();
    const first = seedSmallDataset(memory);
    const firstCatalog = memory.publish([first.listed]);
    const requests = createRequests();
    const reader = createWikiDatasetReader({ store: memory, request: requests.request });
    let secondCatalog = '';

    await requests.inRequest(async () => {
      await Promise.all([reader.catalog(), reader.dataset('builtin:v55'), reader.dataset('builtin:v54')]);
      secondCatalog = memory.publish([], 'e'.repeat(64));
      await expect(reader.catalog()).resolves.toMatchObject({ revision: firstCatalog });
      await expect(reader.dataset('builtin:v55')).resolves.not.toBeNull();
    });
    expect(memory.pointerReads).toBe(1);

    await requests.inRequest(async () => {
      await expect(reader.catalog()).resolves.toMatchObject({ revision: secondCatalog, datasets: [] });
      await expect(reader.dataset('builtin:v55')).resolves.toBeNull();
    });
    expect(memory.pointerReads).toBe(2);
  });

  it('shares a read in flight inside one request only and keeps settled values for later requests', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    memory.publish([seeded.listed]);
    const requests = createRequests();
    const reader = createWikiDatasetReader({ store: memory, request: requests.request });
    const readsOf = (key: string) => memory.reads.filter((read) => read === key).length;
    const manifestKey = wikiDatasetKeys.dataset(seeded.listed.manifest);
    const entryKey = wikiDatasetKeys.entry(seeded.documentRevision);
    const readEntryTwice = () => requests.inRequest(async () => {
      const dataset = (await reader.dataset('builtin:v55'))!;
      await Promise.all([dataset.entry('wiki:1', 'character'), dataset.entry('wiki:1', 'character')]);
    });

    // Two requests in flight at once each read the manifest and the entry themselves, once.
    await Promise.all([readEntryTwice(), readEntryTwice()]);
    expect(readsOf(manifestKey)).toBe(2);
    expect(readsOf(entryKey)).toBe(2);

    // The settled manifest and entry document serve a later request without a read.
    await readEntryTwice();
    expect(readsOf(manifestKey)).toBe(2);
    expect(readsOf(entryKey)).toBe(2);
  });

  it('resolves the pointer on every read without request loads and never serves a superseded catalog', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const listedCatalog = memory.publish([seeded.listed]);
    const reader = createWikiDatasetReader({ store: memory });

    await expect(reader.dataset('builtin:v55')).resolves.not.toBeNull();
    const emptyCatalog = memory.publish([], 'e'.repeat(64));
    await expect(reader.catalog()).resolves.toMatchObject({ revision: emptyCatalog });
    await expect(reader.dataset('builtin:v55')).resolves.toBeNull();

    memory.pointer = wikiCurrentPointerCodec.encodeJson({ catalog: listedCatalog });
    const catalogReads = memory.reads.length;
    await expect(reader.catalog()).resolves.toMatchObject({ revision: listedCatalog });
    // The immutable catalog itself comes from the isolate's revision-keyed memo.
    expect(memory.reads.length).toBe(catalogReads);
    expect(memory.pointerReads).toBe(4);
  });

  it('reports a missing or undecodable pointer as retryable', async () => {
    const memory = createMemoryStore();
    const reader = createWikiDatasetReader({ store: memory });

    await expect(reader.catalog()).rejects.toMatchObject({
      name: 'WikiDatasetUnavailableError',
      retryable: true,
      key: wikiDatasetKeys.current,
    });
    memory.pointer = '{"schemaVersion":1,"data":{}}';
    await expect(reader.catalog()).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('reports missing catalog, manifest and entry bytes as retryable, then recovers once they arrive', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const catalogRevision = memory.publish([seeded.listed]);
    const withheld = (key: string) => {
      const value = memory.values.get(key)!;
      memory.values.delete(key);
      return () => memory.values.set(key, value);
    };

    for (const key of [
      wikiDatasetKeys.catalog(catalogRevision),
      wikiDatasetKeys.dataset(seeded.listed.manifest),
      wikiDatasetKeys.entry(seeded.documentRevision),
    ]) {
      // A fresh isolate: values read once are memoized by their revision.
      const reader = createWikiDatasetReader({ store: memory });
      const restore = withheld(key);
      const read = reader.dataset('builtin:v55').then((dataset) => dataset?.entry('wiki:1', 'character'));
      await expect(read).rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', retryable: true, key });
      restore();
      await expect(reader.dataset('builtin:v55').then((dataset) => dataset?.entry('wiki:1', 'character')))
        .resolves.toEqual(characterDocument());
    }
  });

  it('reports a failing store read and undecodable referenced bytes as retryable', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    memory.publish([seeded.listed]);
    const failure = new Error('KV read failed');
    const reader = createWikiDatasetReader({
      store: {
        getPointer: () => memory.getPointer(),
        getReferenced: async () => { throw failure; },
        getRequested: async () => { throw failure; },
      },
    });
    await expect(reader.catalog()).rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', cause: failure });

    memory.values.set(wikiDatasetKeys.entry(seeded.documentRevision), '{"schemaVersion":1}');
    const dataset = await createWikiDatasetReader({ store: memory }).dataset('builtin:v55');
    await expect(dataset?.entry('wiki:1', 'character')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('rejects an entry document that is not the entry its manifest references', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    memory.publish([seeded.listed]);
    memory.values.set(
      wikiDatasetKeys.entry(seeded.documentRevision),
      wikiEntryDocumentCodec.encodeJson(characterDocument({ id: 'wiki:2' })),
    );
    const dataset = await createWikiDatasetReader({ store: memory }).dataset('builtin:v55');

    await expect(dataset?.entry('wiki:1', 'character')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('memoizes a decoded resource by revision and reports a throwing decoder as retryable', async () => {
    const memory = createMemoryStore();
    memory.publish([seedSmallDataset(memory).listed]);
    const dataset = await createWikiDatasetReader({ store: memory }).dataset('builtin:v55');
    const decode = (text: string) => JSON.parse(text) as unknown;

    const decoded = await dataset?.decodedResource('notes', decode);
    expect(decoded).toEqual({ named: true });
    const reads = memory.reads.length;
    await expect(dataset?.decodedResource('notes', decode)).resolves.toBe(decoded);
    expect(memory.reads.length).toBe(reads);
    await expect(dataset?.decodedResource('absent', decode)).resolves.toBeNull();
    await expect(dataset?.decodedResource('notes', () => {
      throw new Error('Unknown format');
    })).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});

describe('Wiki Dataset reader revisions pinned by a URL', () => {
  it('opens a catalog and a manifest by revision without the pointer', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const catalogRevision = memory.publish([seeded.listed]);
    memory.pointer = null;
    const reader = createWikiDatasetReader({ store: memory });

    const catalog = await reader.catalogAt(catalogRevision);
    expect(catalog).toMatchObject({ revision: catalogRevision, datasets: [seeded.listed] });
    await expect(catalog?.dataset('builtin:v55').then((dataset) => dataset?.entry('wiki:1', 'character')))
      .resolves.toEqual(characterDocument());
    // A fresh isolate: the catalog read above memoized the manifest by its revision.
    const dataset = await createWikiDatasetReader({ store: memory }).datasetAt(seeded.listed.manifest);
    expect(dataset).toMatchObject({ datasetId: 'builtin:v55', manifestRevision: seeded.listed.manifest });
    await expect(dataset?.search('characters', 'orama')).resolves.toBe(seeded.searchText);
    expect(memory.pointerReads).toBe(0);
    // Only the URL-named keys are requested reads; what they reference is not.
    expect(memory.requestedReads).toEqual([
      wikiDatasetKeys.catalog(catalogRevision),
      wikiDatasetKeys.dataset(seeded.listed.manifest),
    ]);
    expect(memory.reads).not.toContain(wikiDatasetKeys.catalog(catalogRevision));
  });

  it('reads a resource and a search artifact by revision without the pointer or a catalog', async () => {
    const memory = createMemoryStore();
    const resource = 'c'.repeat(64);
    const artifact = 'd'.repeat(64);
    memory.values.set(wikiDatasetKeys.resource(resource), '{"manifest":true}');
    memory.values.set(wikiDatasetKeys.search(artifact, 'lore'), '{"orama":true}');
    const reader = createWikiDatasetReader({ store: memory });

    await expect(reader.resourceAt(resource)).resolves.toBe('{"manifest":true}');
    await expect(reader.searchArtifactAt(artifact, 'lore')).resolves.toBe('{"orama":true}');
    expect(memory.pointerReads).toBe(0);
    // Only the URL-named resource is a requested read; the artifact a verified manifest names is not.
    expect(memory.requestedReads).toEqual([wikiDatasetKeys.resource(resource)]);
    expect(memory.reads).toEqual([wikiDatasetKeys.search(artifact, 'lore')]);
  });

  it('answers a missing revision with null and does not remember that it was missing', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const catalogRevision = memory.publish([seeded.listed]);
    const catalogKey = wikiDatasetKeys.catalog(catalogRevision);
    const manifestKey = wikiDatasetKeys.dataset(seeded.listed.manifest);
    const resource = 'a'.repeat(64);
    const resourceKey = wikiDatasetKeys.resource(resource);
    const catalogText = memory.values.get(catalogKey)!;
    const manifestText = memory.values.get(manifestKey)!;
    const resourceText = memory.values.get(resourceKey)!;
    memory.values.delete(catalogKey);
    memory.values.delete(manifestKey);
    memory.values.delete(resourceKey);
    const reader = createWikiDatasetReader({ store: memory });

    await expect(reader.catalogAt(catalogRevision)).resolves.toBeNull();
    await expect(reader.datasetAt(seeded.listed.manifest)).resolves.toBeNull();
    await expect(reader.resourceAt(resource)).resolves.toBeNull();
    memory.values.set(catalogKey, catalogText);
    memory.values.set(manifestKey, manifestText);
    memory.values.set(resourceKey, resourceText);
    await expect(reader.catalogAt(catalogRevision)).resolves.toMatchObject({ revision: catalogRevision });
    await expect(reader.datasetAt(seeded.listed.manifest)).resolves.toMatchObject({ datasetId: 'builtin:v55' });
    await expect(reader.resourceAt(resource)).resolves.toBe(resourceText);
  });

  it('keeps no resource text for later requests', async () => {
    const memory = createMemoryStore();
    const resource = 'c'.repeat(64);
    memory.values.set(wikiDatasetKeys.resource(resource), '{"manifest":true}');
    const reader = createWikiDatasetReader({ store: memory });
    await expect(reader.resourceAt(resource)).resolves.toBe('{"manifest":true}');

    memory.values.delete(wikiDatasetKeys.resource(resource));

    await expect(reader.resourceAt(resource)).resolves.toBeNull();
  });

  it('keeps failed reads, undecodable bytes and missing references retryable', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    memory.publish([seeded.listed]);
    const failure = new Error('KV read failed');
    const failing = createWikiDatasetReader({
      store: { ...memory, getRequested: async () => { throw failure; } },
    });
    await expect(failing.datasetAt(seeded.listed.manifest))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', cause: failure });
    await expect(failing.resourceAt('a'.repeat(64)))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', cause: failure });

    const undecodable = 'c'.repeat(64);
    memory.values.set(wikiDatasetKeys.dataset(undecodable), '{"schemaVersion":1}');
    const reader = createWikiDatasetReader({ store: memory });
    await expect(reader.datasetAt(undecodable)).rejects.toBeInstanceOf(WikiDatasetUnavailableError);

    // A catalog that a URL pins must still reach every manifest it references.
    const dangling = memory.publish([{ ...seeded.listed, manifest: 'd'.repeat(64) }], 'e'.repeat(64));
    const catalog = await reader.catalogAt(dangling);
    await expect(catalog?.dataset('builtin:v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
    // So must a verified search manifest reach every artifact it names.
    const missing = wikiDatasetKeys.search('e'.repeat(64), 'lore');
    await expect(reader.searchArtifactAt('e'.repeat(64), 'lore'))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', key: missing });
  });

  it('shares revision-keyed values between pinned and current reads but checks a listed ID', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const v54 = seedSmallDataset(memory, 'builtin:v54');
    const reader = createWikiDatasetReader({ store: memory });
    await expect(reader.datasetAt(v54.listed.manifest)).resolves.toMatchObject({ datasetId: 'builtin:v54' });

    memory.publish([{ ...seeded.listed, manifest: v54.listed.manifest }]);
    await expect(reader.dataset('builtin:v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('reads a catalog source from one pinned catalog or one pinned Dataset', async () => {
    const memory = createMemoryStore();
    const seeded = seedSmallDataset(memory);
    const catalogRevision = memory.publish([seeded.listed]);
    const reader = createWikiDatasetReader({ store: memory });
    memory.publish([], 'e'.repeat(64));

    const catalog = await reader.catalogAt(catalogRevision);
    const dataset = await reader.datasetAt(seeded.listed.manifest);
    for (const pinned of [catalog!, dataset!]) {
      const source = createPinnedCatalogSource(pinned);
      // The small Dataset has no dataset index; the read reaches its manifest, not the moved pointer.
      await expect(source.loadDatasetIndex('v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
      await expect(source.loadDatasetIndex('v54')).rejects.toBeInstanceOf(WikiDatasetNotListedError);
    }
  });
});

describe('Dataset catalog source', () => {
  let produced: readonly ProducedBuiltinWikiDataset[];
  let datasetSource: CatalogSource;
  const producedValues = () => producedWikiDatasetValues(produced);

  beforeAll(async () => {
    produced = await produceBuiltinWikiDatasets({ sourceRevision: () => gitRevision });
    const memory = createMemoryStore(producedValues());
    memory.publish(listed(produced));
    datasetSource = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));
  }, 120_000);

  it('equals the generated source for every registered version', async () => {
    const equal = async <Value>(read: (from: CatalogSource) => Promise<Value>) => {
      expect(await read(datasetSource)).toEqual(await read(generatedCatalogSource));
    };

    await equal((from) => from.loadCatalogChangelog());
    for (const version of REGISTERED_VERSION_KEYS) {
      await equal((from) => from.loadDatasetIndex(version));
      await equal((from) => from.loadLoreIndex(version));
      await equal((from) => from.loadFortuneIndex(version));
      await equal((from) => from.loadTermSummaryFile(version));
      const index = await generatedCatalogSource.loadDatasetIndex(version);
      for (const { id } of index.characters) await equal((from) => from.loadDatasetCharacter(version, id));
      const loreIndex = await generatedCatalogSource.loadLoreIndex(version);
      for (const { id } of loreIndex.entries) await equal((from) => from.loadLoreEntry(version, id));
    }
  }, 120_000);

  it('reads the same values through a pinned catalog and a pinned Dataset', async () => {
    const memory = createMemoryStore(producedValues());
    const catalogRevision = memory.publish(listed(produced));
    memory.publish([], 'e'.repeat(64));
    const reader = createWikiDatasetReader({ store: memory });
    const version = REGISTERED_VERSION_KEYS.at(-1)!;
    const manifest = produced.find((dataset) => dataset.version === version)!.manifestRevision;
    const fromCatalog = createPinnedCatalogSource((await reader.catalogAt(catalogRevision))!);
    const fromDataset = createPinnedCatalogSource((await reader.datasetAt(manifest))!);

    for (const source of [fromCatalog, fromDataset]) {
      expect(await source.loadDatasetIndex(version)).toEqual(await generatedCatalogSource.loadDatasetIndex(version));
      expect(await source.loadLoreIndex(version)).toEqual(await generatedCatalogSource.loadLoreIndex(version));
    }
    await expect(fromCatalog.loadDatasetIndex(REGISTERED_VERSION_KEYS[0]!))
      .resolves.toEqual(await generatedCatalogSource.loadDatasetIndex(REGISTERED_VERSION_KEYS[0]!));
    await expect(fromDataset.loadDatasetIndex(REGISTERED_VERSION_KEYS[0]!)).rejects.toBeInstanceOf(WikiDatasetNotListedError);
  });

  it('keeps the generated loaders\' missing-entry semantics', async () => {
    const version = REGISTERED_VERSION_KEYS.at(-1)!;
    const loreIndex = await generatedCatalogSource.loadLoreIndex(version);
    const loreId = loreIndex.entries[0]!.id;

    await expect(datasetSource.loadDatasetCharacter(version, loreId))
      .rejects.toThrow(`Missing dataset character ${loreId} for ${version}`);
    await expect(datasetSource.loadLoreEntry(version, 99_999))
      .rejects.toThrow(`Missing lore entry 99999 for ${version}`);
  });

  it('reads the changelog of the newest registered version the catalog lists', async () => {
    const memory = createMemoryStore(producedValues());
    memory.publish(listed(produced.slice(0, 1)));
    const oldest = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));
    await expect(oldest.loadCatalogChangelog()).resolves.toEqual(await generatedCatalogSource.loadCatalogChangelog());

    memory.publish([]);
    await expect(oldest.loadCatalogChangelog()).rejects.toBeInstanceOf(WikiDatasetNotListedError);
  });

  it('treats a builtin document without its generated record as unusable bytes', async () => {
    const memory = createMemoryStore();
    memory.publish([seedSmallDataset(memory).listed]);
    const reader = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));

    await expect(reader.loadDatasetCharacter('v55', 1)).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
    await expect(reader.loadDatasetIndex('v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('checks the identity of manifests and named resources', async () => {
    const memory = createMemoryStore(producedValues());
    const [v54, v55] = (['v54', 'v55'] as const).map((version) => produced.find((item) => item.version === version)!);
    const manifestOf = (dataset: ProducedBuiltinWikiDataset) => wikiDatasetManifestCodec.decodeJson(
      memory.values.get(wikiDatasetKeys.dataset(dataset.manifestRevision))!,
    ).data;
    const borrowed = manifestOf(v55);
    const v54Index = manifestOf(v54).resources.find(({ name }) => name === 'dataset-index')!;
    const mixed = putCanonical(memory, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
      ...borrowed,
      resources: borrowed.resources.map((resource) => resource.name === 'dataset-index' ? v54Index : resource),
    }));
    const read = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));

    memory.publish([{ datasetId: 'builtin:v55', source: 'builtin', manifest: mixed }]);
    await expect(read.loadDatasetIndex('v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
    await expect(read.loadLoreIndex('v55')).resolves.toEqual(await generatedCatalogSource.loadLoreIndex('v55'));

    // A manifest describing another Dataset is not the one the catalog lists.
    memory.publish([{ datasetId: 'builtin:v55', source: 'builtin', manifest: v54.manifestRevision }]);
    await expect(read.loadLoreIndex('v55')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});
