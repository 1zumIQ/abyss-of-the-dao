import { createHash } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { getActiveApplauseCharacterById } from '@daoyuan/content/character/registry';
import {
  parseWikiDatasetKey,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryFromStorage,
  wikiStoredEntryCodec,
  type WikiDatasetManifest,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiEntryNumber } from '@daoyuan/content/wiki-dataset/identity';
import {
  createDatasetCatalogSource,
  createPinnedCatalogSource,
  createWikiDatasetReader,
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
} from '@daoyuan/data/dataset-reader';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { findCharacterByName, type CatalogSource } from '@daoyuan/data/server/catalog';
import {
  createMemoryWikiDatasetStore as createMemoryStore,
  listProducedWikiDatasets as listed,
  producedWikiDatasetValues,
  putCanonicalWikiDatasetValue as putCanonical,
} from '@daoyuan/data/testing/wiki-dataset-store';
import {
  produceBuiltinWikiDatasets,
  publishesSameBuiltinContent,
  type ProducedBuiltinWikiDataset,
} from '@daoyuan/data/wiki-datasets';
import { WIKI_DATASET_RESOURCES } from '@daoyuan/content/wiki-dataset';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const sourceRevision = () => gitRevision;

let datasets: readonly ProducedBuiltinWikiDataset[];

function manifestOf(dataset: ProducedBuiltinWikiDataset): WikiDatasetManifest {
  const value = dataset.resources.find(({ key }) => key === wikiDatasetKeys.dataset(dataset.manifestRevision))?.value;
  const decoded = wikiDatasetManifestCodec.safeDecodeJson(value ?? '');
  if (!decoded.success) throw new Error(`${dataset.datasetId} has no decodable manifest`);
  return decoded.data.data;
}

function dataset(version: string): ProducedBuiltinWikiDataset {
  const found = datasets.find((candidate) => candidate.version === version);
  if (!found) throw new Error(`No Dataset for ${version}`);
  return found;
}

function documentOf(produced: ProducedBuiltinWikiDataset, id: string) {
  const entry = manifestOf(produced).entries.find((candidate) => candidate.id === id);
  const value = produced.resources.find(({ key }) => key === wikiDatasetKeys.entry(entry?.document ?? ''))?.value;
  const decoded = wikiStoredEntryCodec.safeDecodeJson(value ?? '');
  if (!decoded.success) throw new Error(`${produced.datasetId} has no document for ${id}`);
  return wikiEntryFromStorage(decoded.data.data);
}

beforeAll(async () => {
  datasets = await produceBuiltinWikiDatasets({ sourceRevision });
}, 120_000);

describe('produceBuiltinWikiDatasets', () => {
  it('produces one builtin Dataset per registered version', () => {
    expect(datasets.map(({ datasetId }) => datasetId))
      .toEqual(REGISTERED_VERSION_KEYS.map((version) => `builtin:${version}`));
  });

  it('yields identical bytes and revisions from the same checkout', async () => {
    const again = await produceBuiltinWikiDatasets({ sourceRevision });
    const keys = (produced: readonly ProducedBuiltinWikiDataset[]) => produced.map((item) => ({
      manifestRevision: item.manifestRevision,
      keys: item.resources.map(({ key }) => key),
    }));
    expect(keys(again)).toEqual(keys(datasets));
    // Compare the stored bytes themselves; equal strings need no digest.
    const changed = again.flatMap((item, index) => item.resources
      .filter(({ value }, position) => value !== datasets[index]!.resources[position]!.value)
      .map(({ key }) => key));
    expect(changed).toEqual([]);
  }, 120_000);

  it('keys every resource by the SHA-256 of its stored bytes', () => {
    for (const produced of datasets) {
      for (const { key, value } of produced.resources) {
        expect(parseWikiDatasetKey(key)?.revision).toBe(createHash('sha256').update(value, 'utf8').digest('hex'));
      }
    }
  });

  it('produces exactly the closure of keys its manifest reaches', () => {
    for (const produced of datasets) {
      const manifest = manifestOf(produced);
      const reached = new Set([
        wikiDatasetKeys.dataset(produced.manifestRevision),
        ...manifest.entries.map(({ document }) => wikiDatasetKeys.entry(document)),
        ...manifest.resources.map(({ resource }) => wikiDatasetKeys.resource(resource)),
        ...manifest.search.map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
      ]);
      expect(new Set(produced.resources.map(({ key }) => key))).toEqual(reached);
      for (const { document } of manifest.entries) {
        const value = produced.resources.find(({ key }) => key === wikiDatasetKeys.entry(document))?.value;
        expect(wikiStoredEntryCodec.currentSchema.safeParse(JSON.parse(value ?? 'null')).success).toBe(true);
      }
    }
  });

  it('references the Wiki read closure of each version, sharing the changelog', () => {
    const changelogs = new Set<string>();
    for (const produced of datasets) {
      const manifest = manifestOf(produced);
      expect(manifest.presentation).toEqual({ kind: 'builtin', version: produced.version });
      expect(manifest.resources.map(({ name }) => name)).toEqual([
        'changelog', 'dataset-index', 'fortune-index', 'gallery', 'lore-index', 'search-manifest', 'term-summaries',
      ]);
      expect(manifest.search.map(({ scope, kind }) => `${scope}.${kind}`)).toEqual([
        'characters.documents', 'characters.orama',
        'fortunes.documents', 'fortunes.orama',
        'lore.documents', 'lore.orama',
      ]);
      changelogs.add(manifest.resources.find(({ name }) => name === 'changelog')!.resource);
    }
    expect(changelogs.size).toBe(1);
  });

  it('carries one entry per generated character and Lore entry', async () => {
    for (const produced of datasets) {
      const index = await generatedCatalogSource.loadDatasetIndex(produced.version);
      const lore = await generatedCatalogSource.loadLoreIndex(produced.version);
      const entries = manifestOf(produced).entries;
      expect(entries.filter(({ kind }) => kind === 'character')).toHaveLength(index.stats.characterCount);
      expect(entries.filter(({ kind }) => kind === 'lore')).toHaveLength(lore.stats.loreCount);
      expect(produced.entryCount).toBe(entries.length);
    }
  });

  it('keeps reused numeric IDs apart: 241 is Lore in v51 and a character in v52', () => {
    const lore = documentOf(dataset('v51'), 'wiki:241');
    const character = documentOf(dataset('v52'), 'wiki:241');
    expect(lore).toMatchObject({ kind: 'lore', builtin: { id: 241 } });
    expect(character).toMatchObject({ kind: 'character', builtin: { id: 241 } });
  });

  it('numbers every character by its permanent applause identity', () => {
    for (const produced of datasets) {
      for (const entry of manifestOf(produced).entries.filter(({ kind }) => kind === 'character')) {
        expect(getActiveApplauseCharacterById(builtinWikiEntryNumber(entry.id) ?? Number.NaN)?.name).toBe(entry.title);
      }
    }
  });

  it('holds the complete generated record and its builtin source', async () => {
    const produced = dataset('v55');
    const { characters } = await generatedCatalogSource.loadDatasetIndex('v55');
    const characterId = characters[0]!.id;
    const character = documentOf(produced, `wiki:${characterId}`);
    const record = (await generatedCatalogSource.loadDatasetCharacter('v55', characterId)).character;
    expect(character).toMatchObject({
      kind: 'character',
      title: record.name,
      body: record.rawText,
      images: record.images,
      sources: [{ kind: 'builtin', version: 'v55', gitRevision }],
      facets: { gender: record.gender, realmTier: record.realmTier },
    });
    expect(character.kind === 'character' && character.builtin).toEqual(record);
    expect(character.summary).not.toBe('');

    const { entries } = await generatedCatalogSource.loadLoreIndex('v55');
    const loreRecord = (await generatedCatalogSource.loadLoreEntry('v55', entries[0]!.id)).entry;
    const lore = documentOf(produced, `wiki:${loreRecord.id}`);
    expect(lore).toMatchObject({ kind: 'lore', title: loreRecord.title.trim(), category: loreRecord.category });
    expect(lore.kind === 'lore' && lore.builtin).toEqual(loreRecord);
  });
});

// The Dataset catalog source over the Datasets produced above: one
// production serves the producer's and the reader's assertions.
describe('Dataset catalog source over the produced Datasets', () => {
  let produced: readonly ProducedBuiltinWikiDataset[];
  let datasetSource: CatalogSource;
  const producedValues = () => producedWikiDatasetValues(produced);

  beforeAll(() => {
    produced = datasets;
    const memory = createMemoryStore(producedValues());
    memory.publish(listed(produced));
    datasetSource = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));
  });

  it('reads the published gallery without opening character documents', async () => {
    const memory = createMemoryStore(producedValues());
    memory.publish(listed(produced));
    const source = createDatasetCatalogSource(createWikiDatasetReader({ store: memory }));
    const cards = await source.loadGalleryCharacters('v57');
    const index = await generatedCatalogSource.loadDatasetIndex('v57');
    expect(cards?.map(({ id }) => id)).toEqual(index.characters.map(({ id }) => id));
    expect(cards?.find(({ name }) => name === '林若悠')).toMatchObject({
      portrait: { url: expect.stringMatching(/^https:/u) },
      cardSummary: expect.any(String),
    });
    expect(memory.reads.some((key) => key.startsWith(wikiDatasetKeys.entryPrefix))).toBe(false);
  });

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

  it('reads each published value once in a request whose metadata and page resolve one route', async () => {
    const memory = createMemoryStore(producedValues());
    memory.publish(listed(produced));
    const loads = new Map<string, Promise<unknown>>();
    const source = createDatasetCatalogSource(createWikiDatasetReader({
      store: memory,
      request: <T>(key: string, load: () => Promise<T>) => {
        if (!loads.has(key)) loads.set(key, load());
        return loads.get(key) as Promise<T>;
      },
    }));

    const [metadata, page] = await Promise.all([
      findCharacterByName(source, 'v51', '林若悠'),
      findCharacterByName(source, 'v51', '玉灵宫圣女'),
      source.loadDatasetIndex('v51'),
    ]);

    expect(metadata?.name).toBe('林若悠');
    expect(page).toEqual(metadata);
    expect(memory.pointerReads).toBe(1);
    expect(memory.reads.filter((key) => key.startsWith('wiki:entry:'))).toHaveLength(1);
    expect(new Set(memory.reads).size).toBe(memory.reads.length);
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

describe('publishesSameBuiltinContent', () => {
  const otherRevision = 'fedcba9876543210fedcba9876543210fedcba98';

  /** A namespace holding the produced Dataset, with a manifest rewritten by `edit` stored beside it. */
  function published(produced: ProducedBuiltinWikiDataset, edit: (manifest: WikiDatasetManifest, values: Map<string, string>) => WikiDatasetManifest = (manifest) => manifest) {
    const values = new Map(produced.resources.map(({ key, value }) => [key, value]));
    const { canonicalJson, sha256 } = canonicalJsonIdentity(wikiDatasetManifestCodec.encode(edit(manifestOf(produced), values)));
    values.set(wikiDatasetKeys.dataset(sha256), canonicalJson);
    return { manifestRevision: sha256, values, read: async (key: string) => values.get(key) ?? null };
  }

  /** Stores the named resource again with another generation time and references that copy. */
  function regenerated(name: string, generatedAt: string) {
    return (manifest: WikiDatasetManifest, values: Map<string, string>): WikiDatasetManifest => ({
      ...manifest,
      resources: manifest.resources.map((reference) => {
        if (reference.name !== name) return reference;
        const value = JSON.parse(values.get(wikiDatasetKeys.resource(reference.resource))!) as { data: Record<string, unknown> };
        const text = `${JSON.stringify({ ...value, data: { ...value.data, generatedAt } }, null, 2)}\n`;
        const revision = createHash('sha256').update(text).digest('hex');
        values.set(wikiDatasetKeys.resource(revision), text);
        return { ...reference, resource: revision };
      }),
    });
  }

  it('accepts a manifest published under another source commit and generation time', async () => {
    const [earlier] = await produceBuiltinWikiDatasets({ versions: ['v55'], sourceRevision: () => otherRevision });
    // The same content under another commit changes every document, so every manifest revision differs.
    expect(earlier!.manifestRevision).not.toBe(dataset('v55').manifestRevision);
    const namespace = published(earlier!, regenerated(WIKI_DATASET_RESOURCES.datasetIndex, '2020-01-01T00:00:00.000Z'));
    expect(namespace.manifestRevision).not.toBe(earlier!.manifestRevision);

    await expect(publishesSameBuiltinContent(namespace)).resolves.toBe(true);
  });

  it('rejects a manifest whose rendered content differs', async () => {
    const renamed = published(dataset('v55'), (manifest) => ({
      ...manifest,
      entries: manifest.entries.map((entry, index) => (index === 0 ? { ...entry, title: `${entry.title}!` } : entry)),
    }));
    const changedIndex = published(dataset('v55'), (manifest, values) => {
      const reference = manifest.resources.find(({ name }) => name === WIKI_DATASET_RESOURCES.loreIndex)!;
      const value = JSON.parse(values.get(wikiDatasetKeys.resource(reference.resource))!) as { data: { stats: object } };
      const text = JSON.stringify({ ...value, data: { ...value.data, stats: { ...value.data.stats, loreCount: -1 } } });
      const revision = createHash('sha256').update(text).digest('hex');
      values.set(wikiDatasetKeys.resource(revision), text);
      return { ...manifest, resources: manifest.resources.map((item) => (item === reference ? { ...item, resource: revision } : item)) };
    });

    await expect(publishesSameBuiltinContent(renamed)).resolves.toBe(false);
    await expect(publishesSameBuiltinContent(changedIndex)).resolves.toBe(false);
  });

  it('rejects what it cannot read', async () => {
    const namespace = published(dataset('v55'), regenerated(WIKI_DATASET_RESOURCES.datasetIndex, '2020-01-01T00:00:00.000Z'));
    const manifest = wikiDatasetManifestCodec.decodeJson(namespace.values.get(wikiDatasetKeys.dataset(namespace.manifestRevision))!).data;
    const index = manifest.resources.find(({ name }) => name === WIKI_DATASET_RESOURCES.datasetIndex)!;
    namespace.values.delete(wikiDatasetKeys.resource(index.resource));

    await expect(publishesSameBuiltinContent(namespace)).resolves.toBe(false);
    await expect(publishesSameBuiltinContent({ manifestRevision: 'e'.repeat(64), read: async () => null })).resolves.toBe(false);
  });
});
