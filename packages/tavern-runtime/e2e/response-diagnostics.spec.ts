import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { parseEnvelope, type ErrorEvent } from '@sentry/core';
import { build } from 'esbuild';
import type { startRefreshReadHost } from './fixtures/refresh-read-host';

const workshopOrigin = 'https://workshop.test';
const dsn = 'https://public@sentry.test/42';
const privateContent = 'private-response-sentinel';
type HostWindow = Window & { Tavern: { startRefreshReadHost: typeof startRefreshReadHost } };
type FrameWindow = Window & {
  fixture: { status(): string; apply(): Promise<string>; sendCurrentFailure(): Promise<void> };
};

let host: string;
let frame: string;
test.beforeAll(async () => {
  const bundle = async (entry: string, globalName: string) => (await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'iife',
    globalName, target: 'es2022', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.__VINEXT_BUILD_ID': '"diagnostics-fixture"' },
    // An empty test catalog allows a prepared apply without a live Registry.
    plugins: [{
      name: 'empty-catalog',
      setup(builder) {
        builder.onLoad({ filter: /\/runtime\/artifact-verifier\.ts$/ }, () => ({
          resolveDir: fileURLToPath(new URL('.', import.meta.url)),
          contents: `
            import { succeed } from 'effect/Effect';
            export const createWorkshopTransportArtifactVerifier = () => ({
              verify: ({ plan }) => succeed({
                registry: { identity: plan.registry, validFromEpochMilliseconds: 0,
                  expiresAtEpochMilliseconds: 4102444800000, releases: [] },
                materials: [],
              }),
            });`,
        }));
      },
    }],
  })).outputFiles[0]!.text;
  [host, frame] = await Promise.all([
    bundle('./fixtures/refresh-read-host.ts', 'Tavern'),
    bundle('../../../apps/workshop/tooling/testing/e2e/tavern-response-diagnostics.ts', 'Workshop'),
  ]);
});

for (const { scenario, consent, expected } of [
  { scenario: 'empty stream', consent: true, expected: {
    failure: 'empty-body', bodyKind: 'stream', reader: 'stream', chars: 0, receivedBytes: 0,
  } },
  { scenario: 'empty wrapper', consent: false, expected: {
    failure: 'empty-body', bodyKind: 'null', reader: 'text', ownJson: true, ownText: true, chars: 0,
  } },
  { scenario: 'markup', consent: false, expected: {
    failure: 'markup', bodyKind: 'null', reader: 'text', ownJson: true, ownText: true, first: 'angle',
  } },
  { scenario: 'rejected json reader', consent: true, expected: {
    failure: 'reader-rejected', bodyKind: 'null', reader: 'json', ownJson: true, readerError: 'SyntaxError',
  } },
] as const) {
  test(`reports apply preflight ${scenario} with consent ${consent ? 'before' : 'after'} failure`, async ({ page }) => {
    const events: ErrorEvent[] = [];
    const writes: string[] = [];
    await page.route('https://sentry.test/**', async (route) => {
      const bytes = route.request().postDataBuffer();
      if (bytes) {
        for (const [header, payload] of parseEnvelope(bytes)[1]) {
          if (header.type === 'event') events.push(payload as ErrorEvent);
        }
      }
      await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} });
    });
    await page.route('https://tavern.test/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/host.js') return route.fulfill({ contentType: 'text/javascript', body: host });
      if (path === '/') return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><main id="chat"></main><script src="/host.js"></script>' });
      if (path === '/api/characters/get') return route.fulfill({ json: {
        data: { extensions: { world: 'DaoYuan Workshop · Transport fixture', regex_scripts: [] } },
      } });
      if (path === '/api/worldinfo/get') return route.fulfill({ json: { entries: {} } });
      if (path.startsWith('/api/')) writes.push(path);
      return route.fulfill({ status: 404 });
    });
    await page.route(`${workshopOrigin}/**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/frame.js') return route.fulfill({ contentType: 'text/javascript', body: frame });
      return route.fulfill({ contentType: 'text/html', body:
        `<!doctype html><script src="/frame.js"></script><script>window.fixture = Workshop.connect('${dsn}', ${consent});</script>` });
    });
    await page.goto('https://tavern.test/');
    await page.evaluate(({ workshopOrigin, dsn, privateContent, scenario }) => {
      const nativeFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        if (input !== '/api/settings/get') return nativeFetch(input, init);
        const headers = { 'content-type': 'application/json' };
        if (scenario === 'empty stream') return new Response('', { headers });
        const response = new Response(null, { headers });
        if (scenario === 'rejected json reader') {
          return Object.assign(response, { json: async () => { throw new SyntaxError(privateContent); } });
        }
        const text = scenario === 'markup' ? `<html>${privateContent}</html>` : '';
        return Object.assign(response, {
          text: async () => text, json: async () => JSON.parse(text) as unknown,
        });
      };
      (window as unknown as HostWindow).Tavern.startRefreshReadHost(workshopOrigin, dsn).open();
    }, { workshopOrigin, dsn, privateContent, scenario });
    const workshop = await (await page.waitForSelector('iframe')).contentFrame();
    if (!workshop) throw new Error('Workshop frame missing');
    await expect.poll(() => workshop.evaluate(() => (window as unknown as FrameWindow).fixture?.status())).toBe('ready');
    expect(await workshop.evaluate(() => (window as unknown as FrameWindow).fixture.apply())).toBe('not-modified');
    if (!consent) {
      expect(events).toHaveLength(0);
      await workshop.evaluate(() => (window as unknown as FrameWindow).fixture.sendCurrentFailure());
    }
    await expect.poll(() => events.length).toBe(consent ? 2 : 1);
    expect(writes).toEqual([]);
    expect(JSON.stringify(events)).not.toContain(privateContent);
    const request = {
      method: 'POST', pathname: '/api/settings/get', elapsedMs: expect.any(Number),
      response: { status: 200, contentType: 'application/json', ...expected },
    };
    const actionId = events[0]?.tags?.['workshop.action_id'];
    expect(actionId).toEqual(expect.any(String));
    for (const event of events) {
      expect(event.tags).toMatchObject({
        'workshop.action_id': actionId, 'workshop.reason': 'host-json-invalid',
        'workshop.classification': expected.failure, 'workshop.stage': 'apply-preflight', 'workshop.field': 'worldbook-bindings',
        'daoyuan.outcome': 'not_submitted',
      });
    }
    const pageEvent = events.find(event => event.contexts?.WorkshopTavernBridgeActionError);
    expect(pageEvent?.contexts?.WorkshopTavernBridgeActionError).toMatchObject({ evidence: { hostRequest: request } });
    if (consent) {
      const hostEvent = events.find(event => event.contexts?.host_evidence);
      expect(hostEvent?.contexts?.host_evidence).toMatchObject({ request });
      expect(hostEvent?.contexts?.diagnostics).not.toHaveProperty('hostRequest');
    }
  });
}
