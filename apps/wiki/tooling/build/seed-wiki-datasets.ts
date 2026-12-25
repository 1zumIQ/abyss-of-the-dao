import { readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  type WikiCatalogDataset,
} from '@daoyuan/content/wiki-dataset';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { readWranglerSource, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
import * as z from 'zod';

/**
 * Local development reads the catalog the way a deployed Worker does: from
 * the `WIKI_DATASETS` namespace through the `WikiCatalogPointer` object, both
 * simulated by the Cloudflare Vite plugin under `.wrangler/state`. This seeds
 * that namespace with the builtin Dataset of every published version and a
 * catalog that lists them, and points `wiki:current` at it.
 *
 * The pointer object adopts `wiki:current` only when it is first created, so a
 * persisted object would keep serving the catalog it adopted earlier. A seed
 * that writes a new catalog therefore removes the object's persisted storage,
 * and the next server start creates it again from the new copy. A seed whose
 * catalog is already the one last seeded changes nothing, which also keeps a
 * catalog a local Workshop publication advanced to.
 */

/** The namespace as the seed uses it: a Workers KV binding, or a fake of one. */
export type SeedNamespace = Readonly<{
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}>;

export type SeedTarget = Readonly<{
  namespace: SeedNamespace;
  /** The catalog revision the last seed wrote, or null. */
  readSeeded(): Promise<string | null>;
  writeSeeded(catalog: string): Promise<void>;
  /** Removes the catalog pointer object's persisted storage. */
  resetPointer(): Promise<void>;
}>;

export type SeedOutcome = Readonly<{ catalog: string; seeded: boolean; values: number }>;

const PUT_CONCURRENCY = 32;

/** The catalog listing every produced builtin Dataset, as stored bytes and their revision. */
export function builtinCatalog(produced: readonly ProducedBuiltinWikiDataset[]) {
  const datasets: WikiCatalogDataset[] = produced.map(({ datasetId, manifestRevision }) => ({
    datasetId,
    source: 'builtin',
    manifest: manifestRevision,
  }));
  // The selections a builtin-only catalog projects are its Dataset listing.
  const fingerprint = canonicalJsonSha256(datasets);
  const { canonicalJson, sha256 } = canonicalJsonIdentity(wikiCatalogCodec.encode({ fingerprint, datasets }));
  return { revision: sha256, json: canonicalJson };
}

export async function seedWikiDatasets(
  produced: readonly ProducedBuiltinWikiDataset[],
  target: SeedTarget,
): Promise<SeedOutcome> {
  const catalog = builtinCatalog(produced);
  const catalogKey = wikiDatasetKeys.catalog(catalog.revision);
  if (
    await target.readSeeded() === catalog.revision
    && await target.namespace.get(catalogKey) !== null
  ) {
    return { catalog: catalog.revision, seeded: false, values: 0 };
  }

  const values = new Map(produced.flatMap(({ resources }) => resources.map(({ key, value }) => [key, value] as const)));
  const pending = [...values];
  await Promise.all(Array.from({ length: PUT_CONCURRENCY }, async () => {
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      await target.namespace.put(next[0], next[1]);
    }
  }));
  // Every value the catalog reaches is written before the catalog, and the
  // catalog before the pointer copy that names it.
  await target.namespace.put(catalogKey, catalog.json);
  await target.namespace.put(wikiDatasetKeys.current, wikiCurrentPointerCodec.encodeJson({ catalog: catalog.revision }));
  await target.resetPointer();
  await target.writeSeeded(catalog.revision);
  return { catalog: catalog.revision, seeded: true, values: values.size + 1 };
}

const seedMarkerSchema = z.object({ catalog: z.string() });
const wranglerEnvironmentSchema = z.looseObject({
  kv_namespaces: z.array(z.looseObject({ binding: z.string(), id: z.string().min(1) })).optional(),
});

async function main(): Promise<void> {
  const projectRoot = resolve(import.meta.dirname, '../..');
  // The Cloudflare Vite plugin's default persistence root (`persistState`).
  const stateRoot = resolve(projectRoot, '.wrangler/state');
  const persistRoot = resolve(stateRoot, 'v3');
  const markerPath = resolve(stateRoot, 'wiki-datasets-seed.json');
  // `pnpm dev` runs the Preview environment, as `dev:cloudflare` selects it.
  const environment = 'preview';
  const wrangler = readWranglerSource(projectRoot);
  const workerName = wranglerWorkerName(wrangler, environment);
  // The local runtime keys the binding's storage by its configured namespace ID.
  const namespaceId = wranglerEnvironmentSchema.parse(wrangler.env?.[environment]).kv_namespaces
    ?.find(({ binding }) => binding === 'WIKI_DATASETS')?.id;
  if (namespaceId === undefined) throw new Error(`The ${environment} Wiki Worker binds no WIKI_DATASETS namespace`);

  const { convertV4MiniflareOptions, Miniflare } = await import('miniflare');
  const produced = await produceBuiltinWikiDatasets({ versions: PUBLISHED_VERSION_KEYS });
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: 'export default { fetch: () => new Response(null, { status: 404 }) };',
    kvNamespaces: { WIKI_DATASETS: namespaceId },
    resourcePersistencePath: persistRoot,
  }));
  try {
    const kv = await runtime.getKVNamespace('WIKI_DATASETS');
    const outcome = await seedWikiDatasets(produced, {
      namespace: { get: (key) => kv.get(key, 'text'), put: (key, value) => kv.put(key, value) },
      async readSeeded() {
        try {
          return seedMarkerSchema.parse(JSON.parse(await readFile(markerPath, 'utf8'))).catalog;
        } catch {
          return null;
        }
      },
      writeSeeded: (catalog) => writeFile(markerPath, `${JSON.stringify({ catalog })}\n`),
      resetPointer: () => rm(resolve(persistRoot, 'do', `${workerName}-WikiCatalogPointer`), { recursive: true, force: true }),
    });
    console.info(outcome.seeded
      ? `[wiki-datasets] Seeded local catalog ${outcome.catalog} (${outcome.values} values, ${produced.length} builtin Datasets)`
      : `[wiki-datasets] Local catalog ${outcome.catalog} is current`);
  } finally {
    await runtime.dispose();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
