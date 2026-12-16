import { createServer } from 'node:http';
import { workshopAuthoringEntryReadModelCodec, workshopAuthoringEntrySourceCodec } from '@daoyuan/editor/authoring/domain';

import { createEntryLayoutReadModels, type EntryLayoutFixtureMode } from './read-models';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

export async function startEntryLayoutFixture(
  mode: EntryLayoutFixtureMode = 'worldbook',
): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const compiledStyles = await compileFixtureStyles(new URL('../styles.css', directory));
  const { draftId, models, sources } = createEntryLayoutReadModels(mode);
  const entryReads = new Map<string, string>([
    ...models.map((model) => [
      `/workshop/api/drafts/${draftId}/entries/${model.entryId}`,
      JSON.stringify(workshopAuthoringEntryReadModelCodec.encode(model)),
    ] as const),
    ...sources.map((source) => [
      `/workshop/api/drafts/${draftId}/entries/${source.entryId}/source`,
      JSON.stringify(workshopAuthoringEntrySourceCodec.encode(source)),
    ] as const),
  ]);
  const spa = await startStaticReactSpa({
    directory,
    conditions: ['cloudflare', 'style'],
    compiledStyles,
    define: { __ENTRY_LAYOUT_FIXTURE_MODE__: JSON.stringify(mode) },
  });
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
      if (url.pathname.includes('/assets/') && url.pathname.includes('/preview/')) {
        response.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
        response.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#8c6d3f"/><stop offset="1" stop-color="#263c3b"/></linearGradient></defs><path fill="url(#g)" d="M0 0h1600v900H0z"/><circle cx="1200" cy="300" r="220" fill="#fff" opacity=".12"/><path d="M0 700 450 350l300 250 250-200 600 400v100H0z" fill="#fff" opacity=".16"/></svg>');
        return;
      }
      if (url.pathname.startsWith('/workshop/api/')) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Fixture read not found.');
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
