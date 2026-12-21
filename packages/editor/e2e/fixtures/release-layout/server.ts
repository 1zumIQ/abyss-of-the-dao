import { createServer } from 'node:http';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

import { WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION } from '@daoyuan/editor/authoring/domain';

import { createReleaseLayoutDiffResponse } from './diff';
import {
  createReleaseLayoutEditor,
  createReleaseLayoutEntryList,
  RELEASE_LAYOUT_DRAFT_IDS,
  releaseLayoutFindings,
  type ReleaseLayoutFixtureSize,
} from './read-models';

/** Serves the release page's reads for both fixture Drafts; commands are refused. */
export async function startReleaseLayoutFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const compiledStyles = await compileFixtureStyles(new URL('../styles.css', directory));
  const reads = new Map<string, string>();
  for (const size of ['small', 'large'] as const satisfies readonly ReleaseLayoutFixtureSize[]) {
    const draft = `/workshop/api/drafts/${RELEASE_LAYOUT_DRAFT_IDS[size]}`;
    reads.set(`${draft}/diff`, JSON.stringify(createReleaseLayoutDiffResponse(size)));
    reads.set(`${draft}/entries`, JSON.stringify({ schemaVersion: WORKSHOP_AUTHORING_ENTRY_LIST_SCHEMA_VERSION, data: createReleaseLayoutEntryList(size) }));
    reads.set(`${draft}/editor`, JSON.stringify({ schemaVersion: 1, data: createReleaseLayoutEditor(size) }));
    reads.set(`${draft}/validation-findings`, JSON.stringify({ schemaVersion: 1, data: releaseLayoutFindings }));
  }
  const spa = await startStaticReactSpa({
    directory,
    conditions: ['cloudflare', 'style'],
    compiledStyles,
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
      const read = reads.get(url.pathname);
      if (read) {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(read);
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
    if (!address || typeof address === 'string') throw new Error('Release layout fixture did not bind a TCP port');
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
