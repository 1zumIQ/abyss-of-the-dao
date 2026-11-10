import 'server-only';

import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId, wikiDatasetKeys, type WikiEntryKind } from '@daoyuan/content/wiki-dataset';
import {
  catalogChangelogCodec,
  datasetFortuneIndexCodec,
  datasetIndexCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
} from '@daoyuan/data/artifacts';
import type { CatalogSource } from '@daoyuan/data/server/catalog';

import { termSummaryFileCodec } from '../term-summaries/contracts';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiCatalog,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from './reader';

type EnvelopeCodec<Data> = Readonly<{
  safeDecodeJson(raw: string): { success: true; data: { data: Data } } | { success: false; error: unknown };
}>;

/** One decoder per resource name: decoded values are memoized by name and revision. */
function envelopeDecoder<Data>(codec: EnvelopeCodec<Data>, label: string): (text: string) => Data {
  return (text) => {
    const decoded = codec.safeDecodeJson(text);
    if (!decoded.success) throw new Error(`Invalid ${label}`, { cause: decoded.error });
    return decoded.data.data;
  };
}

const decodeChangelog = envelopeDecoder(catalogChangelogCodec, 'Catalog changelog');
const decodeDatasetIndex = envelopeDecoder(datasetIndexCodec, 'dataset index');
const decodeLoreIndex = envelopeDecoder(datasetLoreIndexCodec, 'lore index');
const decodeFortuneIndex = envelopeDecoder(datasetFortuneIndexCodec, 'fortune index');
const decodeTermSummaries = envelopeDecoder(termSummaryFileCodec, 'term summary file');

function manifestKey(dataset: PinnedWikiDataset): string {
  return wikiDatasetKeys.dataset(dataset.manifestRevision);
}

/** Records only the identities; never the decoded data. */
function identityMismatch(dataset: PinnedWikiDataset, label: string, expected: string, actual: string): Error {
  return new WikiDatasetUnavailableError(
    `${label} of ${dataset.datasetId} belongs to ${actual}, not ${expected}`,
    { key: manifestKey(dataset) },
  );
}

/** The Datasets one source reads, by ID; null for a Dataset it does not list. */
type DatasetLookup = Readonly<{ dataset(datasetId: string): Promise<PinnedWikiDataset | null> }>;

/**
 * The builtin Datasets of a published catalog as a catalog source. Every
 * read resolves the current catalog through the reader, decodes with the
 * generated artifacts' codecs and checks the same identities as the
 * generated loaders.
 */
export function createDatasetCatalogSource(reader: Pick<WikiDatasetReader, 'catalog'>): CatalogSource {
  return createLookupCatalogSource(() => reader.catalog());
}

/**
 * The builtin Datasets of one pinned catalog, or one pinned Dataset alone, as
 * a catalog source. A resource whose URL pins a revision reads through it, so
 * every value comes from that revision whatever the pointer names now.
 */
export function createPinnedCatalogSource(pinned: PinnedWikiCatalog | PinnedWikiDataset): CatalogSource {
  const lookup: DatasetLookup = 'manifestRevision' in pinned
    ? { dataset: async (datasetId) => (datasetId === pinned.datasetId ? pinned : null) }
    : pinned;
  return createLookupCatalogSource(async () => lookup);
}

function createLookupCatalogSource(resolve: () => Promise<DatasetLookup>): CatalogSource {
  async function builtinDataset(version: ConcreteVersionKey): Promise<PinnedWikiDataset> {
    const datasetId = builtinWikiDatasetId(version);
    const dataset = await (await resolve()).dataset(datasetId);
    if (dataset === null) throw new WikiDatasetNotListedError(datasetId);
    return dataset;
  }

  async function namedResource<Data>(
    dataset: PinnedWikiDataset,
    name: string,
    decode: (text: string) => Data,
  ): Promise<Data> {
    const value = await dataset.decodedResource(name, decode);
    if (value === null) {
      throw new WikiDatasetUnavailableError(
        `${dataset.datasetId} has no ${name} resource`,
        { key: manifestKey(dataset) },
      );
    }
    return value;
  }

  async function versionResource<Data extends Readonly<{ sourceVersion: string }>>(
    version: ConcreteVersionKey,
    name: string,
    decode: (text: string) => Data,
  ): Promise<Data> {
    const dataset = await builtinDataset(version);
    const value = await namedResource(dataset, name, decode);
    if (value.sourceVersion !== version) throw identityMismatch(dataset, name, version, value.sourceVersion);
    return value;
  }

  async function builtinDocument(version: ConcreteVersionKey, kind: WikiEntryKind, id: number) {
    const dataset = await builtinDataset(version);
    const document = await dataset.entry(`wiki:${id}`, kind);
    return document === null ? null : { dataset, document };
  }

  function withoutBuiltinRecord(dataset: PinnedWikiDataset, kind: WikiEntryKind, id: number): Error {
    return new WikiDatasetUnavailableError(
      `The ${kind} entry wiki:${id} of ${dataset.datasetId} has no builtin record`,
      { key: manifestKey(dataset) },
    );
  }

  return Object.freeze({
    async loadCatalogChangelog(): Promise<readonly CatalogChangelogArtifactEntry[]> {
      // Every builtin manifest references the same cross-version changelog;
      // the newest registered version the catalog lists names the current one.
      const catalog = await resolve();
      const newestFirst = [...REGISTERED_VERSION_KEYS].reverse();
      for (const version of newestFirst) {
        const dataset = await catalog.dataset(builtinWikiDatasetId(version));
        if (dataset !== null) return (await namedResource(dataset, 'changelog', decodeChangelog)).entries;
      }
      throw new WikiDatasetNotListedError(builtinWikiDatasetId(newestFirst[0]!));
    },
    loadDatasetIndex: (version) => versionResource(version, 'dataset-index', decodeDatasetIndex),
    loadLoreIndex: (version) => versionResource(version, 'lore-index', decodeLoreIndex),
    loadFortuneIndex: (version) => versionResource(version, 'fortune-index', decodeFortuneIndex),
    async loadTermSummaryFile(version) {
      const dataset = await builtinDataset(version);
      const file = await namedResource(dataset, 'term-summaries', decodeTermSummaries);
      if (file.version !== version) throw identityMismatch(dataset, 'term-summaries', version, file.version);
      return file;
    },
    async loadDatasetCharacter(version, id) {
      const found = await builtinDocument(version, 'character', id);
      if (found === null) throw new Error(`Missing dataset character ${id} for ${version}`);
      const { dataset, document } = found;
      if (document.kind !== 'character' || document.builtin === undefined) {
        throw withoutBuiltinRecord(dataset, 'character', id);
      }
      if (document.builtin.id !== id) {
        throw identityMismatch(dataset, `character entry wiki:${id}`, `record ${id}`, `record ${document.builtin.id}`);
      }
      return { sourceVersion: version, character: document.builtin };
    },
    async loadLoreEntry(version, id) {
      const found = await builtinDocument(version, 'lore', id);
      if (found === null) throw new Error(`Missing lore entry ${id} for ${version}`);
      const { dataset, document } = found;
      if (document.kind !== 'lore' || document.builtin === undefined) {
        throw withoutBuiltinRecord(dataset, 'lore', id);
      }
      if (document.builtin.id !== id) {
        throw identityMismatch(dataset, `lore entry wiki:${id}`, `record ${id}`, `record ${document.builtin.id}`);
      }
      return { sourceVersion: version, entry: document.builtin };
    },
  });
}
