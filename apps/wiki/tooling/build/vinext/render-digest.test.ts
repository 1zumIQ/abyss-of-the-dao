import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';

/**
 * The digest contract both apps' failure correlation relies on, run against
 * the installed vinext and React production builds. The Flight server needs
 * the `react-server` condition and the Flight client and Fizz must not have
 * it, so each side runs in its own Node process.
 */
const appRoot = resolve(import.meta.dirname, '../../..');
const vinext = (path: string) => JSON.stringify(pathToFileURL(join(appRoot, 'node_modules/vinext/dist', path)).href);
const packageJson = JSON.stringify(join(appRoot, 'package.json'));
const workDirectory = mkdtempSync(join(tmpdir(), 'wiki-render-digest-'));
afterAll(() => rmSync(workDirectory, { recursive: true, force: true }));

type ServerRender = Readonly<{
  /** The digest on each error vinext passed to `onRequestError`. */
  reported: readonly (string | null)[];
  /** The digests of the error rows in the Flight payload. */
  flightDigests: readonly string[];
  payload: string;
}>;

/** Renders an async Server Component that throws, through vinext's error handler, as one request. */
function renderServerComponentError(message: string, navigation: boolean): ServerRender {
  return JSON.parse(execFileSync(process.execPath, ['--conditions=react-server', '--input-type=module', '--eval', `
    import { createRequire } from 'node:module';
    const require = createRequire(${packageJson});
    const React = require('react');
    const { renderToReadableStream } = require('react-server-dom-webpack/server.edge');
    const { createAppRscOnErrorHandler } = await import(${vinext('server/app-rsc-error-handler.js')});
    const { createAppPageRscErrorTracker } = await import(${vinext('server/app-page-stream.js')});
    const reported = [];
    const request = new Request('https://wiki.test/zh/characters', ${navigation ? "{ headers: { RSC: '1' } }" : '{}'});
    const onError = createAppRscOnErrorHandler((error) => {
      reported.push(typeof error.digest === 'string' ? error.digest : null);
      error.digest = 'chosen-by-the-app';
    }, request, '/zh/characters', '/[locale]/characters');
    const tracker = createAppPageRscErrorTracker((error) => onError(error));
    async function Page() { await 0; throw new Error(${JSON.stringify(message)}); }
    const root = React.createElement('main', null,
      React.createElement(React.Suspense, { fallback: 'Loading' }, React.createElement(Page)));
    const payload = await new Response(renderToReadableStream(root, {}, { onError: tracker.onRenderError })).text();
    const flightDigests = [...payload.matchAll(/:E\\{"digest":"([^"]*)"/gu)].map((match) => match[1]);
    process.stdout.write(JSON.stringify({ reported, flightDigests, payload }));
  `], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'ignore'] })) as ServerRender;
}

type BrowserRender = Readonly<{
  /** What a route error boundary receives after an RSC navigation. */
  navigationError: Readonly<{ message: string; digest: string | null }>;
  /** What vinext's SSR handler returned for the error Fizz hit, and whether it reported it again. */
  ssr: Readonly<{ digest: string | null; reportedAgain: boolean }>;
  /** The digest the initial HTML carries for the browser to hydrate with. */
  htmlDigest: string | null;
}>;

/** Reads a Flight payload as the browser router and as the server's HTML render do. */
function readPayload(payload: string, capturedDigests: readonly string[]): BrowserRender {
  const payloadFile = join(workDirectory, `${capturedDigests.join('-')}.rsc`);
  writeFileSync(payloadFile, payload);
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '--eval', `
    import { createRequire } from 'node:module';
    import { readFileSync } from 'node:fs';
    const require = createRequire(${packageJson});
    const { createFromReadableStream } = require('react-server-dom-webpack/client.edge');
    const { renderToReadableStream } = require('react-dom/server.edge');
    const { createAppPageSsrErrorHandler } = await import(${vinext('server/app-page-stream.js')});
    const payload = readFileSync(${JSON.stringify(payloadFile)}, 'utf8');
    const options = { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } };
    const read = () => createFromReadableStream(new Response(payload).body, options);

    const page = (await read()).props.children.props.children;
    let navigationError;
    for (;;) {
      try { page._init(page._payload); break; } catch (thrown) {
        if (typeof thrown?.then === 'function') { await thrown.then(() => undefined, () => undefined); continue; }
        navigationError = thrown;
        break;
      }
    }

    const captured = new Set(${JSON.stringify(capturedDigests)});
    let reportedAgain = false;
    const onSsrError = createAppPageSsrErrorHandler(() => { reportedAgain = true; return 'reported-again'; }, (error) => captured.has(error?.digest));
    let ssrDigest = null;
    const html = await new Response(await renderToReadableStream(await read(), {
      onError(error) { ssrDigest = onSsrError(error) ?? null; return ssrDigest ?? undefined; },
    })).text();
    process.stdout.write(JSON.stringify({
      navigationError: { message: navigationError.message, digest: navigationError.digest ?? null },
      ssr: { digest: ssrDigest, reportedAgain },
      htmlDigest: /data-dgst="([^"]*)"/u.exec(html)?.[1] ?? null,
    }));
  `], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'ignore'] })) as BrowserRender;
}

type RouteBoundaryRender = Readonly<{
  /** The digest on the error vinext passed to `onRequestError`. */
  reported: string | null;
  /** What a route `error.tsx` receives as its `error` prop in the browser. */
  boundaryError: Readonly<{ message: string; digest: string | null }>;
}>;

/**
 * Renders the props vinext gives a route `error.tsx` when it renders the error
 * page itself, because the error stopped the HTML shell (a page or layout that
 * throws outside any Suspense boundary): the reported error, sanitized for the
 * client, passed as a plain `error` prop through Flight.
 */
function renderRouteBoundaryProps(message: string): RouteBoundaryRender {
  const payloadFile = join(workDirectory, 'route-boundary.rsc');
  const reported = JSON.parse(execFileSync(process.execPath, ['--conditions=react-server', '--input-type=module', '--eval', `
    import { createRequire } from 'node:module';
    import { writeFileSync } from 'node:fs';
    const require = createRequire(${packageJson});
    const { renderToReadableStream } = require('react-server-dom-webpack/server.edge');
    const { createAppRscOnErrorHandler } = await import(${vinext('server/app-rsc-error-handler.js')});
    const { sanitizeErrorForClient } = await import(${vinext('server/app-rsc-errors.js')});
    let reported = null;
    const request = new Request('https://wiki.test/zh/share');
    const onError = createAppRscOnErrorHandler((error) => {
      reported = typeof error.digest === 'string' ? error.digest : null;
    }, request, '/zh/share', '/[locale]/share');
    const error = new Error(${JSON.stringify(message)});
    onError(error);
    const props = { error: sanitizeErrorForClient(error, 'production') };
    writeFileSync(${JSON.stringify(payloadFile)}, await new Response(renderToReadableStream(props)).text());
    process.stdout.write(JSON.stringify(reported));
  `], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'ignore'] })) as string | null;
  const boundaryError = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '--eval', `
    import { createRequire } from 'node:module';
    import { readFileSync } from 'node:fs';
    const require = createRequire(${packageJson});
    const { createFromReadableStream } = require('react-server-dom-webpack/client.edge');
    const options = { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } };
    const { error } = await createFromReadableStream(new Response(readFileSync(${JSON.stringify(payloadFile)})).body, options);
    process.stdout.write(JSON.stringify({ message: error.message, digest: error.digest ?? null }));
  `], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'ignore'] })) as RouteBoundaryRender['boundaryError'];
  return { reported, boundaryError };
}

describe('vinext render digests of Server Component errors', () => {
  it.each([
    ['the initial HTML request', false],
    ['an RSC navigation', true],
  ])('gives onRequestError the digest the browser receives for %s', (_case, navigation) => {
    const server = renderServerComponentError('Character lookup failed', navigation);
    const [digest] = server.reported;

    expect(server.reported).toHaveLength(1);
    expect(readRenderDigest({ digest })).toBe(digest);
    // The app cannot choose the digest: a change made in onRequestError is not sent.
    expect(server.flightDigests).toEqual([digest]);
    expect(server.payload).not.toContain('Character lookup failed');

    const browser = readPayload(server.payload, server.flightDigests);
    expect(browser.navigationError.digest).toBe(digest);
    expect(browser.navigationError.message).not.toContain('Character lookup failed');
    expect(browser.ssr).toEqual({ digest, reportedAgain: false });
    expect(browser.htmlDigest).toBe(digest);
  });

  it('gives the same failure the same digest on every request', () => {
    const first = renderServerComponentError('Character lookup failed', false);
    const second = renderServerComponentError('Character lookup failed', true);
    const other = renderServerComponentError('Lore lookup failed', false);

    expect(second.reported).toEqual(first.reported);
    expect(other.reported).not.toEqual(first.reported);
  });

  it('drops the digest when vinext renders a route error page for an error that stopped the HTML shell', () => {
    const render = renderRouteBoundaryProps('Share lookup failed');

    expect(readRenderDigest({ digest: render.reported })).toBe(render.reported);
    // React's production Flight server sends an Error prop as a bare "$Z", so
    // the screen has no digest and falls back to a browser diagnostic ID.
    expect(render.boundaryError.digest).toBeNull();
    expect(render.boundaryError.message).not.toContain('Share lookup failed');
    expect(readRenderDigest(render.boundaryError)).toBeNull();
  });
});
