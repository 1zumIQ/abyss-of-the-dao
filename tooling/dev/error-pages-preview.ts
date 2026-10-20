import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { cases as wikiCases } from '../../apps/wiki/tooling/browser-fixtures/error-pages/cases';
import { cases as workshopCases } from '../../apps/workshop/tooling/browser-fixtures/error-pages/cases';
import { compileWorkshopStyles } from '../../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

const root = new URL('../../', import.meta.url);
const fixtureDirectory = new URL('./error-pages/', import.meta.url);
const assets = new Map<string, Uint8Array>();

async function compileApp(app: 'wiki' | 'workshop') {
  const directory = new URL(`apps/${app}/`, root);
  const fixture = new URL('tooling/browser-fixtures/error-pages/', directory);
  const stubs = fileURLToPath(new URL('next-stubs.tsx', fixtureDirectory));
  const [result, css, html] = await Promise.all([
    build({
      absWorkingDir: fileURLToPath(directory),
      tsconfig: fileURLToPath(new URL('tsconfig.json', directory)),
      nodePaths: [fileURLToPath(new URL('node_modules/', directory))],
      entryPoints: {
        bundle: fileURLToPath(new URL('app.tsx', fixture)),
        ...(app === 'wiki' ? { framework: fileURLToPath(new URL('framework.tsx', fixtureDirectory)) } : {}),
      },
      alias: {
        'next/link': stubs,
        'next/navigation': stubs,
        'fixture-default-global-error': fileURLToPath(new URL('node_modules/vinext/dist/shims/default-global-error.js', directory)),
      },
      plugins: app === 'workshop' ? [{
        name: 'fixture-reporting',
        setup(builder) {
          builder.onResolve({ filter: /^@\/platform\/observability(?:\/client)?$/ }, () => ({
            path: fileURLToPath(new URL('observability-stub.ts', fixture)),
          }));
        },
      }] : [],
      conditions: ['cloudflare', 'style'],
      define: { 'process.env': '{}', 'process.env.NODE_ENV': '"production"' },
      loader: { '.css': 'empty', '.min.js': 'file' },
      bundle: true,
      jsx: 'automatic',
      format: 'esm',
      outdir: 'out',
      publicPath: `/${app}/`,
      target: 'es2022',
      write: false,
    }),
    Promise.all([
      new URL('src/app/globals.css', directory),
      ...(app === 'workshop' ? [
        new URL('src/modules/registry/ui/registry.css', directory),
        new URL('src/modules/registry/ui/workshop-modal.css', directory),
        new URL('src/modules/review/ui/review.css', directory),
        new URL('fixture.css', fixture),
      ] : []),
    ].map(compileWorkshopStyles)).then((styles) => styles.join('\n')),
    readFile(new URL('index.html', fixture), 'utf8'),
  ]);
  for (const output of result.outputFiles) {
    assets.set(`/${app}/${output.path.split('/').at(-1)}`, output.contents);
  }
  assets.set(`/${app}/bundle.css`, Buffer.from(css));
  assets.set(`/${app}/`, Buffer.from(html.replaceAll('"/', `"/${app}/`)));
  if (app === 'wiki') {
    assets.set('/wiki/framework.html', Buffer.from(html.replaceAll('"/', '"/wiki/').replace('/wiki/bundle.js', '/wiki/framework.js')));
  }
}

await Promise.all([compileApp('wiki'), compileApp('workshop')]);
assets.set('/', await readFile(new URL('index.html', fixtureDirectory)));
assets.set('/cases.json', Buffer.from(JSON.stringify([
  ...[
    { id: 'framework-client-error', label: 'Unhandled client exception', group: 'Framework fallback', source: 'vinext/dist/shims/default-global-error.js' },
    { id: 'framework-server-error', label: 'Server error with digest', group: 'Framework fallback', source: 'vinext/dist/shims/default-global-error.js' },
  ].map((item) => ({ ...item, app: 'wiki' })),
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
  const key = normalized === '/wiki/' && url.searchParams.get('case')?.startsWith('framework-') ? '/wiki/framework.html' : normalized;
  const body = assets.get(key);
  if (!body) { response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Fixture resource not found.'); return; }
  const contentType = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.json') ? 'application/json' : 'text/html';
  response.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8` }).end(body);
});

const port = Number(process.env.DAOYUAN_ERROR_FIXTURE_PORT ?? 4389);
await new Promise<void>((resolve, reject) => server.listen(port, '127.0.0.1', resolve).once('error', reject));
process.stdout.write(`Error page fixture: http://127.0.0.1:${port}\n`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
