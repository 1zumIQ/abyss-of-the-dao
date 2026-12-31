import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import * as z from 'zod';

import { CLOUDFLARE_PREVIEW_ORIGIN } from './fixture-contract';

type StartupHostCopy = Readonly<{ reload: string; startupFailed: string }>;
type TavernWindow = Window & {
  FrameStartupHost: { openFrameStartupHost(workshopOrigin: string): StartupHostCopy };
};

const viteManifestSchema = z.record(z.string(), z.looseObject({
  file: z.string(),
  name: z.string().optional(),
}));

let tavern: Server;
let tavernOrigin: string;
let bridgeChunkPathname: string;
test.beforeAll(async () => {
  // The real Tavern host runtime, with only Tavern's owner bridge as a fixture.
  const hostScript = (await build({
    entryPoints: [fileURLToPath(new URL(
      '../../../../../../packages/tavern-runtime/e2e/fixtures/frame-startup-host.ts',
      import.meta.url,
    ))],
    bundle: true, write: false, platform: 'browser', format: 'iife',
    globalName: 'FrameStartupHost', target: 'es2022', loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })).outputFiles[0]!.text;
  const manifest = viteManifestSchema.parse(JSON.parse(await readFile(
    new URL('../../../../dist/client/.vite/manifest.json', import.meta.url),
    'utf8',
  )) as unknown);
  const bridgeChunks = Object.entries(manifest).filter(([source, chunk]) => (
    source.endsWith('/workshop/client/tavern-bridge.ts') || chunk.name === 'tavern-bridge'
  ));
  expect(bridgeChunks).toHaveLength(1);
  bridgeChunkPathname = `/${bridgeChunks[0]![1].file}`;

  // A served loopback site, so Local Network Access lets it frame Workshop.
  // `localhost` keeps Tavern on another site than Workshop, as in production.
  tavern = createServer((request, response) => {
    const script = request.url === '/host.js';
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-type': script ? 'text/javascript' : 'text/html',
    });
    response.end(script
      ? hostScript
      : '<!doctype html><html lang="en"><main id="chat"></main><script src="/host.js"></script></html>');
  });
  await new Promise<void>((resolve) => { tavern.listen(0, '127.0.0.1', resolve); });
  tavernOrigin = `http://localhost:${(tavern.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => { tavern?.close(() => resolve()); });
});

async function openWorkshopFromTavern(page: Page): Promise<StartupHostCopy> {
  await page.goto(`${tavernOrigin}/`);
  return page.evaluate(
    (workshopOrigin) => (window as unknown as TavernWindow).FrameStartupHost.openFrameStartupHost(workshopOrigin),
    CLOUDFLARE_PREVIEW_ORIGIN,
  );
}

test('the built configuration page completes its Tavern handshake', async ({ page }) => {
  await openWorkshopFromTavern(page);
  await expect(page.getByTitle('DaoYuan Workshop')).toBeVisible();
});

test('a built configuration page without its bridge chunk offers Tavern a reload', async ({ page }) => {
  const blocked: string[] = [];
  await page.route((url) => (
    url.origin === CLOUDFLARE_PREVIEW_ORIGIN && url.pathname === bridgeChunkPathname
  ), (route) => {
    blocked.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  const frameDocument = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/workshop/configurations'
  ));
  const copy = await openWorkshopFromTavern(page);
  expect((await frameDocument).status()).toBe(200);

  const dialog = page.getByRole('dialog');
  // Well within the host's 20-second startup deadline.
  await expect(dialog.getByRole('status')).toHaveText(copy.startupFailed);
  await expect(dialog).toContainText('frame-startup-failed');
  await expect(dialog).toContainText('bridge-unavailable');
  await expect(dialog.getByRole('button', { name: copy.reload })).toBeVisible();
  expect(blocked.length).toBeGreaterThan(0);
});
