import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { loreEntryPath } from '@daoyuan/content/lore/routes';
import {
  WIKI_DATASET_RESOURCES, wikiCatalogPointerAdvanceCodec, wikiCatalogPointerAdvanceResultCodec,
  wikiDatasetKeys, wikiDatasetManifestCodec, wikiEntryDocumentCodec,
  type WikiCatalogPointerService,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { datasetLoreIndexCodec } from '@daoyuan/data/artifacts';
import { produceBuiltinWikiDatasets } from '@daoyuan/data/wiki-datasets';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { convertV4MiniflareOptions, Miniflare, type V4ModuleDefinition } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

import { buildFixtureWorkshopSearch, publishWorkshopDatasets, TEMPLATE_PACKAGE_ID, workshopCharacter } from '@/shared/testing/workshop-datasets';

const newLore = { id: 10_000, category: '境界体系', title: 'Published Lore' } as const;
const publishedBody = 'This Lore entry was published after the Worker started.';

/** Add an entry absent from the build to a new, content-addressed revision of the v53 Dataset. */
function addLoreEntry(values: Map<string, string>, revision: string) {
  const manifest = wikiDatasetManifestCodec.decodeJson(values.get(wikiDatasetKeys.dataset(revision))!).data;
  const loreIndex = manifest.resources.find(({ name }) => name === WIKI_DATASET_RESOURCES.loreIndex)!;
  const index = datasetLoreIndexCodec.decodeJson(values.get(wikiDatasetKeys.resource(loreIndex.resource))!).data;
  const write = (key: (hash: string) => string, value: unknown) => {
    const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
    values.set(key(sha256), canonicalJson);
    return sha256;
  };

  index.entries.push({ ...newLore, keys: [], searchText: newLore.title });
  index.stats.loreCount++;
  index.stats.sourceEntries++;
  index.stats.byCategory[newLore.category]++;
  loreIndex.resource = write(wikiDatasetKeys.resource, datasetLoreIndexCodec.encode(index));

  const id = builtinWikiEntryId(newLore.id);
  const source = { kind: 'builtin', version: 'v53', gitRevision: 'b'.repeat(40) } as const;
  const document = write(wikiDatasetKeys.entry, wikiEntryDocumentCodec.encode({
    id, kind: 'lore', title: newLore.title, category: newLore.category, sources: [source],
    aliases: [], keywords: [], summary: '', body: publishedBody, images: [],
    builtin: { ...newLore, keys: [], rawText: publishedBody, enabled: true, images: [], sourceComment: '' },
  }));
  manifest.entries.push({ id, kind: 'lore', title: newLore.title, category: newLore.category, aliases: [], document, source });
  return write(wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode(manifest));
}

const projectRoot = resolve(import.meta.dirname, '../..');
const configPath = resolve(projectRoot, 'dist/server/wrangler.json');
type MiniflareWorkerConfig = NonNullable<ConstructorParameters<typeof Miniflare>[0]['workers']>[number]['config'];
const config = JSON.parse(await readFile(configPath, 'utf8')) as Pick<MiniflareWorkerConfig, 'exports'> & {
  // Wrangler's spelling; Miniflare names the cross-version switch `crossVersionCache`.
  cache?: Readonly<{ enabled: boolean; cross_version_cache?: boolean }>;
};
const cache: MiniflareWorkerConfig['cache'] = config.cache && {
  enabled: config.cache.enabled,
  ...(config.cache.cross_version_cache === undefined ? {} : { crossVersionCache: config.cache.cross_version_cache }),
};
const { workerOptions, externalWorkers, main } = unstable_getMiniflareWorkerOptions(configPath);
if (!main) throw new Error('Build the Preview Wiki Worker before running cache acceptance');
const modulesRoot = dirname(main);
const modules = [main, ...(await readdir(modulesRoot, { recursive: true })).map(file => resolve(modulesRoot, file))]
  .filter((path, index) => (index === 0 || path !== main) && /\.m?js$/u.test(path))
  .map((path): V4ModuleDefinition => ({ type: 'ESModule', path }));
const options = convertV4MiniflareOptions({
  host: '127.0.0.1',
  port: 0,
  workers: [{
    ...workerOptions,
    modulesRules: undefined,
    modulesRoot,
    modules,
    kvNamespaces: { WIKI_DATASETS: 'wiki-cache-acceptance' },
  }, ...externalWorkers],
});
Object.assign(options.workers[0]!.config, { cache, exports: config.exports });
const runtime = new Miniflare(options);
try {
  const origin = await runtime.ready;
  const getFlagAdmin = await runtime.getFlagshipBindingAPI('WIKI_FLAGS');
  const flags = getFlagAdmin();
  const flagKey = 'workshop-wiki-browsing';
  await flags.putFlag({
    key: flagKey, enabled: true, default_variation: 'off',
    variations: { on: true, off: false },
    rules: [{ priority: 1, conditions: [], serve_variation: 'on' }],
  });
  const values = new Map<string, string>();
  const fixture = { values, pointer: null };
  const produced = await produceBuiltinWikiDatasets({ versions: ['v53'], sourceRevision: () => 'a'.repeat(40) });
  for (const dataset of produced) for (const { key, value } of dataset.resources) values.set(key, value);
  const workshop = [{
    packageId: TEMPLATE_PACKAGE_ID,
    title: 'Cache acceptance fixture',
    documents: [workshopCharacter({ index: 1, title: 'Cache acceptance character' })],
  }];
  const search = await buildFixtureWorkshopSearch(workshop);
  const catalog = publishWorkshopDatasets(fixture, workshop, {
    search,
    builtin: produced.map(({ datasetId, manifestRevision }) => ({ datasetId, source: 'builtin', manifest: manifestRevision })),
  });
  const kv = await runtime.getKVNamespace('WIKI_DATASETS');
  if (fixture.pointer === null) throw new Error('Missing published Wiki catalog fixture');
  await kv.put(wikiDatasetKeys.current, fixture.pointer);

  const read = (path: string) => fetch(new URL(path, origin));
  const lorePath = loreEntryPath('v53', newLore);
  const expectUncachedLore = async (status: number) => {
    const response = await read(lorePath);
    assert.equal(response.status, status, lorePath);
    assert.match(response.headers.get('Cache-Control') ?? '', /\bno-store\b/iu);
    const edgePolicy = response.headers.get('Cloudflare-CDN-Cache-Control') ?? response.headers.get('CDN-Cache-Control');
    if (edgePolicy !== null) assert.match(edgePolicy, /\bno-store\b/iu);
    assert.notEqual(response.headers.get('X-Vinext-Cache'), 'HIT');
    await response.arrayBuffer();
  };

  // The pointer names a catalog that KV cannot yet serve.
  await expectUncachedLore(503);
  for (const [key, value] of values) await kv.put(key, value);
  await expectUncachedLore(404);

  const updates = { values: new Map(values), pointer: null };
  const dataset = produced[0]!;
  const manifest = addLoreEntry(updates.values, dataset.manifestRevision);
  const next = publishWorkshopDatasets(updates, workshop, {
    search, builtin: [{ datasetId: dataset.datasetId, source: 'builtin', manifest }],
  });
  for (const [key, value] of updates.values) if (!values.has(key)) await kv.put(key, value);
  const pointers = await runtime.getDurableObjectNamespace('WIKI_CATALOG_POINTER');
  const pointer = pointers.getByName(wikiDatasetKeys.current) as unknown as WikiCatalogPointerService;
  const advanced = await pointer.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from: catalog, to: next }));
  assert.equal(wikiCatalogPointerAdvanceResultCodec.decodeJson(advanced).data.outcome, 'advanced');
  const published = await read(lorePath);
  assert.equal(published.status, 200);
  assert.ok((await published.text()).includes(publishedBody), 'Expected the published Lore body');

  // Warm both discovery documents and a real Workshop page, then close
  // browsing in this local Flagship store while their responses still exist.
  const visibility = () => fetch(new URL('/api/v1/workshop-wiki/visibility', origin), { method: 'HEAD' });
  assert.equal((await visibility()).status, 204);
  const sitemaps = ['/sitemap.xml', '/sitemap.md'];
  for (const path of sitemaps) assert.match(await (await read(path)).text(), /\/characters\/workshop/u);
  const searchToken = createHash('sha256').update(search.manifest).digest('hex');
  const gatedPaths = ['/characters/workshop', `/api/v1/workshop-search/manifest.${searchToken}.json`];
  for (const path of gatedPaths) {
    const response = await read(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('Cache-Control'), 'no-store', path);
    assert.equal(response.headers.get('CDN-Cache-Control') ?? response.headers.get('Cache-Control'), 'no-store', path);
    await response.arrayBuffer();
  }
  await flags.patchFlag(flagKey, { enabled: false });
  assert.equal((await visibility()).status, 404);
  for (const path of gatedPaths) assert.equal((await read(path)).status, 404, path);
  for (const path of sitemaps) {
    const body = await (await read(path)).text();
    assert.deepEqual(new Set(body.match(/\/v\d+\/characters\//gu)), new Set(['/v53/characters/']));
    assert.doesNotMatch(body, /\/(?:characters|lore)\/workshop/u);
  }
  await flags.patchFlag(flagKey, { enabled: true });

  process.exitCode = await new Promise<number>((done, reject) => {
    const child = spawn('pnpm', [
      'exec', 'playwright', 'test', 'e2e/wiki-prefetch-budget.spec.ts',
      '--grep', 'built Wiki response cache', '--workers', '1',
    ], {
      cwd: resolve(projectRoot, '../..'),
      env: { ...process.env, PLAYWRIGHT_BASE_URL: origin.href },
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', code => done(code ?? 1));
  });
} finally {
  await runtime.dispose();
}
