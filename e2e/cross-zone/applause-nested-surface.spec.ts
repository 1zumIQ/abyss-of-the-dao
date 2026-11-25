import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import path from 'node:path';
import { openHostDocument } from '../fixtures/host-document';

const BUNDLE_PATH = '/__e2e__/daoyuan-applause.js';

test('local-mode status frames share a Tavern-owned full-viewport applause surface', async ({
  baseURL,
  page,
}) => {
  if (!baseURL) throw new Error('Expected a Playwright baseURL.');
  const bundleUrl = new URL(BUNDLE_PATH, baseURL).href;
  const bundle = await buildApplauseBundle();

  await page.route(`**${BUNDLE_PATH}*`, async (route) => {
    await route.fulfill({
      body: bundle,
      contentType: 'text/javascript; charset=utf-8',
      status: 200,
    });
  });
  await page.route('**/embed/applause*', async (route) => {
    await route.fulfill({
      body: fakeApplauseEmbed(),
      contentType: 'text/html; charset=utf-8',
      status: 200,
    });
  });

  await openHostDocument(page, `
    <!doctype html>
    <style>
      html { color-scheme: dark; background: rgb(24, 24, 24); }
      html, body { margin: 0; }
      #SillyTavernTheme { display: none; }
      #chat { min-height: 100dvh; }
      .status-frame { border: 0.125rem solid transparent; margin: 3rem 0 0 2rem; }
    </style>
    <div id="SillyTavernTheme"></div>
    <main id="chat">
      <iframe class="status-frame" id="status-a"></iframe>
      <iframe class="status-frame" id="status-b"></iframe>
    </main>
  `);

  await installStatusFrame(page, '#status-a', bundleUrl, baseURL, 2);
  await installStatusFrame(page, '#status-b', bundleUrl, baseURL, 3);

  const firstFrame = page.frameLocator('#status-a');
  const secondFrame = page.frameLocator('#status-b');
  const firstApplause = firstFrame.locator('daoyuan-applause');
  await expect(firstApplause).toHaveAttribute('data-state', 'ready');
  await expect(secondFrame.locator('daoyuan-applause')).toHaveAttribute('data-state', 'ready');

  await expect(page.locator('[data-daoyuan-applause-runtime]')).toHaveCount(1);
  await expect(firstFrame.locator('[data-daoyuan-applause-runtime]')).toHaveCount(0);
  await expect(secondFrame.locator('[data-daoyuan-applause-runtime]')).toHaveCount(0);

  await firstApplause.click();

  await expect(firstApplause).toHaveAttribute('data-surface', 'feedback');
  await expect.poll(async () => firstFrame.locator('body').evaluate(() => (
    (window as Window & { __applauseActions?: unknown[] }).__applauseActions?.length ?? 0
  ))).toBe(1);

  const surface = await page.locator('[data-daoyuan-applause-runtime]').evaluate((host) => {
    const frame = host.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    const rect = host.getBoundingClientRect();
    return {
      height: rect.height,
      hostBackground: getComputedStyle(host).backgroundColor,
      iframeBackground: frame ? getComputedStyle(frame).backgroundColor : null,
      iframeColorScheme: frame ? getComputedStyle(frame).colorScheme : null,
      iframeParentIsHost: frame?.parentNode === host.shadowRoot,
      ownerIsTavern: host.ownerDocument === document,
      validSource: frame?.contentDocument?.documentElement.dataset.validSource,
      width: rect.width,
    };
  });
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Expected a viewport.');

  expect(surface.hostBackground).toBe('rgba(0, 0, 0, 0)');
  expect(surface.iframeBackground).toBe('rgba(0, 0, 0, 0)');
  expect(surface.iframeColorScheme).toBe('normal');
  expect(surface.ownerIsTavern).toBe(true);
  expect(surface.iframeParentIsHost).toBe(true);
  expect(surface.validSource).toBe('true');
  expect(surface.width).toBeCloseTo(viewport.width, 0);
  expect(surface.height).toBeCloseTo(viewport.height, 0);

  const surfaceFrame = page.getByTitle('DaoYuan applause', { exact: true });
  await page.locator('#status-a').evaluate((frame) => frame.remove());
  await secondFrame.locator('daoyuan-applause').click();
  await expect.poll(() => secondFrame.locator('body').evaluate(() => (
    (window as Window & { __applauseActions?: unknown[] }).__applauseActions?.length ?? 0
  ))).toBe(1);
  await page.locator('#status-b').evaluate((frame) => frame.remove());
  await expect(surfaceFrame).toHaveCount(0);

  await page.locator('#chat').evaluate((chat) => chat.insertAdjacentHTML('beforeend', '<iframe id="status-c"></iframe>'));
  await installStatusFrame(page, '#status-c', bundleUrl, baseURL, 2);
  const remounted = page.frameLocator('#status-c');
  await remounted.locator('daoyuan-applause').click();
  await expect.poll(() => remounted.locator('body').evaluate(() => (
    (window as Window & { __applauseActions?: unknown[] }).__applauseActions?.length ?? 0
  ))).toBe(1);
});

async function buildApplauseBundle(): Promise<string> {
  const root = path.resolve(import.meta.dirname, '../..');
  const result = await build({
    absWorkingDir: root,
    bundle: true,
    entryPoints: [path.join(root, 'apps/scripts/src/entrypoints/applause-widget.ts')],
    format: 'esm',
    minify: false,
    sourcemap: false,
    target: 'es2022',
    write: false,
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error('Failed to build the applause browser fixture.');
  return output.text;
}

async function installStatusFrame(
  page: Page,
  selector: string,
  bundleUrl: string,
  appOrigin: string,
  characterId: number,
): Promise<void> {
  await page.locator(selector).evaluate((frame, config) => {
    (frame as HTMLIFrameElement).srcdoc = `
      <!doctype html>
      <style>body { margin: 0; padding: 1rem; } daoyuan-applause { display: inline-grid; }</style>
      <script>
        window.__applauseActions = [];
        addEventListener('daoyuan-applause-action', (event) => {
          window.__applauseActions.push(event.detail);
        });
      <\/script>
      <script
        type="module"
        src="${config.bundleUrl}"
        data-app-origin="${config.appOrigin}"
        data-daoyuan-applause
        data-local-mode
      ><\/script>
      <daoyuan-applause character-id="${config.characterId}">Applaud</daoyuan-applause>
    `;
  }, { appOrigin, bundleUrl, characterId });
}

function fakeApplauseEmbed(): string {
  return `
    <!doctype html>
    <script>
      const channelId = new URLSearchParams(location.hash.slice(1)).get('channel');
      const envelope = (type, extra = {}) => ({
        schemaVersion: 3,
        data: { channelId, source: 'daoyuan-applause-embed', type, ...extra },
      });
      addEventListener('message', (event) => {
        const message = event.data?.schemaVersion === 3 ? event.data.data : null;
        if (message?.source !== 'daoyuan-applause-host' || message?.type !== 'gesture') return;
        document.documentElement.dataset.validSource = String(event.source === parent);
        if (event.source !== parent) return;
        const owner = { ownerId: message.ownerId, revision: message.revision };
        if (message.payload?.intent?.kind !== 'pointer-end') return;
        parent.postMessage(envelope('state', {
          ...owner,
          payload: { busy: false, disabled: false, holdState: 'complete' },
        }), location.origin);
        parent.postMessage(envelope('action', {
          ...owner,
          payload: { continuous: false, count: 1 },
        }), location.origin);
        parent.postMessage(envelope('surface', {
          ...owner,
          payload: { surface: 'feedback' },
        }), location.origin);
      });
      parent.postMessage(envelope('ready'), location.origin);
    <\/script>
  `;
}
