import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { produceBuiltinWikiDatasets } from '@daoyuan/data/wiki-datasets';
import { convertV4MiniflareOptions, Miniflare, type V4ModuleDefinition } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

import { publishWorkshopDatasets, TEMPLATE_PACKAGE_ID, workshopCharacter } from '@/shared/testing/workshop-datasets';

const projectRoot = resolve(import.meta.dirname, '../..');
const configPath = resolve(projectRoot, 'dist/server/wrangler.json');
const config = JSON.parse(await readFile(configPath, 'utf8')) as Pick<
  NonNullable<ConstructorParameters<typeof Miniflare>[0]['workers']>[number]['config'],
  'cache' | 'exports'
>;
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
    bindings: { DAOYUAN_WIKI_DATASET_SOURCE: 'kv' },
  }, ...externalWorkers],
});
Object.assign(options.workers[0]!.config, { cache: config.cache, exports: config.exports });
const runtime = new Miniflare(options);
try {
  const origin = await runtime.ready;
  const values = new Map<string, string>();
  const fixture = { values, pointer: null };
  const produced = await produceBuiltinWikiDatasets({ versions: ['v53'], sourceRevision: () => 'a'.repeat(40) });
  for (const dataset of produced) for (const { key, value } of dataset.resources) values.set(key, value);
  publishWorkshopDatasets(fixture, [{
    packageId: TEMPLATE_PACKAGE_ID,
    title: 'Cache acceptance fixture',
    documents: [workshopCharacter({ index: 1, title: 'Cache acceptance character' })],
  }], {
    builtin: produced.map(({ datasetId, manifestRevision }) => ({ datasetId, source: 'builtin', manifest: manifestRevision })),
  });
  const kv = await runtime.getKVNamespace('WIKI_DATASETS');
  for (const [key, value] of values) await kv.put(key, value);
  if (fixture.pointer === null) throw new Error('Missing published Wiki catalog fixture');
  await kv.put(wikiDatasetKeys.current, fixture.pointer);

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
