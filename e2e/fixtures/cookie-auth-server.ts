import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Metafile } from 'esbuild';
import type { DpopBrowserScenario } from './dpop-browser-acceptance';

export type AuthHttpEvidence = {
  method: string;
  path: string;
  cookie: string;
  origin: string | undefined;
  destination: string | undefined;
  body: string;
  status: number;
  setCookies: string[];
  location: string | null;
  responseBody: string;
  authorization: string | undefined;
  dpop: string | undefined;
};

type AuthRouteBundle = {
  handle(url: string, init: RequestInit): Promise<Response>;
  providerRequests: Array<{ url: string; body: string }>;
  holdNextPreview(): void;
  releasePreview(): void;
  previewWaiting(): boolean;
};

/** The route bundle's module body; each call evaluates it afresh with that fixture's environment. */
type AuthRouteFactory = (environment: Readonly<Record<string, string>>) => AuthRouteBundle;

const root = path.resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
/** The bundle reads `process.env` through this factory parameter, never the worker's environment. */
const routeEnvironment = '__daoyuanAuthFixtureEnvironment';

// Playwright workers load fixture source/config once. Reuse immutable bytes only
// for that process; every new worker/run rebuilds from the current checkout.
let certificate: Promise<{ cert: Buffer; key: Buffer }> | undefined;
type BrowserVariant = 'cookie' | 'dpop' | 'workshop';
const browserBundles = new Map<BrowserVariant, ReturnType<typeof buildBrowserBundle>>();
// The route bundle embeds no origin or secret: those are arguments of the
// factory it exports. Its only input besides the checkout is the variant.
const routeBundles = new Map<boolean, ReturnType<typeof buildRouteBundle>>();

/**
 * The checked-in files a bundle read, relative to the root. Installed packages,
 * generated entries and the provider stub this fixture writes are left out.
 */
function bundledFiles(metafile: Metafile, workingDirectory: string): string[] {
  return Object.keys(metafile.inputs)
    .filter(input => !input.includes(':') && !input.startsWith('<'))
    .map(input => path.relative(root, path.resolve(workingDirectory, input)))
    .filter(file => !file.startsWith('..') && !file.split('/').includes('node_modules'));
}

async function createCertificate(directory: string) {
  const certificatePath = path.join(directory, 'certificate.pem');
  const keyPath = path.join(directory, 'key.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-keyout', keyPath, '-out', certificatePath,
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ], { stdio: 'ignore' });
  const [cert, key] = await Promise.all([readFile(certificatePath), readFile(keyPath)]);
  return { cert, key };
}

async function buildBrowserBundle(variant: BrowserVariant) {
  const browser = await build({
    absWorkingDir: root,
    entryPoints: [variant === 'workshop'
      ? 'apps/workshop/tooling/testing/browser-fixtures/auth/app.tsx' : variant === 'dpop'
      ? 'e2e/fixtures/dpop-browser-acceptance.ts'
      : 'e2e/fixtures/cookie-auth-browser.ts'],
    bundle: true, format: 'esm', target: 'es2022', write: false, outfile: 'browser.js', metafile: true,
    ...(variant === 'workshop' ? {
      tsconfig: path.join(root, 'apps/workshop/tsconfig.json'),
      define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
        'process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED': JSON.stringify('false'),
        'process.env.NEXT_PUBLIC_SENTRY_DSN': JSON.stringify(''),
      },
      plugins: [{ name: 'workshop-browser-shell', setup(plugin) {
        plugin.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'workshop-fixture' }));
        plugin.onResolve({ filter: /^@\/platform\/observability\/client\/loader$/ }, () => ({ path: 'observability', namespace: 'workshop-fixture' }));
        plugin.onLoad({ filter: /.*/, namespace: 'workshop-fixture' }, ({ path: name }) => ({
          contents: name === 'navigation'
            ? 'export const useRouter = () => ({ refresh() {} });'
            : 'export const loadWorkshopBrowserObservability = () => {};',
        }));
      } }],
    } : {}),
  });
  return {
    js: browser.outputFiles.find(file => file.path.endsWith('/browser.js'))!.text,
    css: browser.outputFiles.find(file => file.path.endsWith('/browser.css'))?.text ?? '',
    files: bundledFiles(browser.metafile, root),
  };
}

function getBrowserBundle(variant: BrowserVariant) {
  let bundle = browserBundles.get(variant);
  if (!bundle) {
    bundle = buildBrowserBundle(variant).catch((error: unknown) => {
      browserBundles.delete(variant);
      throw error;
    });
    browserBundles.set(variant, bundle);
  }
  return bundle;
}

async function buildRouteBundle(workshopReact: boolean): Promise<{ text: string; files: string[] }> {
  const directory = await mkdtemp(path.join(tmpdir(), 'daoyuan-cookie-auth-routes-'));
  try {
    // Only provider HTTP is injected. The production token exchange still checks
    // its response schemas and PKCE verifier, and creates the real encrypted session.
    const providerPath = path.join(directory, 'provider.ts');
    await writeFile(providerPath, `
      export const providerRequests = [];
      export async function fetch(input, init) {
        const url = String(input);
        providerRequests.push({ url, body: String(init?.body ?? '') });
        if (url === 'https://discord.com/api/oauth2/token') return Response.json({
          access_token: 'fixture_access_token_only', token_type: 'Bearer', scope: 'identify'
        });
        if (url === 'https://discord.com/api/users/@me') return Response.json({
          id: '123456789012345678', username: 'browser-fixture', global_name: 'Browser Fixture', avatar: null
        });
        throw new Error('Unexpected provider request: ' + url);
      }
    `);
    const routeModules = {
      start: 'discord/start', callback: 'discord/callback',
      bootstrap: 'embed/bootstrap', fallback: 'embed/fallback', session: 'session', logout: 'logout',
      cookieProbe: 'embed/cookie-probe', dpopAttempt: 'dpop/attempt',
      dpopResult: 'dpop/attempt/result', dpopToken: 'dpop/token',
      externalAttempt: 'embed/external/attempt', externalResult: 'embed/external/attempt/result',
    };
    const source = `${Object.entries(routeModules).map(([name, route]) => (
      `import * as ${name} from ${JSON.stringify(path.join(root, 'apps/wiki/src/app/api/auth', route, 'route.ts'))};`
    )).join('\n')}
      ${workshopReact ? `import { createAuthenticatedPreviewFixture, previewFixtureEntry, previewFixturePath } from ${JSON.stringify(path.join(root, 'apps/workshop/tooling/testing/browser-fixtures/auth/preview-fixture.ts'))};` : ''}
      import { NextRequest } from 'next/server';
      import { authenticateDpopConsumerRequest, getDpopConsumerPolicy, SYSTEM_DPOP_CONSUMER_CLOCK } from '@daoyuan/auth/server/dpop-consumer';
      import { runPromise } from '@daoyuan/effect-kit/run';
      import { decodeAuthSessionResponse, WIKI_APPLAUSE_CONSUMER_POLICY_ID, WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
      import { readDpopConsumerRuntimeConfig } from ${JSON.stringify(path.join(root, 'apps/wiki/src/platform/auth/server/config.ts'))};
      import { createRuntimeDpopReplayPort } from ${JSON.stringify(path.join(root, 'e2e/fixtures/dpop-auth-repositories.ts'))};
      export { providerRequests } from ${JSON.stringify(providerPath)};
      const routes = { ${Object.entries(routeModules).map(([name, route]) => (
        `${JSON.stringify(`/api/auth/${route}`)}: ${name}`
      )).join(',')} };
      let previewHandler;
      let pausePreview;
      let releasePause;
      let previewPending = false;
      export function holdNextPreview() { pausePreview = new Promise(resolve => { releasePause = resolve; }); }
      export function releasePreview() { releasePause?.(); }
      export function previewWaiting() { return previewPending; }
      export async function handle(url, init) {
        const request = new NextRequest(url, init);
        ${workshopReact ? `if (request.nextUrl.pathname === previewFixturePath) {
          previewHandler ??= createAuthenticatedPreviewFixture(process.env, createRuntimeDpopReplayPort());
          const response = await (await previewHandler)(request, previewFixtureEntry);
          if (response.ok && pausePreview) {
            const pause = pausePreview; pausePreview = undefined; previewPending = true;
            try { await pause; } finally { previewPending = false; }
          }
          return response;
        }` : ''}
        const resourcePolicyId = request.nextUrl.pathname === '/api/v1/characters/applause/quota'
          ? WIKI_APPLAUSE_CONSUMER_POLICY_ID
          : request.nextUrl.pathname === '/workshop/api/registry/packages/browser-fixture/releases/v1/artifact'
            ? WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID : null;
        if (resourcePolicyId) {
          // Cookie requests use the production session route; DPoP requests keep
          // the exact shared consumer verifier and replay repository below.
          if (!request.headers.has('authorization')) {
            const response = await session.GET(request);
            const current = decodeAuthSessionResponse(await response.json());
            return new Response(null, { status: current?.authenticated ? 204 : 401 });
          }
          const config = readDpopConsumerRuntimeConfig();
          const result = await runPromise(authenticateDpopConsumerRequest(request, {
            policy: getDpopConsumerPolicy(resourcePolicyId), tokenConfig: config,
            publicOrigin: config.authOrigin, clock: SYSTEM_DPOP_CONSUMER_CLOCK,
            replay: createRuntimeDpopReplayPort(),
          }));
          return new Response(null, { status: result.kind === 'authenticated' ? 204 : 401 });
        }
        const handler = routes[request.nextUrl.pathname]?.[request.method];
        return handler ? handler(request) : new Response(null, { status: 404 });
      }
    `;
    const wikiRequire = createRequire(path.join(root, 'apps/wiki/package.json'));
    const bundle = await build({
      stdin: { contents: source, resolveDir: path.join(root, 'e2e'), loader: 'ts' },
      outfile: 'routes.cjs', write: false, bundle: true, platform: 'node', format: 'cjs', metafile: true,
      tsconfig: path.join(root, 'apps/wiki/tsconfig.json'),
      logOverride: { 'empty-import-meta': 'silent' },
      inject: [providerPath],
      define: { 'process.env': routeEnvironment },
      // Each fixture evaluates the module body again, so no state, origin or secret is shared.
      banner: { js: `module.exports = function createAuthRoutes(${routeEnvironment}) {\nconst module = { exports: {} };\nconst exports = module.exports;` },
      footer: { js: 'return module.exports;\n};' },
      plugins: [{ name: 'isolated-auth-fixture', setup(builder) {
        builder.onResolve({ filter: /^@\// }, args => {
          if (!args.importer.includes('/apps/workshop/')) return undefined;
          const base = path.join(root, 'apps/workshop/src', args.path.slice(2));
          const resolved = [base, `${base}.ts`, `${base}/index.ts`].find(candidate => existsSync(candidate) && path.extname(candidate));
          return resolved ? { path: resolved } : undefined;
        });
        if (workshopReact) {
          builder.onResolve({ filter: /^jsonc-parser$/ }, () => ({ path: wikiRequire.resolve('jsonc-parser'), external: true }));
        }
        builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: wikiRequire.resolve('next/server'), external: true }));
        builder.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'fixture' }));
        // Workshop provider leaves target Workers; this fixture injects its own ports.
        builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'cloudflare-workers', namespace: 'fixture' }));
        // Keep the real routes and replace only the Redis-backed ports.
        builder.onResolve({ filter: /^@\/platform\/auth\/(?:repositories|site-rate-limit)$/ }, () => (
          { path: path.join(root, 'e2e/fixtures/dpop-auth-repositories.ts') }
        ));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: fixture }) => ({
          contents: fixture === 'server-only' ? ''
            : 'export const env = {}; export function waitUntil(promise) { void promise; }',
        }));
      } }],
    });
    return { text: bundle.outputFiles[0]!.text, files: bundledFiles(bundle.metafile, process.cwd()) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function getRouteBundle(workshopReact: boolean) {
  let bundle = routeBundles.get(workshopReact);
  if (!bundle) {
    bundle = buildRouteBundle(workshopReact).catch((error: unknown) => {
      routeBundles.delete(workshopReact);
      throw error;
    });
    routeBundles.set(workshopReact, bundle);
  }
  return bundle;
}

/**
 * Every repository file the browser and route bundles of one fixture variant
 * read, after this fixture's resolution overrides. The Auth suites' cache keys
 * must cover them.
 */
export async function authFixtureFiles(
  options: Readonly<{ consumer?: DpopBrowserScenario; workshopReact?: boolean }> = {},
): Promise<string[]> {
  const [browser, routes] = await Promise.all([
    getBrowserBundle(options.workshopReact ? 'workshop' : options.consumer ? 'dpop' : 'cookie'),
    getRouteBundle(Boolean(options.workshopReact)),
  ]);
  return [...new Set([...browser.files, ...routes.files])].sort();
}

export async function startCookieAuthFixture(
  withoutOpener = false,
  options: Readonly<{ consumer?: DpopBrowserScenario; workshopReact?: boolean; cookieAvailable?: boolean; httpHost?: boolean }> = {},
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'daoyuan-cookie-auth-'));
  const certificatePath = path.join(directory, 'certificate.pem');
  const routePath = path.join(directory, 'routes.cjs');
  let server: ReturnType<typeof createServer> | undefined;
  let httpHostServer: ReturnType<typeof createHttpServer> | undefined;
  const stop = async () => {
    try {
      httpHostServer?.closeAllConnections();
      httpHostServer?.close();
      const listener = server;
      if (listener?.listening) {
        listener.closeAllConnections();
        await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
      }
    } finally {
      delete require.cache[routePath];
      await rm(directory, { recursive: true, force: true });
    }
  };

  try {
    certificate ??= createCertificate(directory).catch((error: unknown) => {
      certificate = undefined;
      throw error;
    });
    const tls = await certificate;
    await writeFile(certificatePath, tls.cert);
    const browser = await getBrowserBundle(options.workshopReact ? 'workshop' : options.consumer ? 'dpop' : 'cookie');
    const evidence: AuthHttpEvidence[] = [];
    const providerNavigations: Array<{ referer: string | null }> = [];
    const errors: string[] = [];
    server = createServer(tls, (incoming, outgoing) => {
      void (async () => {
        const url = new URL(incoming.url ?? '/', `https://${incoming.headers.host}`);
        if (url.pathname === '/host') {
          outgoing.setHeader('Content-Type', 'text/html; charset=utf-8');
          outgoing.end(hostPage());
          return;
        }
        if (options.workshopReact && url.pathname === '/workshop/__e2e__/dpop') {
          outgoing.setHeader('Content-Type', 'text/html; charset=utf-8');
          outgoing.end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="same-origin"><title>Workshop React auth fixture</title><link rel="stylesheet" href="/browser.css"><div id="workshop-root"></div><script type="module" src="/browser.js"></script></html>');
          return;
        }
        if (url.pathname === '/embed/applause' || url.pathname === '/v52' || url.pathname === '/workshop/__e2e__/dpop') {
          outgoing.setHeader('Content-Type', 'text/html; charset=utf-8');
          outgoing.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="same-origin"><title>Wiki auth browser fixture</title>
            <h1>Wiki sign-in</h1><label><input id="consent" type="checkbox">I have read and agree to the current terms</label>
            <button id="login" disabled>Sign in with Discord</button><button id="continue" hidden></button>
            <button id="cancel" hidden>Cancel sign-in</button>
            <output id="status" aria-live="polite">Not signed in</output>
            <button id="logout" hidden>Sign out</button>
            ${options.consumer ? '<button id="resource">Request protected resource</button><p id="resource-result"></p>' : '<p id="logout-result" aria-live="polite"></p>'}
            <script type="module" src="/browser.js"></script></html>`);
          return;
        }
        if (url.pathname === '/provider/authorize') {
          providerNavigations.push({ referer: incoming.headers.referer ?? null });
          const callback = new URL(url.searchParams.get('redirect_uri')!);
          callback.searchParams.set('state', url.searchParams.get('state')!);
          callback.searchParams.set('code', 'fixture_authorization_code');
          outgoing.setHeader('Content-Type', 'text/html; charset=utf-8');
          if (withoutOpener) outgoing.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
          outgoing.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Discord provider fixture</title><h1>Discord provider fixture</h1>
            <a href="${callback.href.replaceAll('&', '&amp;')}">Authorize Discord</a>`);
          return;
        }
        if (url.pathname === '/browser.js' || url.pathname === '/browser.css') {
          const isScript = url.pathname === '/browser.js';
          outgoing.setHeader('Content-Type', isScript ? 'text/javascript' : 'text/css');
          outgoing.setHeader('Cache-Control', 'private, max-age=3600, immutable');
          outgoing.end(isScript ? browser.js : browser.css);
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of incoming as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks).toString('utf8');
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (typeof value === 'string') headers.set(name, value);
        }
        const response = await routes.handle(url.href, {
          method: incoming.method,
          headers,
          ...(body ? { body } : {}),
        });
        // Redirect only the external provider origin into this local fixture.
        // Preserve the real operation's status, cookies, and every OAuth parameter.
        const location = response.headers.get('location');
        if (location?.startsWith('https://discord.com/oauth2/authorize?')) {
          response.headers.set('location', `${hostOrigin}/provider/authorize${new URL(location).search}`);
        }
        // Model a denied third-party Cookie write while keeping the production
        // issue/confirm handlers and their fresh challenge validation unchanged.
        // The sandbox also denies Storage Access through the browser's native API.
        if (options.consumer && !options.cookieAvailable && url.pathname === '/api/auth/embed/cookie-probe') {
          response.headers.delete('set-cookie');
        }
        const responseBody = await response.text();
        const setCookies = response.headers.getSetCookie();
        evidence.push({
          method: incoming.method ?? '', path: url.pathname,
          cookie: incoming.headers.cookie ?? '', origin: incoming.headers.origin,
          destination: incoming.headers['sec-fetch-dest'] as string | undefined,
          body, status: response.status, setCookies,
          location: response.headers.get('location'), responseBody,
          authorization: incoming.headers.authorization,
          dpop: typeof incoming.headers.dpop === 'string' ? incoming.headers.dpop : undefined,
        });
        outgoing.writeHead(response.status, {
          ...Object.fromEntries(response.headers),
          ...(setCookies.length ? { 'set-cookie': setCookies } : {}),
        });
        outgoing.end(responseBody);
      })().catch((error: unknown) => {
        errors.push(String(error));
        outgoing.writeHead(500).end('Fixture request failed');
      });
    });
    const listener = server;
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    const address = listener.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture TCP address');
    const authOrigin = `https://127.0.0.1:${address.port}`;
    const hostOrigin = `https://localhost:${address.port}`;
    function hostPage(): string {
      const framePath = options.consumer === 'workshop'
            ? '/workshop/__e2e__/dpop?consumer=workshop'
            : `/embed/applause${options.consumer ? '?consumer=wiki' : ''}`;
      return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cross-site auth host</title>
            <h1>Cross-site auth host</h1><iframe title="Wiki login" src="${authOrigin}${framePath}" referrerpolicy="no-referrer"
            ${options.consumer ? '' : 'allow="storage-access"'} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox${options.consumer ? '' : ' allow-storage-access-by-user-activation'}" style="width:95vw;height:70vh"></iframe>`;
    }
    // A loopback name is potentially trustworthy, so only a mapped hostname gives the frame beneath
    // it a real nonsecure context. The configuration maps this name to the loopback address.
    let httpHostOrigin: string | undefined;
    if (options.httpHost) {
      httpHostServer = createHttpServer((_request, response) => {
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(hostPage());
      });
      const httpListener = httpHostServer;
      await new Promise<void>((resolve, reject) => {
        httpListener.once('error', reject);
        httpListener.listen(0, '127.0.0.1', resolve);
      });
      const httpAddress = httpListener.address();
      if (!httpAddress || typeof httpAddress === 'string') throw new Error('Missing fixture HTTP address');
      httpHostOrigin = `http://tavern-http.invalid:${httpAddress.port}`;
    }
    await writeFile(routePath, (await getRouteBundle(Boolean(options.workshopReact))).text);
    const routes = (require(routePath) as AuthRouteFactory)({
      DAOYUAN_ENVIRONMENT: 'preview', VERCEL_ENV: 'preview', DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', DAOYUAN_AUTH_ORIGIN: authOrigin,
      DAOYUAN_AUTH_SESSION_SECRET: randomBytes(32).toString('base64'),
      CONSUMER_SUBJECT_HMAC_SECRET: randomBytes(32).toString('base64'),
      DAOYUAN_DISCORD_CLIENT_ID: '123456789', DAOYUAN_DISCORD_CLIENT_SECRET: 'fixture-only',
    });
    return { authOrigin, hostOrigin, httpHostOrigin, certificatePath, evidence, errors, providerNavigations, providerRequests: routes.providerRequests,
      holdNextPreview: () => routes.holdNextPreview(), releasePreview: () => routes.releasePreview(), previewWaiting: () => routes.previewWaiting(), stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

// Optional manual acceptance uses the identical provider and real auth routes.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixture = await startCookieAuthFixture(process.argv.includes('--no-opener'));
  process.stdout.write(`Browser fixture: ${fixture.hostOrigin}/host\nCertificate: ${fixture.certificatePath}\n`);
  process.once('SIGINT', () => void fixture.stop());
  process.once('SIGTERM', () => void fixture.stop());
}
