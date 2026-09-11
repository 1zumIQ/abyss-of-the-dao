import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Real Workshop adapter, real CSS pipeline; only immutable entry data is synthetic. */
export async function startModalLayoutServer() {
  const ssr = await build({
    absWorkingDir: `${root}apps/workshop`,
    entryPoints: [`${root}e2e/fixtures/modal-layout-ssr.tsx`],
    nodePaths: [`${root}apps/workshop/node_modules`],
    bundle: true, format: 'esm', target: 'es2022', write: false,
    tsconfig: 'tsconfig.json', define: { 'process.env.NODE_ENV': '"production"' },
  });
  const { renderPendingPortrait } = await import(`data:text/javascript;base64,${Buffer.from(ssr.outputFiles[0]!.text).toString('base64')}`) as {
    renderPendingPortrait(width: number, height: number): string;
  };
  const client = await build({
    absWorkingDir: `${root}apps/workshop`,
    entryPoints: [`${root}e2e/fixtures/modal-layout-client.tsx`],
    nodePaths: [`${root}apps/workshop/node_modules`],
    bundle: true, format: 'esm', target: 'es2022', write: false,
    outfile: '/tmp/modal-layout-client.js', tsconfig: 'tsconfig.json',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const globalsPath = `${root}apps/workshop/src/app/globals.css`;
  const styles = await postcss([tailwindcss()]).process(
    await readFile(globalsPath, 'utf8'), { from: globalsPath },
  );
  const assets = new Map(client.outputFiles.map((file) => [`/${file.path.split('/').at(-1)}`, file.text]));
  assets.set('/modal-layout-client.css', `${styles.css}\n${await readFile(
    `${root}apps/workshop/src/modules/registry/ui/workshop-modal.css`, 'utf8',
  )}`);
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    const path = url.pathname;
    const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>Workshop modal layout fixture</title><link rel="stylesheet" href="/modal-layout-client.css">'
      + '<div id="root"></div><script type="module" src="/modal-layout-client.js"></script>';
    response.writeHead(200, { 'Content-Type': `${path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html'}; charset=utf-8` });
    const pending = path === '/ssr'
      ? '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>Server rendered modal layout fixture</title><link rel="stylesheet" href="/modal-layout-client.css">'
        + renderPendingPortrait(url.searchParams.has('tall') ? 941 : 1000, url.searchParams.has('tall') ? 1672 : 1500)
      : html;
    response.end(assets.get(path) ?? pending);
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
