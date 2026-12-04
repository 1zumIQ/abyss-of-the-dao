import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, test } from '@playwright/test';
import type { openFrameStartupHost } from './fixtures/frame-startup-host';

type HostWindow = Window & {
  FrameStartupHost: { openFrameStartupHost: typeof openFrameStartupHost };
};
type FrameWindow = Window & {
  WorkshopTavernBridge: {
    getBrowserWorkshopTavernBridgeClient(reportingAvailable: boolean): { connect(): () => void };
  };
  offers: number;
};

const workshopOrigin = 'https://workshop.test';
let host: string;
let bridge: string;
test.beforeAll(async () => {
  const bundle = async (entry: URL, globalName: string) => (await build({
    entryPoints: [fileURLToPath(entry)],
    bundle: true, write: false, platform: 'browser', format: 'iife',
    globalName, target: 'es2022', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })).outputFiles[0]!.text;
  [host, bridge] = await Promise.all([
    bundle(new URL('./fixtures/frame-startup-host.ts', import.meta.url), 'FrameStartupHost'),
    // Workshop's own frame bridge: both sides of discovery are the shipped code.
    bundle(new URL('../../previewer/src/workshop/client/tavern-bridge.ts', import.meta.url), 'WorkshopTavernBridge'),
  ]);
});

function frameDocument(body: string): string {
  return `<!doctype html><html><head><script src="/bridge.js"></script></head><body>${body}</body></html>`;
}

test('connects a same-origin document that replaced the frame document requesting before load', async ({ page }) => {
  await page.route('https://tavern.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/host.js') return route.fulfill({ contentType: 'text/javascript', body: host });
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><main id="chat"></main><script src="/host.js"></script>' });
    }
    return route.fulfill({ status: 404 });
  });
  let requestFinalDocument!: () => void;
  const finalDocumentRequested = new Promise<void>((resolve) => { requestFinalDocument = resolve; });
  await page.route(`${workshopOrigin}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/bridge.js') return route.fulfill({ contentType: 'text/javascript', body: bridge });
    if (path === '/workshop/configurations') {
      // The image keeps this document loading, so its bridge requests a
      // connection before iframe load and it is replaced before it loads.
      return route.fulfill({ contentType: 'text/html', body: frameDocument(`
        <img alt="" src="/held.png">
        <script>
          WorkshopTavernBridge.getBrowserWorkshopTavernBridgeClient(false).connect();
          location.replace('/workshop/replacement');
        </script>`) });
    }
    if (path === '/held.png') {
      await finalDocumentRequested;
      return route.abort();
    }
    if (path === '/workshop/replacement') {
      requestFinalDocument();
      // A hydrating page listens only after load; count what reaches it first.
      return route.fulfill({ contentType: 'text/html', body: frameDocument(`
        <script>
          window.offers = 0;
          addEventListener('message', (event) => {
            if (event.data?.data?.type === 'ready') window.offers += 1;
          });
        </script>`) });
    }
    return route.fulfill({ status: 404 });
  });

  await page.goto('https://tavern.test/');
  await page.evaluate((origin) => {
    (window as unknown as HostWindow).FrameStartupHost.openFrameStartupHost(origin);
  }, workshopOrigin);
  const replacementUrl = `${workshopOrigin}/workshop/replacement`;
  await expect.poll(() => page.frame({ url: replacementUrl }) !== null).toBe(true);
  const replacement = page.frame({ url: replacementUrl })!;
  // The offer made at load reached the replacement before its bridge listened.
  await expect.poll(() => replacement.evaluate(() => (window as unknown as FrameWindow).offers)).toBe(1);

  await replacement.evaluate(() => {
    (window as unknown as FrameWindow).WorkshopTavernBridge.getBrowserWorkshopTavernBridgeClient(false).connect();
  });
  await expect(page.getByTitle('DaoYuan Workshop')).toBeVisible();
});
