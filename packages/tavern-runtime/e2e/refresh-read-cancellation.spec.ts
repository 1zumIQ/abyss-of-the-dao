import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';
import type { startRefreshReadHost } from './fixtures/refresh-read-host';

type FixtureWindow = Window & {
  RefreshReadHost: { startRefreshReadHost: typeof startRefreshReadHost };
  fixture: ReturnType<typeof startRefreshReadHost>;
};

let javascript: string;
test.beforeAll(async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('./fixtures/refresh-read-host.ts', import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'iife',
    globalName: 'RefreshReadHost', target: 'es2022', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  javascript = bundle.outputFiles[0]!.text;
});

test('shares same-chat refreshes and releases superseded HTTP bodies before they can starve a foreground read', async ({ page }) => {
  const body = Buffer.from(JSON.stringify({ entries: {
    0: {
      uid: 0, comment: 'Transport fixture', content: 'x'.repeat(2 * 1024 * 1024),
      key: [], keysecondary: [], constant: false, selective: true, selectiveLogic: 0,
      position: 0, depth: 4, order: 100, probability: 100, useProbability: true, disable: false,
    },
  } }));
  const transfers: { sent: number; closed: boolean; encoding: string | undefined }[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/api/worldinfo/get') {
      const transfer = { sent: 0, closed: false, encoding: request.headers['accept-encoding'] };
      transfers.push(transfer);
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
      // A finite, continuously progressing download. No lost response or unresolved host promise.
      const timer = setInterval(() => {
        const chunk = body.subarray(transfer.sent, transfer.sent + 16 * 1024);
        transfer.sent += chunk.length;
        response.write(chunk);
        if (transfer.sent === body.length) {
          clearInterval(timer);
          response.end();
        }
      }, 25);
      response.on('close', () => {
        clearInterval(timer);
        transfer.closed = true;
      });
    } else if (request.url === '/fixture.js') {
      response.writeHead(200, { 'content-type': 'text/javascript' });
      response.end(javascript);
    } else {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<!doctype html><div id="chat"></div><script src="/fixture.js"></script>');
    }
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected loopback fixture address');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`);
    const initialResponse = page.waitForResponse(response => response.url().endsWith('/api/worldinfo/get'));
    await page.evaluate(() => {
      const target = window as unknown as FixtureWindow;
      target.fixture = target.RefreshReadHost.startRefreshReadHost();
    });
    await initialResponse;

    // Saves of the same book during the read share it: no request is added or replaced.
    for (let index = 0; index < 8; index += 1) {
      await page.evaluate(() => (window as unknown as FixtureWindow).fixture.refresh());
    }
    expect(transfers).toHaveLength(1);
    expect(transfers[0]!.closed).toBe(false);

    for (let index = 0; index < 8; index += 1) {
      const previous = transfers.at(-1)!;
      const nextResponse = page.waitForResponse(response => response.url().endsWith('/api/worldinfo/get'));
      await page.evaluate(() => (window as unknown as FixtureWindow).fixture.changeChat());
      await nextResponse;
      // Observe the actual socket closing with an incomplete body, not a mocked close() call.
      await expect.poll(() => previous.closed).toBe(true);
      expect(previous.sent).toBeLessThan(body.length);
    }

    const [scan, entries] = await page.evaluate(async () => {
      const { fixture } = window as unknown as FixtureWindow;
      return Promise.all([fixture.capture(), fixture.entries()]);
    });
    expect(scan).toEqual({
      characterId: 'transport.png', worldbookNames: ['DaoYuan Workshop · Transport fixture'],
    });
    expect(entries.data.entries).toEqual([]);
    // Check the actual wire negotiation for both refreshes and foreground captures.
    expect(new Set(transfers.map(transfer => transfer.encoding))).toEqual(new Set(['identity']));

    const pendingResponse = page.waitForResponse(response => response.url().endsWith('/api/worldinfo/get'));
    await page.evaluate(() => (window as unknown as FixtureWindow).fixture.changeChat());
    await pendingResponse;
    await page.evaluate(() => (window as unknown as FixtureWindow).fixture.uninstall());
    await expect.poll(() => transfers.at(-1)?.closed).toBe(true);
    expect(transfers.at(-1)!.sent).toBeLessThan(body.length);
  } finally {
    await page.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
