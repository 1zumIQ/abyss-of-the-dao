import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Real Wiki ModalFrame, term card, Share surface and toast layer with the Wiki stylesheet. */
export async function startWikiModalOverlaysServer() {
  const client = await build({
    absWorkingDir: `${root}apps/wiki`,
    entryPoints: [`${root}e2e/fixtures/wiki-modal-overlays-client.tsx`],
    nodePaths: [`${root}apps/wiki/node_modules`],
    bundle: true, format: 'esm', target: 'es2022', write: false,
    outfile: '/tmp/wiki-modal-overlays-client.js', tsconfig: 'tsconfig.json', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' },
  });
  const globalsPath = `${root}apps/wiki/src/app/globals.css`;
  const styles = await postcss([tailwindcss()]).process(await readFile(globalsPath, 'utf8'), { from: globalsPath });
  const assets = new Map(client.outputFiles.map((file) => [`/${file.path.split('/').at(-1)}`, file.text]));
  assets.set('/wiki-modal-overlays-client.css', styles.css);
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://fixture.invalid').pathname;
    response.writeHead(200, { 'Content-Type': `${path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html'}; charset=utf-8` });
    response.end(assets.get(path) ?? '<!doctype html><html lang="en" data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>Wiki modal overlays fixture</title><link rel="stylesheet" href="/wiki-modal-overlays-client.css">'
      + '<div id="root"></div><script type="module" src="/wiki-modal-overlays-client.js"></script></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}
