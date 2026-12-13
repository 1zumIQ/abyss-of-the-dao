import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import * as Effect from 'effect/Effect';

import { cases as wikiCases } from '../../apps/wiki/tooling/testing/browser-fixtures/error-pages/cases';
import { cases as workshopCases } from '../../apps/workshop/tooling/testing/browser-fixtures/error-pages/cases';
import { compileFixtureStyles } from '@daoyuan/config/testing/browser-fixture';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

const root = new URL('../../', import.meta.url);
const fixtureDirectory = new URL('./error-pages/', import.meta.url);
const assets = new Map<string, Uint8Array>();

const compileApp = Effect.fn('dev.error-pages.compile-app')(function* (app: 'wiki' | 'workshop') {
  const directory = new URL(`apps/${app}/`, root);
  const fixture = new URL('tooling/testing/browser-fixtures/error-pages/', directory);
  const stubs = fileURLToPath(new URL('next-stubs.tsx', fixtureDirectory));
  const [result, css, html] = yield* Effect.all([
    portStep(() => build({
      absWorkingDir: fileURLToPath(directory),
      tsconfig: fileURLToPath(new URL('tsconfig.json', directory)),
      nodePaths: [fileURLToPath(new URL('node_modules/', directory))],
      entryPoints: {
        bundle: fileURLToPath(new URL('app.tsx', fixture)),
      },
      alias: {
        'next/link': stubs,
        'next/navigation': stubs,
      },
      plugins: [{
        name: 'fixture-reporting',
        setup(builder) {
          // Route error screens report through one module per app; its typed stub sends nothing.
          const reporting = app === 'workshop'
            ? /^@daoyuan\/workshop-client\/shell\/route-failure-reporting$/
            : /^@daoyuan\/wiki-observability\/client\/route-failure$/;
          builder.onResolve({ filter: reporting }, () => ({
            path: fileURLToPath(new URL('route-failure-stub.ts', fixture)),
          }));
        },
      }],
      conditions: ['cloudflare', 'style'],
      define: {
        'process.env': '{}',
        'process.env.NODE_ENV': '"production"',
      },
      loader: { '.css': 'empty', '.min.js': 'file' },
      bundle: true,
      jsx: 'automatic',
      format: 'esm',
      outdir: 'out',
      publicPath: `/${app}/`,
      target: 'es2022',
      write: false,
    })),
    Effect.forEach([
      new URL('src/app/globals.css', directory),
      ...(app === 'workshop' ? [
        new URL('../../packages/registry/src/ui/registry.css', directory),
        new URL('../../packages/release-presentation/src/ui/workshop-modal.css', directory),
        new URL('../../packages/review/src/ui/review.css', directory),
        new URL('fixture.css', fixture),
      ] : []),
    ], (stylesheet) => portStep(() => compileFixtureStyles(stylesheet)), { concurrency: 'unbounded' }).pipe(
      Effect.map((styles) => styles.join('\n')),
    ),
    portStep(() => readFile(new URL('index.html', fixture), 'utf8')),
  ], { concurrency: 'unbounded' });
  for (const output of result.outputFiles) {
    assets.set(`/${app}/${output.path.split('/').at(-1)}`, output.contents);
  }
  assets.set(`/${app}/bundle.css`, Buffer.from(css));
  assets.set(`/${app}/`, Buffer.from(html.replaceAll('"/', `"/${app}/`)));
});

await runPromise(Effect.all([compileApp('wiki'), compileApp('workshop')], { concurrency: 'unbounded', discard: true }));
assets.set('/', await readFile(new URL('index.html', fixtureDirectory)));
assets.set('/cases.json', Buffer.from(JSON.stringify([
  ...wikiCases.map((item) => ({ ...item, app: 'wiki' })),
  ...workshopCases.map((item) => ({ ...item, app: 'workshop' })),
])));

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  // Previews use local fixture state; application telemetry and backend requests stay disabled.
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'none'");
  if (pathname === '/favicon.ico') { response.writeHead(204).end(); return; }
  const normalized = pathname === '/wiki' || pathname === '/workshop' ? `${pathname}/` : pathname;
  const body = assets.get(normalized);
  if (!body) { response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Fixture resource not found.'); return; }
  const contentType = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.json') ? 'application/json' : 'text/html';
  response.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8` }).end(body);
});

const port = Number(process.env.DAOYUAN_ERROR_FIXTURE_PORT ?? 4389);
await runPromise(Effect.callback<void, Error>((resume) => {
  server.once('error', (error) => resume(Effect.fail(error)));
  server.listen(port, '127.0.0.1', () => resume(Effect.void));
}));
process.stdout.write(`Error page fixture: http://127.0.0.1:${port}\n`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
