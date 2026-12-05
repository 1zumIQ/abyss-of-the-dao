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
  const workshopStyles = await postcss([tailwindcss()]).process(
    await readFile(globalsPath, 'utf8'), { from: globalsPath },
  );
  const wikiGlobalsPath = `${root}apps/wiki/src/app/globals.css`;
  const wikiStyles = await postcss([tailwindcss()]).process(
    await readFile(wikiGlobalsPath, 'utf8'), { from: wikiGlobalsPath },
  );
  const workshopAdapterStyles = await readFile(
    `${root}packages/release-presentation/src/ui/workshop-modal.css`, 'utf8',
  );
  const fixtureBackdropStyles = `
    body:has(.c-mobile-topbar) {
      background-color: #17212a;
      background-image:
        radial-gradient(ellipse at 18% 24%, rgba(116, 157, 173, 0.36) 0 1px, transparent 2px),
        radial-gradient(ellipse at 73% 68%, rgba(206, 175, 112, 0.3) 0 1px, transparent 2px),
        repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.045) 0 1px, transparent 1px 9px);
      background-size: 23px 23px, 31px 31px, auto;
    }
  `;
  const assets = new Map(client.outputFiles.map((file) => [`/${file.path.split('/').at(-1)}`, file.text]));
  for (const [name, styles] of [['workshop', workshopStyles], ['wiki', wikiStyles]] as const) {
    assets.set(`/modal-layout-${name}.css`, `${styles.css}\n${workshopAdapterStyles}\n${fixtureBackdropStyles}`);
  }
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    const path = url.pathname;
    const stylesheet = url.searchParams.get('stylesheet') === 'wiki' ? 'wiki' : 'workshop';
    const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
      + `<title>Workshop modal layout fixture</title><link rel="stylesheet" href="/modal-layout-${stylesheet}.css">`
      + '<div id="root"></div><script type="module" src="/modal-layout-client.js"></script>';
    response.writeHead(200, { 'Content-Type': `${path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html'}; charset=utf-8` });
    const pending = path === '/ssr'
      ? '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>Server rendered modal layout fixture</title><link rel="stylesheet" href="/modal-layout-workshop.css">'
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
