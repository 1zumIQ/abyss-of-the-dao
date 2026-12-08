import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import {
  createMemoryWikiDatasetStore,
  listProducedWikiDatasets,
  producedWikiDatasetValues,
  type MemoryWikiDatasetStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets } from '@daoyuan/data/wiki-datasets';

/**
 * `cloudflare:workers` under Vitest. The Wiki reads its catalog from the
 * `WIKI_DATASETS` namespace through the `WIKI_CATALOG_POINTER` object; here
 * both answer from a namespace that holds the builtin Dataset of every
 * published version and a catalog that lists them, produced from the
 * generated catalog on the first read. A suite that publishes its own
 * catalog mocks `#wiki/provider/wiki-datasets` instead.
 */

const FIXTURE_SOURCE_REVISION = '0'.repeat(40);

let builtinCatalog: Promise<MemoryWikiDatasetStore> | undefined;

function namespace(): Promise<MemoryWikiDatasetStore> {
  builtinCatalog ??= produceBuiltinWikiDatasets({
    versions: PUBLISHED_VERSION_KEYS,
    sourceRevision: () => FIXTURE_SOURCE_REVISION,
  }).then((produced) => {
    const store = createMemoryWikiDatasetStore(producedWikiDatasetValues(produced));
    store.publish(listProducedWikiDatasets(produced));
    return store;
  });
  return builtinCatalog;
}

async function get(key: string): Promise<string | null>;
async function get(keys: string[]): Promise<Map<string, string | null>>;
async function get(keys: string | string[]): Promise<string | null | Map<string, string | null>> {
  const { values } = await namespace();
  return typeof keys === 'string'
    ? values.get(keys) ?? null
    : new Map(keys.map((key) => [key, values.get(key) ?? null]));
}

export const env = Object.freeze({
  WIKI_DATASETS: Object.freeze({ get }),
  WIKI_CATALOG_POINTER: Object.freeze({
    getByName: () => Object.freeze({ read: async () => (await namespace()).pointer }),
  }),
});
