import 'server-only';

import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { WIKI_DATASET_RESOURCES, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import {
  builtinWikiDatasetId,
  builtinWikiEntryId,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset/identity';
import {
  catalogChangelogCodec,
  datasetFortuneIndexCodec,
  datasetGalleryCodec,
  datasetIndexCodec,
  datasetLoreIndexCodec,
  type CatalogChangelogArtifactEntry,
} from '@daoyuan/data/artifacts';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { termSummaryFileCodec } from '../term-summaries/contracts';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiCatalog,
  type PinnedWikiDataset,
  type StoredTextCodec,
  type WikiDatasetReader,
} from './reader';

/** One decoder per resource name: decoded values are memoized by name and revision. */
function envelopeDecoder<Data>(codec: StoredTextCodec<Data>, label: string): (text: string) => Data {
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
const decodeGallery = envelopeDecoder(datasetGalleryCodec, 'gallery');
const decodeTermSummaries = envelopeDecoder(termSummaryFileCodec, 'term summary file');

function manifestKey(dataset: PinnedWikiDataset): string {
  return wikiDatasetKeys.dataset(dataset.manifestRevision);
}

/** Records only the identities; never the decoded data. */
function identityMismatch(
  dataset: PinnedWikiDataset,
  resource: string,
  label: string,
  expected: string,
  actual: string,
): Error {
  return new WikiDatasetUnavailableError(
    `${label} of ${dataset.datasetId} belongs to ${actual}, not ${expected}`,
    { key: manifestKey(dataset), reason: 'mismatched', resource },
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
    ? { dataset: (datasetId) => Promise.resolve(datasetId === pinned.datasetId ? pinned : null) }
    : pinned;
  return createLookupCatalogSource(() => Promise.resolve(lookup));
}

function createLookupCatalogSource(resolve: () => Promise<DatasetLookup>): CatalogSource {
  const builtinDataset = Effect.fn('data.builtin-dataset')(function* (version: ConcreteVersionKey): Effect.fn.Return<PinnedWikiDataset, unknown> {
    const datasetId = builtinWikiDatasetId(version);
    const lookup = yield* portStep(resolve);
    const dataset = yield* portStep(() => lookup.dataset(datasetId));
    if (dataset === null) return yield* Effect.fail(new WikiDatasetNotListedError(datasetId));
    return dataset;
  });

  function namedResource<Data>(
    dataset: PinnedWikiDataset,
    name: string,
    decode: (text: string) => Data,
  ): Effect.Effect<Data, unknown> {
    return portStep(() => dataset.decodedResource(name, decode)).pipe(Effect.flatMap((value) => (
      value === null
        ? Effect.fail(new WikiDatasetUnavailableError(
          `${dataset.datasetId} has no ${name} resource`,
          { key: manifestKey(dataset), reason: 'not-listed', resource: name },
        ))
        : Effect.succeed(value)
    )));
  }

  function versionResource<Data extends Readonly<{ sourceVersion: string }>>(
    version: ConcreteVersionKey,
    name: string,
    decode: (text: string) => Data,
  ): Effect.Effect<Data, unknown> {
    return Effect.gen(function* () {
      const dataset = yield* builtinDataset(version);
      const value = yield* namedResource(dataset, name, decode);
      if (value.sourceVersion !== version) return yield* Effect.fail(identityMismatch(dataset, name, name, version, value.sourceVersion));
      return value;
    });
  }

  function builtinDocument<Kind extends WikiEntryKind>(version: ConcreteVersionKey, kind: Kind, id: number) {
    return Effect.gen(function* () {
      const dataset = yield* builtinDataset(version);
      // The reader returns only a document of this ID and kind.
      const document = yield* portStep(() => dataset.entry(builtinWikiEntryId(id), kind));
      return document === null ? null : { dataset, document };
    });
  }

  function withoutBuiltinRecord(dataset: PinnedWikiDataset, kind: WikiEntryKind, id: number): Error {
    return new WikiDatasetUnavailableError(
      `The ${kind} entry ${builtinWikiEntryId(id)} of ${dataset.datasetId} has no builtin record`,
      { key: manifestKey(dataset), reason: 'mismatched', resource: 'entry' },
    );
  }

  return Object.freeze({
    loadCatalogChangelog(): Promise<readonly CatalogChangelogArtifactEntry[]> {
      return runPromise(Effect.gen(function* () {
        // Every builtin manifest references the same cross-version changelog;
        // the newest registered version the catalog lists names the current one.
        const catalog = yield* portStep(resolve);
        const newestFirst = [...REGISTERED_VERSION_KEYS].reverse();
        for (const version of newestFirst) {
          const dataset = yield* portStep(() => catalog.dataset(builtinWikiDatasetId(version)));
          if (dataset !== null) {
            return (yield* namedResource(dataset, WIKI_DATASET_RESOURCES.changelog, decodeChangelog)).entries;
          }
        }
        return yield* Effect.fail(new WikiDatasetNotListedError(builtinWikiDatasetId(newestFirst[0]!)));
      }));
    },
    loadDatasetIndex: (version) => runPromise(versionResource(version, WIKI_DATASET_RESOURCES.datasetIndex, decodeDatasetIndex)),
    loadGalleryCharacters: (version) => runPromise(Effect.gen(function* () {
      const dataset = yield* builtinDataset(version);
      const name = WIKI_DATASET_RESOURCES.gallery;
      const gallery = yield* portStep(() => dataset.decodedResource(name, decodeGallery));
      if (gallery === null) return null;
      if (gallery.sourceVersion !== version) return yield* Effect.fail(identityMismatch(dataset, name, name, version, gallery.sourceVersion));
      return gallery.characters;
    })),
    loadLoreIndex: (version) => runPromise(versionResource(version, WIKI_DATASET_RESOURCES.loreIndex, decodeLoreIndex)),
    loadFortuneIndex: (version) => runPromise(versionResource(version, WIKI_DATASET_RESOURCES.fortuneIndex, decodeFortuneIndex)),
    loadTermSummaryFile(version) {
      return runPromise(Effect.gen(function* () {
        const dataset = yield* builtinDataset(version);
        const name = WIKI_DATASET_RESOURCES.termSummaries;
        const file = yield* namedResource(dataset, name, decodeTermSummaries);
        if (file.version !== version) return yield* Effect.fail(identityMismatch(dataset, name, name, version, file.version));
        return file;
      }));
    },
    loadDatasetCharacter(version, id) {
      return runPromise(Effect.gen(function* () {
        const found = yield* builtinDocument(version, 'character', id);
        if (found === null) return yield* Effect.fail(new Error(`Missing dataset character ${id} for ${version}`));
        const { dataset, document } = found;
        if (document.builtin === undefined) return yield* Effect.fail(withoutBuiltinRecord(dataset, 'character', id));
        if (document.builtin.id !== id) {
          return yield* Effect.fail(identityMismatch(
            dataset,
            'entry',
            `character entry ${builtinWikiEntryId(id)}`,
            `record ${id}`,
            `record ${document.builtin.id}`,
          ));
        }
        return { sourceVersion: version, character: document.builtin };
      }));
    },
    loadLoreEntry(version, id) {
      return runPromise(Effect.gen(function* () {
        const found = yield* builtinDocument(version, 'lore', id);
        if (found === null) return yield* Effect.fail(new Error(`Missing lore entry ${id} for ${version}`));
        const { dataset, document } = found;
        if (document.builtin === undefined) return yield* Effect.fail(withoutBuiltinRecord(dataset, 'lore', id));
        if (document.builtin.id !== id) {
          return yield* Effect.fail(identityMismatch(
            dataset,
            'entry',
            `lore entry ${builtinWikiEntryId(id)}`,
            `record ${id}`,
            `record ${document.builtin.id}`,
          ));
        }
        return { sourceVersion: version, entry: document.builtin };
      }));
    },
  });
}
