import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { characterPath } from '@daoyuan/content/character/routes';
import { loreCategoryPath, loreEntryPath } from '@daoyuan/content/lore/routes';
import {
  WIKI_DATASET_RESOURCES, wikiCatalogPointerAdvanceCodec, wikiCatalogPointerAdvanceResultCodec,
  wikiDatasetKeys, wikiDatasetManifestCodec, wikiEntryDocumentCodec,
  type WikiCatalogPointerService,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryPath, workshopListPath, WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { datasetLoreIndexCodec } from '@daoyuan/data/artifacts';
import { produceBuiltinWikiDatasets } from '@daoyuan/data/wiki-datasets';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { markdownPath } from '@daoyuan/publishing/paths';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import * as Effect from 'effect/Effect';
import { convertV4MiniflareOptions, Miniflare, type V4ModuleDefinition } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

import { buildFixtureWorkshopSearch, publishWorkshopDatasets, TEMPLATE_PACKAGE_ID, workshopCharacter, workshopLore } from '@/shared/testing/workshop-datasets';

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
type RequestHeaders = Readonly<Record<string, string>>;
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
  const workshopPackage = { packageId: TEMPLATE_PACKAGE_ID, title: 'Cache acceptance fixture' };
  const keptEntry = workshopCharacter({ index: 1, title: 'Cache acceptance character' });
  const withdrawnEntry = workshopLore({ index: 2, title: 'Cache acceptance Lore', category: 'Places' });
  const workshop = [{ ...workshopPackage, documents: [keptEntry, withdrawnEntry] }];
  const search = await buildFixtureWorkshopSearch(workshop);
  const catalog = publishWorkshopDatasets(fixture, workshop, {
    search,
    builtin: produced.map(({ datasetId, manifestRevision }) => ({ datasetId, source: 'builtin', manifest: manifestRevision })),
  });
  const kv = await runtime.getKVNamespace('WIKI_DATASETS');
  if (fixture.pointer === null) throw new Error('Missing published Wiki catalog fixture');
  await kv.put(wikiDatasetKeys.current, fixture.pointer);

  const read = (path: string) => fetch(new URL(path, origin));
  /** A conditional read as a browser sends it: fetch would add `no-cache`, which always answers the full page. */
  const ask = (path: string, headers: RequestHeaders = {}, method = 'GET') => fetch(new URL(path, origin), {
    method, redirect: 'manual', headers: { 'Cache-Control': 'max-age=0', ...headers },
  });
  const MARKDOWN = { Accept: 'text/markdown' };
  const HTML = { Accept: 'text/html' };
  /** What a reader who holds a validator may ask of an address that must not answer. */
  const everyRead = (validator: string): RequestHeaders[] => [{}, MARKDOWN, { 'If-None-Match': validator }];
  /** Reads until the refresh that a pointer advance schedules has reached this response. */
  const refreshed = (path: string, isCurrent: (response: Response, body: string) => boolean) => runPromise(Effect.gen(function* () {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const response = yield* portStep(() => ask(path));
      if (isCurrent(response, yield* portStep(() => response.text()))) return;
      yield* Effect.sleep('200 millis');
    }
    throw new Error(`${path} kept its content of before the publication`);
  }));
  /** Warms a stored response and returns its validator. */
  const warm = async (path: string, headers: RequestHeaders = {}) => {
    await (await ask(path, headers)).arrayBuffer();
    const stored = await ask(path, headers);
    assert.equal(stored.headers.get('X-Vinext-Cache'), 'HIT', path);
    await stored.arrayBuffer();
    const validator = stored.headers.get('ETag');
    assert.ok(validator, `${path} has no validator`);
    return validator;
  };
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

  // A page and its document are two stored responses at one address, in
  // either order and language, and a document's validator holds for both
  // methods and both ways to ask for it.
  const character = characterPath('v53', '林若悠');
  const sizes: Record<string, number> = {};
  for (const address of [character, `/zh${character}`]) {
    for (const [format, headers] of [['markdown', MARKDOWN], ['html', HTML], ['markdown', MARKDOWN], ['html', HTML]] as const) {
      const response = await ask(address, headers);
      assert.equal(response.status, 200, address);
      assert.match(response.headers.get('Content-Type') ?? '', new RegExp(`^text/${format}`, 'u'), address);
      assert.match(response.headers.get('Vary') ?? '', /\baccept\b(?!-)/iu, address);
      const link = response.headers.get('Link') ?? '';
      const body = await response.text();
      if (format === 'markdown') assert.match(link, new RegExp(`${character}>; rel="canonical"`, 'u'));
      else {
        assert.ok(link.includes(`<${markdownPath(character)}>; rel="alternate"; type="text/markdown"`), link);
        for (const path of [markdownPath(character), markdownPath('/v53')]) assert.ok(body.includes(`<a href="${path}"`), path);
      }
      sizes[`${format} ${address === character ? 'en' : 'zh'}`] = Buffer.byteLength(body);
    }
  }
  const documentValidator = await warm(markdownPath(character));
  for (const [path, headers] of [[markdownPath(character), {}], [`/zh${character}`, MARKDOWN]] as const) {
    for (const method of ['GET', 'HEAD']) {
      const response = await ask(path, { ...headers, 'If-None-Match': documentValidator }, method);
      assert.equal(response.status, 304, `${method} ${path}`);
      assert.equal(response.headers.get('X-Vinext-Cache'), 'HIT', `${method} ${path}`);
      assert.equal((await response.arrayBuffer()).byteLength, 0);
    }
  }
  const head = await ask(markdownPath(character), {}, 'HEAD');
  assert.equal(head.headers.get('ETag'), documentValidator);
  const pageValidator = await warm(character, HTML);
  assert.equal((await ask(character, { ...HTML, 'If-None-Match': pageValidator })).status, 304);
  assert.equal((await ask(character, { ...HTML, 'If-None-Match': documentValidator })).status, 200);
  console.log('Stored bytes of one character page and its document:', sizes);

  const dataset = produced[0]!;
  const pointers = await runtime.getDurableObjectNamespace('WIKI_CATALOG_POINTER');
  const pointer = pointers.getByName(wikiDatasetKeys.current) as unknown as WikiCatalogPointerService;
  const advance = async (from: string, to: string) => {
    const advanced = await pointer.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from, to }));
    assert.equal(wikiCatalogPointerAdvanceResultCodec.decodeJson(advanced).data.outcome, 'advanced');
  };

  // Warm both discovery documents and a real Workshop page, then close
  // browsing in this local Flagship store while their responses still exist.
  const visibility = () => fetch(new URL('/api/v1/workshop-wiki/visibility', origin), { method: 'HEAD' });
  assert.equal((await visibility()).status, 204);
  const sitemaps = ['/sitemap.xml', '/sitemap.md'];
  for (const path of [...sitemaps, '/md']) assert.ok((await (await read(path)).text()).includes(WORKSHOP_WIKI_PATH), path);
  const searchToken = createHash('sha256').update(search.manifest).digest('hex');
  const keptPath = workshopEntryPath('character', keptEntry.id);
  const withdrawnPath = workshopEntryPath('lore', withdrawnEntry.id);
  const gatedPaths = [
    WORKSHOP_WIKI_PATH,
    workshopListPath('character'),
    keptPath,
    `/zh${keptPath}`,
    `/embed${keptPath}`,
    markdownPath(WORKSHOP_WIKI_PATH),
    markdownPath(keptPath),
    `/api/v1/workshop-search/manifest.${searchToken}.json`,
  ];
  for (const path of gatedPaths) {
    const response = await read(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('Cache-Control'), 'no-store', path);
    assert.equal(response.headers.get('CDN-Cache-Control') ?? response.headers.get('Cache-Control'), 'no-store', path);
    await response.arrayBuffer();
  }
  // Addresses of before `/vws`: pages redirect with their language and query, the other forms answer in place.
  const legacyPath = keptPath.replace('/vws/characters/', '/characters/workshop/');
  const moved = await ask(`/zh${legacyPath}?portrait=male`);
  assert.equal(moved.status, 307);
  assert.equal(moved.headers.get('Location'), `/zh${keptPath}?portrait=male`);
  for (const prefix of ['/embed', '/md']) {
    const response = await ask(`${prefix}${legacyPath}`);
    assert.equal(response.status, 200, prefix);
    assert.ok((await response.text()).includes(keptEntry.title), prefix);
  }
  const workshopValidator = await warm(keptPath, HTML);

  await flags.patchFlag(flagKey, { enabled: false });
  assert.equal((await visibility()).status, 404);
  for (const path of [...gatedPaths, legacyPath, `/zh${legacyPath}`, `/embed${legacyPath}`, `/md${legacyPath}`]) {
    for (const headers of everyRead(workshopValidator)) {
      const response = await ask(path, headers);
      assert.equal(response.status, 404, path);
      assert.equal((await response.text()).includes(keptEntry.title), false, path);
    }
  }
  for (const path of sitemaps) {
    const body = await (await read(path)).text();
    assert.deepEqual(new Set(body.match(/\/v\d+\/characters\//gu)), new Set(['/v53/characters/']));
    assert.equal(body.includes(WORKSHOP_WIKI_PATH), false, path);
  }
  assert.equal((await (await read('/md')).text()).includes(WORKSHOP_WIKI_PATH), false);
  await flags.patchFlag(flagKey, { enabled: true });

  // Withdraw one entry. Its page, documents and listings go, whatever the
  // reader holds, and the builtin documents keep their stored responses. It is
  // the first advance: Miniflare has no edge cache to purge, so a refresh is
  // never acknowledged and a later one merges with it.
  const withdrawnValidator = await warm(withdrawnPath, HTML);
  const builtinValidator = await warm(markdownPath('/v53'));
  const withdrawal = { values: new Map(values), pointer: null };
  const remaining = [{ ...workshopPackage, documents: [keptEntry] }];
  const remainingSearch = await buildFixtureWorkshopSearch(remaining);
  const withdrawn = publishWorkshopDatasets(withdrawal, remaining, {
    search: remainingSearch,
    builtin: [{ datasetId: dataset.datasetId, source: 'builtin', manifest: dataset.manifestRevision }],
  });
  for (const [key, value] of withdrawal.values) if (!values.has(key)) await kv.put(key, value);
  await advance(catalog, withdrawn);
  await refreshed(withdrawnPath, (response) => response.status === 404);
  const withdrawnLegacyPath = withdrawnPath.replace('/vws/lore/', '/lore/workshop/');
  for (const path of [withdrawnPath, markdownPath(withdrawnPath), `/md${withdrawnLegacyPath}`, `/embed${withdrawnPath}`]) {
    for (const headers of everyRead(withdrawnValidator)) {
      const response = await ask(path, headers);
      assert.equal(response.status, 404, path);
      await response.arrayBuffer();
    }
  }
  for (const path of [WORKSHOP_WIKI_PATH, markdownPath(WORKSHOP_WIKI_PATH), workshopListPath('lore'), ...sitemaps]) {
    assert.equal((await (await read(path)).text()).includes(withdrawnPath), false, path);
  }
  const unrelated = await ask(markdownPath('/v53'), { 'If-None-Match': builtinValidator });
  assert.equal(unrelated.status, 304, 'A Workshop change must keep the builtin documents');

  // Directories whose membership the next publication changes.
  const category = loreCategoryPath('v53', newLore.category);
  const directoryValidator = await warm(markdownPath(category));
  await warm(category, HTML);

  const updates = { values: new Map(withdrawal.values), pointer: null };
  const manifest = addLoreEntry(updates.values, dataset.manifestRevision);
  const next = publishWorkshopDatasets(updates, remaining, {
    search: remainingSearch, builtin: [{ datasetId: dataset.datasetId, source: 'builtin', manifest }],
  });
  for (const [key, value] of updates.values) if (!withdrawal.values.has(key)) await kv.put(key, value);
  await advance(withdrawn, next);
  const published = await read(lorePath);
  assert.equal(published.status, 200);
  assert.ok((await published.text()).includes(publishedBody), 'Expected the published Lore body');
  for (const path of [markdownPath(category), category]) await refreshed(path, (_response, body) => body.includes(newLore.title));
  const changed = await ask(markdownPath(category), { 'If-None-Match': directoryValidator });
  assert.equal(changed.status, 200, 'A changed directory must not confirm the validator of the earlier one');
  await changed.arrayBuffer();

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
