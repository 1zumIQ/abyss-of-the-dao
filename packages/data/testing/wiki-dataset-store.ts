import {
  wikiCatalogCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  type WikiCatalogDataset,
} from '@daoyuan/content/wiki-dataset';
import type { WikiDatasetReadStore } from '@daoyuan/data/dataset-reader';
import type { ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

const DEFAULT_FINGERPRINT = 'f'.repeat(64);

/** An in-memory Wiki Dataset namespace that records how each key was read. */
export type MemoryWikiDatasetStore = WikiDatasetReadStore & {
  values: Map<string, string>;
  pointer: string | null;
  pointerReads: number;
  /** Keys read through a published reference. */
  reads: string[];
  /** Keys read because a request URL named them. */
  requestedReads: string[];
  /** Points `wiki:current` at a new catalog of these Datasets and returns its revision. */
  publish(
    datasets: readonly WikiCatalogDataset[],
    fingerprint?: string,
    /**
     * The Dataset of each Workshop entry, written as the catalog's entry index
     * beside empty character and Lore indexes: a catalog that lists a Workshop
     * Dataset names all three.
     */
    workshopEntries?: Readonly<Record<string, string>>,
  ): string;
};

export function createMemoryWikiDatasetStore(
  values: Iterable<readonly [string, string]> = [],
): MemoryWikiDatasetStore {
  const store: MemoryWikiDatasetStore = {
    values: new Map(values),
    pointer: null,
    pointerReads: 0,
    reads: [],
    requestedReads: [],
    async getPointer() {
      store.pointerReads += 1;
      return store.pointer;
    },
    async getReferenced(key) {
      store.reads.push(key);
      return store.values.get(key) ?? null;
    },
    async getRequested(key) {
      store.requestedReads.push(key);
      return store.values.get(key) ?? null;
    },
    publish(datasets, fingerprint = DEFAULT_FINGERPRINT, workshopEntries) {
      const indexes = workshopEntries === undefined ? undefined : {
        workshopEntries: wikiWorkshopEntryIndexCodec.encode({ datasets: { ...workshopEntries } }),
        workshopCharacters: wikiWorkshopCharacterIndexCodec.encode({ packages: [], characters: [] }),
        workshopLore: wikiWorkshopLoreIndexCodec.encode({ packages: [], lore: [] }),
      };
      const named = Object.fromEntries(Object.entries(indexes ?? {}).map(([field, value]) => {
        const index = canonicalJsonIdentity(value);
        store.values.set(wikiDatasetKeys.resource(index.sha256), index.canonicalJson);
        return [field, index.sha256];
      }));
      const { canonicalJson, sha256 } = canonicalJsonIdentity(wikiCatalogCodec.encode({
        fingerprint,
        datasets: [...datasets],
        ...named,
      }));
      store.values.set(wikiDatasetKeys.catalog(sha256), canonicalJson);
      store.pointer = wikiCurrentPointerCodec.encodeJson({ catalog: sha256 });
      return sha256;
    },
  };
  return store;
}

/** Every key the produced Datasets reach, with its stored bytes. */
export function producedWikiDatasetValues(
  datasets: readonly ProducedBuiltinWikiDataset[],
): Array<readonly [string, string]> {
  return datasets.flatMap(({ resources }) => resources.map(({ key, value }) => [key, value] as const));
}

/** The catalog listing of the produced builtin Datasets. */
export function listProducedWikiDatasets(
  datasets: readonly ProducedBuiltinWikiDataset[],
): WikiCatalogDataset[] {
  return datasets.map(({ datasetId, manifestRevision }) => ({
    datasetId,
    source: 'builtin',
    manifest: manifestRevision,
  }));
}

/** Stores one canonical JSON value under its content-derived key and returns its revision. */
export function putCanonicalWikiDatasetValue(
  store: MemoryWikiDatasetStore,
  key: (revision: string) => string,
  value: unknown,
): string {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
  store.values.set(key(sha256), canonicalJson);
  return sha256;
}
