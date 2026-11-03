import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('../../', import.meta.url));

// The viewport bundle runs without a Next runtime, so the Sentry SDK's pages
// router instrumentation cannot be bundled here. These tests never assert on
// observability; keep the local failure reporting and no-op the SDK capture.
const sentrySdkStub: import('esbuild').Plugin = {
  name: 'sentry-sdk-stub',
  setup(build) {
    build.onResolve({ filter: /^@sentry\/nextjs$/ }, () => ({ path: 'sentry-sdk-stub', namespace: 'sentry-sdk-stub' }));
    build.onLoad({ filter: /.*/, namespace: 'sentry-sdk-stub' }, () => ({
      contents: `
        const scope = { setTag() {}, setContext() {}, setFingerprint() {} };
        export function withScope(callback) { callback(scope); }
        export function captureException() {}
        export function captureMessage() {}
      `,
      loader: 'js',
    }));
  },
};

export type WorkshopViewportServer = Readonly<{
  origin: string;
  close(): Promise<void>;
}>;

/** Shared compiled app/runner fixture for Playwright and native WKWebView probes. */
export async function startWorkshopViewportServer(
  { port = 0, modelSystemInsets = false, clientAfterLoad = false }: Readonly<{
    port?: number;
    /** Desktop-only CSS environment model; native runs MUST leave this false. */
    modelSystemInsets?: boolean;
    /** Model a bridge chunk loaded by the app after the iframe's load event. */
    clientAfterLoad?: boolean;
  }> = {},
): Promise<WorkshopViewportServer> {
  const assets = new Map<string, string>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    let body = assets.get(url.pathname);
    let contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
    if (url.pathname === '/host') {
      contentType = 'text/html';
      body = `<!doctype html><meta name="viewport" content="width=device-width,viewport-fit=cover,initial-scale=1">
        <title>Tavern layout contract model</title><style>
        /* SillyTavern 51ad27fb8 public/style.css: transformed root + fixed body.
           Chat data is omitted; its containing-block geometry is retained. */
        html { transform: translateZ(0); backface-visibility: hidden; }
        body { margin: 0; position: fixed; width: 100%; height: 100vh; height: 100dvh; overflow: hidden; }
        </style>
        <main id="chat">Tavern chat</main><textarea id="character_json_data" hidden></textarea>
        <button type="button">道渊工坊</button>`;
    } else if (url.pathname === '/workshop/configurations') {
      contentType = 'text/html';
      body = `<!doctype html><meta name="viewport" content="width=device-width,viewport-fit=cover,initial-scale=1">
        <link rel="stylesheet" href="/client.css"><style>body{margin:0}*{box-sizing:border-box}</style>
        <div id="root"></div>${clientAfterLoad
          ? `<script>addEventListener('load', () => { void import('/client.js'); }, { once: true });</script>`
          : '<script type="module" src="/client.js"></script>'}`;
    }
    response.writeHead(body === undefined ? 404 : 200, {
      'Content-Type': `${contentType}; charset=utf-8`,
      'Cache-Control': 'no-store',
      // The native WKWebView host uses tauri://localhost, including for runner modules.
      'Access-Control-Allow-Origin': '*',
    });
    response.end(body ?? 'not found');
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const close = async (): Promise<void> => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  };
  try {
    for (const entry of ['bootstrap', 'controller']) {
      const result = await build({
        absWorkingDir: `${root}apps/scripts`,
        entryPoints: [`src/entrypoints/workshop-${entry}.ts`],
        bundle: true, format: 'esm', target: 'es2022', write: false,
        define: {
          __DAOYUAN_WORKSHOP_APP_ORIGIN__: JSON.stringify(origin),
          __DAOYUAN_WORKSHOP_CHANNEL__: '"prod"',
          __DAOYUAN_WORKSHOP_RELEASE_ID__: '"viewport-test"',
          __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: 'null',
          __DAOYUAN_WORKSHOP_SENTRY_DSN__: 'null',
        },
      });
      assets.set(entry === 'bootstrap' ? '/daoyuan-workshop.js' : '/daoyuan-workshop-controller.js',
        result.outputFiles[0]!.text);
    }
    const client = await build({
      absWorkingDir: `${root}apps/workshop`,
      entryPoints: ['tooling/testing/e2e/workshop-viewport-fixture.tsx'],
      bundle: true, format: 'esm', target: 'es2022', write: false, outfile: '/tmp/client.js',
      tsconfig: 'tsconfig.json',
      define: {
        'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED': '"false"',
        'process.env.NEXT_PUBLIC_SENTRY_DSN': '""',
      },
      plugins: [sentrySdkStub],
    });
    for (const output of client.outputFiles) assets.set(`/${output.path.split('/').at(-1)}`, output.text);
    // Sheet portals depend on the app's real utility classes and theme layers.
    // Use its existing CSS pipeline instead of approximating their positioning.
    const globalsPath = `${root}apps/workshop/src/app/globals.css`;
    const globals = await postcss([tailwindcss()]).process(
      await readFile(globalsPath, 'utf8'), { from: globalsPath },
    );
    assets.set('/client.css', `${globals.css}
  ${await readFile(
      `${root}apps/workshop/src/app/workshop/[locale]/(site)/(consumer)/configurations/local-preview-workspace.module.css`, 'utf8',
    )}`);
    if (modelSystemInsets) {
      // This substitutes only UA env resolution. Production shell selectors and
      // calculations remain intact; it does not simulate an iOS WKWebView.
      assets.set('/client.css', assets.get('/client.css')!.replace(
        /env\(safe-area-inset-(top|right|bottom|left),\s*[^)]+\)/gu,
        'var(--fixture-system-inset-$1, 0px)',
      ));
    }
    const helper = await build({
      absWorkingDir: root,
      entryPoints: ['e2e/fixtures/workshop-tavern.ts'],
      bundle: true, format: 'esm', target: 'es2022', write: false,
    });
    assets.set('/fixture-bootstrap.js', helper.outputFiles[0]!.text);
    return { origin, close };
  } catch (error) {
    await close();
    throw error;
  }
}

// A stable loopback origin lets an external native inspector import the same fixture.
// Usage: pnpm exec tsx e2e/fixtures/workshop-viewport-server.ts [port]
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.argv[2] ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError('Fixture port must be an integer between 0 and 65535');
  }
  const server = await startWorkshopViewportServer({ port });
  console.log(server.origin);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { void server.close(); });
  }
}
