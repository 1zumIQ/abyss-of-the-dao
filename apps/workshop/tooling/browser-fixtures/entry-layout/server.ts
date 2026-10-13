import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/postcss';
import { build } from 'esbuild';
import postcss from 'postcss';

import { startStaticReactSpa, type StaticReactSpa } from '../navigation/static-react-spa';

type FixtureReadModelsModule = Readonly<{
  createEntryLayoutReadModels: () => Readonly<{
    draftId: string;
    models: readonly Readonly<{ entryId: string }>[];
  }>;
}>;

export async function startEntryLayoutFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const stylesheet = new URL('../../../src/app/globals.css', directory);
  const [compiledStyles, readModelsBuild] = await Promise.all([
    readFile(stylesheet, 'utf8').then((source) => postcss([tailwindcss()])
      .process(source, { from: fileURLToPath(stylesheet) })
      .then((result) => result.css)),
    // Compile the same pure factory as the browser with the Workshop tsconfig.
    // E2E's tsconfig points @/* at Wiki, so it must not compile these imports.
    build({
      absWorkingDir: fileURLToPath(directory),
      bundle: true,
      entryPoints: ['read-models.ts'],
      format: 'cjs',
      mainFields: ['module', 'main'],
      platform: 'node',
      target: 'es2022',
      write: false,
    }),
  ]);
  const readModelsCode = readModelsBuild.outputFiles[0]?.contents;
  if (!readModelsCode) throw new Error('Entry layout fixture did not produce read models');
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'daoyuan-entry-layout-'));
  const bundlePath = join(temporaryDirectory, 'read-models.cjs');
  const require = createRequire(import.meta.url);
  let readModels: ReturnType<FixtureReadModelsModule['createEntryLayoutReadModels']>;
  try {
    await writeFile(bundlePath, readModelsCode);
    const readModelsModule = require(bundlePath) as FixtureReadModelsModule;
    readModels = readModelsModule.createEntryLayoutReadModels();
  } finally {
    delete require.cache[bundlePath];
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
  const { draftId, models } = readModels;
  const entryReads = new Map(models.map((model) => [
    `/workshop/api/drafts/${draftId}/entries/${model.entryId}`,
    JSON.stringify({ schemaVersion: 1, data: model }),
  ]));
  const spa = await startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], stylesheet });
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (request.method !== 'GET') {
        response.writeHead(405, { Allow: 'GET', 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('This layout fixture supports read-only requests.');
        return;
      }
      const entryRead = entryReads.get(url.pathname);
      if (entryRead) {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(entryRead);
        return;
      }
      if (url.pathname.startsWith('/workshop/api/')) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Fixture read not found.');
        return;
      }
      if (url.pathname === '/styles.css') {
        response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        response.end(compiledStyles);
        return;
      }
      const asset = await fetch(`${spa.origin}${url.pathname}${url.search}`);
      response.writeHead(asset.status, Object.fromEntries(asset.headers));
      response.end(Buffer.from(await asset.arrayBuffer()));
    })().catch((error: unknown) => {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error instanceof Error ? error.message : 'Fixture request failed.');
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.listen(0, '127.0.0.1', resolve).once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Entry layout fixture did not bind a TCP port');
    return {
      origin: `http://127.0.0.1:${address.port}`,
      close: async () => {
        try {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => { if (error) reject(error); else resolve(); });
          });
        } finally {
          await spa.close();
        }
      },
    };
  } catch (error) {
    server.close();
    await spa.close();
    throw error;
  }
}
