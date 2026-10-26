import { expect, test } from '@playwright/test';
import { formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildCharacterCreator, buildZodGlobalShim } from '../../tooling/build-character-creator';

let server: Server | undefined;
let outputDirectory: string | undefined;
let port: number;

test.beforeAll(async () => {
  outputDirectory = await mkdtemp(path.join(tmpdir(), 'daoyuan-opening-http-crypto-build-'));
  const built = await buildCharacterCreator({
    workshopOrigin: 'https://workshop.example', outputDirectory, includeDebug: false,
  });
  const runtime = await readFile(createRequire(import.meta.url).resolve('vue/dist/vue.runtime.global.prod.js'));
  const zodShim = await buildZodGlobalShim();
  // Only the host identity/event boundary is supplied. Vue, zod, the directory
  // client, draft codecs, storage and production bootstrap all remain real.
  const identity = {
    characterId: 0,
    characters: [{ name: `《道渊》v${formatCardCoreVersionLabel('5.3.0')}`, avatar: 'http-card.png', chat: 'http-opening',
      data: { name: `《道渊》v${formatCardCoreVersionLabel('5.3.0')}`, alternate_greetings: ['[重塑仙缘]'] } }],
    chat: [{ mes: '[重塑仙缘]', is_user: false, swipe_id: 0, variables: [{ stat_data: {} }] }],
    chatMetadata: {},
  };
  const host = `const context = ${JSON.stringify(identity)};
    context.getCurrentChatId = () => 'http-opening';
    context.eventSource = { on() {}, removeListener() {} };
    window.SillyTavern = { getContext: () => context };
    window.getCurrentMessageId = () => 0;`;
  const html = built.regex.replaceString.slice('```html\n'.length, -'\n```'.length)
    .replace('<head>', '<head><script src="/vue.js"></script><script src="/zod.js"></script><script src="/host.js"></script>');
  const creators = '<iframe title="First creator" src="/" width="1000" height="900"></iframe>'
    + '<iframe title="Second creator" src="/" width="1000" height="900"></iframe>';
  server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const url = new URL(request.url!, 'http://localhost');
    if (url.pathname === '/vue.js' || url.pathname === '/zod.js' || url.pathname === '/host.js') {
      response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      response.end(url.pathname === '/vue.js' ? runtime : url.pathname === '/zod.js' ? zodShim : host);
    } else if (url.pathname === '/shared-host' || url.pathname === '/creator-container') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      const content = url.searchParams.get('layout') === 'nested'
        ? '<iframe title="Creator container" src="/creator-container" width="1050" height="1850"></iframe>'
        : creators;
      response.end(`<!doctype html><html lang="en"><head>${url.pathname === '/shared-host' ? '<script src="/host.js"></script>' : ''}</head><body>${content}</body></html>`);
    } else if (url.pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(html);
    } else {
      response.writeHead(204).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP listener.');
  port = address.port;
});

test.afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  if (outputDirectory) await rm(outputDirectory, { recursive: true, force: true });
});

for (const hostname of ['127.0.0.1', 'tavern-review.invalid']) {
  test(`production creator saves and restores a draft on HTTP ${hostname}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`http://${hostname}:${port}/`);
    const capabilities = await page.evaluate(() => ({
      secureContext: isSecureContext,
      randomUUID: typeof crypto.randomUUID,
      subtle: typeof crypto.subtle,
      getRandomValues: typeof crypto.getRandomValues,
    }));
    const loopback = hostname === '127.0.0.1';
    expect(capabilities).toEqual({
      secureContext: loopback,
      randomUUID: loopback ? 'function' : 'undefined',
      subtle: loopback ? 'object' : 'undefined',
      getRandomValues: 'function',
    });
    if (!loopback) await page.setViewportSize({ width: 360, height: 800 });
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(name).toBeEditable();
    await name.fill('青禾');
    await page.getByRole('button', { name: 'Save and import', exact: true }).first().click();
    await page.getByRole('button', { name: 'Save local draft', exact: true }).click();
    await page.reload();
    await expect(name).toHaveValue('青禾');
    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    }));
    expect(width.content).toBeLessThanOrEqual(width.viewport + 1);
    await page.screenshot({ path: info.outputPath('restored-draft.png'), fullPage: true });
    await info.attach('browser-capabilities', { body: JSON.stringify(capabilities), contentType: 'application/json' });
    expect(errors).toEqual([]);
  });
}

for (const layout of ['sibling', 'nested']) {
  test(`production creators recover after shared-owner storage changes in ${layout} frames`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/shared-host?layout=${layout}`);
    const container = layout === 'nested' ? page.frameLocator('iframe[title="Creator container"]') : page;
    const first = container.frameLocator('iframe[title="First creator"]');
    const second = container.frameLocator('iframe[title="Second creator"]');
    const firstName = first.getByRole('textbox', { name: 'Name', exact: true });
    const secondName = second.getByRole('textbox', { name: 'Name', exact: true });
    const firstReload = first.getByRole('button', { name: 'Reload draft', exact: true });
    const secondReload = second.getByRole('button', { name: 'Reload draft', exact: true });
    await expect(firstName).toBeEditable();
    await expect(secondName).toBeEditable();

    await firstName.fill('First saved name');
    await first.getByRole('button', { name: 'Save and import', exact: true }).first().click();
    await first.getByRole('button', { name: 'Save local draft', exact: true }).click();
    await first.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(secondReload).toBeVisible();
    await expect(secondName).toHaveValue('');
    await expect(firstReload).toHaveCount(0);
    await secondReload.click();
    await expect(secondName).toHaveValue('First saved name');
    await expect(secondReload).toHaveCount(0);

    await secondName.fill('Second saved name');
    await second.getByRole('button', { name: 'Save and import', exact: true }).first().click();
    await second.getByRole('button', { name: 'Save local draft', exact: true }).click();
    await second.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(firstReload).toBeVisible();
    await expect(firstName).toHaveValue('First saved name');
    await expect(secondReload).toHaveCount(0);
    await firstReload.click();
    await expect(firstName).toHaveValue('Second saved name');
    await expect(firstReload).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
