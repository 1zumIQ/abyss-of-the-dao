import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Actual components and CSS. Optional immutable git baseline is for external visual evidence. */
export async function startStableFeedbackServer(baseline?: string) {
  const read = async (path: string) => baseline
    ? execFileSync('git', ['show', `${baseline}:${path.slice(root.length)}`], { cwd: root, encoding: 'utf8' })
    : readFile(path, 'utf8');
  const plugins: Plugin[] = [{ name: 'local-navigation', setup(builder) {
    builder.onResolve({ filter: /open-created-draft$/ }, () => ({ path: 'navigation', namespace: 'feedback-fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'feedback-fixture' }, () => ({ contents: 'export function useOpenCreatedDraft(){return {openReplayableCreatedDraft:async()=>{throw new Error("Local fixture: creation unavailable")}}}', loader: 'js' }));
  } }];
  if (baseline) plugins.push({ name: 'git-baseline', setup(builder) {
    builder.onLoad({ filter: /\.(tsx?|css)$/ }, async ({ path }) => {
      if (!path.startsWith(root) || path.includes('/node_modules/') || path.includes('/e2e/')) return;
      return { contents: await read(path), loader: path.endsWith('.tsx') ? 'tsx' : path.endsWith('.css') ? 'css' : 'ts' };
    });
  } });
  const client = await build({
    absWorkingDir: `${root}apps/workshop`, entryPoints: [`${root}e2e/fixtures/stable-feedback-client.tsx`],
    nodePaths: [`${root}apps/workshop/node_modules`], bundle: true, format: 'esm', target: 'es2022', write: false,
    outfile: '/tmp/stable-feedback-client.js', tsconfig: 'tsconfig.json',
    define: { 'process.env.NODE_ENV': '"development"' }, plugins,
  });
  const globals = `${root}apps/workshop/src/app/globals.css`;
  const styles = await postcss([tailwindcss()]).process(await read(globals), { from: globals });
  const assets = new Map(client.outputFiles.map((file) => [`/${file.path.split('/').at(-1)}`, file.text]));
  const extraCss = await Promise.all([
    'apps/workshop/src/modules/authoring/ui/create/create.css',
    'apps/workshop/src/modules/authoring/ui/editor/editor.css',
  ].map((path) => read(root + path)));
  assets.set('/stable-feedback-client.css', `${styles.css}\n${extraCss.join('\n')}\n${assets.get('/stable-feedback-client.css') ?? ''}`);
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://fixture.invalid').pathname;
    if (path.startsWith('/api/')) { response.writeHead(503, { 'Content-Type': 'application/json' }); response.end('{"error":"Local fixture: network persistence unavailable"}'); return; }
    response.writeHead(200, { 'Content-Type': `${path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html'}; charset=utf-8` });
    response.end(assets.get(path) ?? '<!doctype html><html data-theme="light"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stable feedback fixture</title><link rel="stylesheet" href="/stable-feedback-client.css"><div id="root"></div><script type="module" src="/stable-feedback-client.js"></script></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, async close() {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  } };
}
