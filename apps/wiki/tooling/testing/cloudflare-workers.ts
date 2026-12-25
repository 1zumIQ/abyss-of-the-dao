import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import {
  wikiCatalogDatasetSchema,
  wikiDatasetKeys,
  type WikiCatalogDataset,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import {
  createMemoryWikiDatasetStore,
  listProducedWikiDatasets,
  producedWikiDatasetValues,
  type MemoryWikiDatasetStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { inject } from 'vitest';
import * as z from 'zod';

/**
 * `cloudflare:workers` under Vitest. The Wiki reads its catalog from the
 * `WIKI_DATASETS` namespace through the `WIKI_CATALOG_POINTER` object; here
 * both answer from a namespace whose catalog lists the builtin Dataset of
 * every published version, produced from the generated catalog. A suite that
 * publishes its own catalog mocks `#wiki/provider/wiki-datasets` instead.
 *
 * The catalog needs every version's manifest revision, and only a full
 * production yields one, so the first test file of a run that reads the
 * namespace produces every version and leaves the listing in the run's
 * directory (`builtin-wiki-catalog-run.ts`). A later file publishes the same
 * catalog from that listing and produces a version only when a read reaches
 * its manifest; that production must yield the listed revision. A key no
 * produced version holds is answered only once every version is produced, so
 * a miss means the same as it does with the full namespace.
 */

const FIXTURE_SOURCE_REVISION = '0'.repeat(40);

type PublishedVersion = (typeof PUBLISHED_VERSION_KEYS)[number];

const listingSchema = z.object({ datasets: z.array(wikiCatalogDatasetSchema) });

type Fixture = Readonly<{
  store: MemoryWikiDatasetStore;
  /** The version and listed revision of each manifest key the catalog names. */
  manifests: ReadonlyMap<string, Readonly<{ version: PublishedVersion; revision: string }>>;
  /** Each version whose resources are in the store, or are being added. */
  produced: Map<PublishedVersion, Promise<void>>;
}>;

let fixture: Promise<Fixture> | undefined;

function produce(versions: readonly PublishedVersion[]): Promise<readonly ProducedBuiltinWikiDataset[]> {
  return produceBuiltinWikiDatasets({ versions, sourceRevision: () => FIXTURE_SOURCE_REVISION });
}

/** The listing another file of this run wrote, or null before one has. */
async function readListing(path: string): Promise<WikiCatalogDataset[] | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const { datasets } = listingSchema.parse(JSON.parse(text));
  const expected = PUBLISHED_VERSION_KEYS.map((version) => builtinWikiDatasetId(version));
  if (datasets.length !== expected.length
    || datasets.some(({ datasetId, source }, index) => datasetId !== expected[index] || source !== 'builtin')) {
    throw new Error(`The builtin Wiki catalog listing at ${path} does not list every published version`);
  }
  return datasets;
}

/** Written whole under another name first, so a concurrent reader sees all of it or none. */
async function writeListing(path: string, datasets: readonly WikiCatalogDataset[]): Promise<void> {
  const temporary = `${path}.${randomUUID()}`;
  await writeFile(temporary, JSON.stringify({ datasets }));
  await rename(temporary, path);
}

function addProduced(store: MemoryWikiDatasetStore, datasets: readonly ProducedBuiltinWikiDataset[]): void {
  for (const [key, value] of producedWikiDatasetValues(datasets)) store.values.set(key, value);
}

async function createFixture(): Promise<Fixture> {
  // Absent when the run has no global setup: then every file produces in full.
  const path = inject('builtinWikiCatalogListing') as string | undefined;
  const store = createMemoryWikiDatasetStore();
  const produced = new Map<PublishedVersion, Promise<void>>();
  let listing = path === undefined ? null : await readListing(path);
  if (listing === null) {
    const datasets = await produce(PUBLISHED_VERSION_KEYS);
    addProduced(store, datasets);
    for (const { version } of datasets) produced.set(version as PublishedVersion, Promise.resolve());
    listing = listProducedWikiDatasets(datasets);
    if (path !== undefined) await writeListing(path, listing);
  }
  store.publish(listing);
  const manifests = new Map(listing.map(({ manifest }, index) => [
    wikiDatasetKeys.dataset(manifest),
    { version: PUBLISHED_VERSION_KEYS[index]!, revision: manifest },
  ]));
  return { store, manifests, produced };
}

function produceVersion(
  { store, produced }: Fixture,
  version: PublishedVersion,
  revision: string,
): Promise<void> {
  let pending = produced.get(version);
  if (pending === undefined) {
    pending = produce([version]).then(([dataset]) => {
      if (dataset!.manifestRevision !== revision) {
        throw new Error(
          `The run's builtin Wiki catalog lists ${version} at ${revision}, but its production is now `
          + `${dataset!.manifestRevision}: the generated catalog changed during the run, so restart Vitest`,
        );
      }
      addProduced(store, [dataset!]);
    });
    produced.set(version, pending);
  }
  return pending;
}

async function read(key: string): Promise<string | null> {
  const current = await (fixture ??= createFixture());
  const manifest = current.manifests.get(key);
  if (manifest !== undefined) {
    await produceVersion(current, manifest.version, manifest.revision);
  } else if (!current.store.values.has(key)) {
    await Promise.all([...current.manifests.values()].map(({ version, revision }) =>
      produceVersion(current, version, revision)));
  }
  return current.store.values.get(key) ?? null;
}

async function get(key: string): Promise<string | null>;
async function get(keys: string[]): Promise<Map<string, string | null>>;
async function get(keys: string | string[]): Promise<string | null | Map<string, string | null>> {
  if (typeof keys === 'string') return read(keys);
  return new Map(await Promise.all(keys.map(async (key) => [key, await read(key)] as const)));
}

export const env = Object.freeze({
  WIKI_DATASETS: Object.freeze({ get }),
  WIKI_CATALOG_POINTER: Object.freeze({
    getByName: () => Object.freeze({ read: async () => (await (fixture ??= createFixture())).store.pointer }),
  }),
});
