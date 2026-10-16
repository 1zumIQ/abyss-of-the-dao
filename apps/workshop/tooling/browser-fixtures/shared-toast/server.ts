import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';

import { startStaticReactSpa, type StaticReactSpa } from '../navigation/static-react-spa';

export async function startSharedToastFixture(): Promise<StaticReactSpa> {
  const directory = new URL('.', import.meta.url);
  const stylesheet = new URL('../../../src/app/globals.css', directory);
  const compiledStyles = await readFile(stylesheet, 'utf8').then((source) => postcss([tailwindcss()])
    .process(source, { from: fileURLToPath(stylesheet) })
    .then((result) => result.css));
  const spa = await startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'] });
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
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
    if (!address || typeof address === 'string') throw new Error('Toast fixture did not bind a TCP port');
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
