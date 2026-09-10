import { expect, test, type Locator, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { installWorkshopBootstrap, type TavernFixture } from '../fixtures/workshop-tavern';

let origin: string;
let server: ReturnType<typeof createServer>;
const assets = new Map<string, string>();
const root = fileURLToPath(new URL('../../', import.meta.url));
type Insets = { top: number; right: number; bottom: number; left: number };
const portrait = { width: 390, height: 844 };
const safeArea: Insets = { top: 47, right: 0, bottom: 34, left: 0 };

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    let body = assets.get(url.pathname);
    let contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
    if (url.pathname === '/host') {
      contentType = 'text/html';
      body = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Tavern viewport fixture</title><style>body{margin:0}</style>
        <main id="chat">Tavern chat</main><textarea id="character_json_data" hidden></textarea>
        <button type="button">道渊工坊</button>`;
    } else if (url.pathname === '/workshop/configurations') {
      contentType = 'text/html';
      body = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="/client.css"><style>body{margin:0}*{box-sizing:border-box}</style>
        <div id="root"></div><script type="module" src="/client.js"></script>`;
    }
    response.writeHead(body === undefined ? 404 : 200, {
      'Content-Type': `${contentType}; charset=utf-8`, 'Cache-Control': 'no-store',
    });
    response.end(body ?? 'not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
      },
    });
    assets.set(entry === 'bootstrap' ? '/daoyuan-workshop.js' : '/daoyuan-workshop-controller.js',
      result.outputFiles[0]!.text);
  }
  const client = await build({
    absWorkingDir: `${root}apps/workshop`,
    entryPoints: ['tooling/e2e/workshop-viewport-fixture.tsx'],
    bundle: true, format: 'esm', target: 'es2022', write: false, outfile: '/tmp/client.js',
    tsconfig: 'tsconfig.json',
  });
  for (const output of client.outputFiles) assets.set(`/${output.path.split('/').at(-1)}`, output.text);
  // Reuse the app's mobile breakpoint and content offsets without importing
  // its full global stylesheet or registering a test-only runtime entry.
  assets.set('/client.css', `${assets.get('/client.css')}
${await readFile(
    `${root}apps/workshop/src/modules/shell/ui/shell.css`, 'utf8',
  )}`);

});

test.afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
});

async function setInsets(page: Page, insets: Insets) {
  await page.evaluate((values) => {
    for (const [edge, value] of Object.entries(values)) {
      document.documentElement.style.setProperty(`--tt-inset-${edge}`, `${value}px`);
    }
    document.documentElement.style.setProperty('--tt-viewport-bottom-inset', `${values.bottom}px`);
  }, insets);
}

async function openWorkshop(page: Page, insets?: Insets) {
  // Recovery diagnostics may probe remote badges; this fixture stays local.
  await page.route((url) => url.origin !== origin, (route) => route.abort());
  await page.goto(`${origin}/host`);
  if (insets) {
    await setInsets(page, insets);
    // Host-owned safe-area rectangle, matching TauriTavern's geometry firewall.
    // Keep this boundary fixture independent of the ignored third-party checkout.
    await page.addStyleTag({ content: `
      body > div:has(> [role="dialog"]) {
        top: var(--tt-inset-top) !important;
        right: var(--tt-inset-right) !important;
        bottom: var(--tt-viewport-bottom-inset) !important;
        left: var(--tt-inset-left) !important;
        width: auto !important; height: auto !important;
        min-width: 0 !important; min-height: 0 !important;
      }
    ` });
  }
  await installWorkshopBootstrap(page, `${origin}/daoyuan-workshop.js`);
  await page.evaluate(() => {
    document.querySelector('button')!.addEventListener('click', () => {
      (Reflect.get(window, '__workshopTavernFixture') as TavernFixture).emitButtonClicked('道渊工坊');
    });
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '道渊工坊' })).toBeVisible();
}

async function expectContained(page: Page, target: Locator, insets: Insets) {
  await expect.poll(async () => {
    const box = await target.boundingBox();
    const viewport = page.viewportSize()!;
    if (!box) return false;
    return box.width > 0 && box.height > 0
      && box.x >= insets.left - 1 && box.y >= insets.top - 1
      && box.x + box.width <= viewport.width - insets.right + 1
      && box.y + box.height <= viewport.height - insets.bottom + 1;
  }, { message: 'The rendered surface must fit within the host available viewport' }).toBe(true);
}

async function expectNavigation(page: Page, insets: Insets) {
  const frame = page.getByTitle('道渊工坊', { exact: true });
  const client = frame.contentFrame();
  await expect(client.getByRole('status')).toHaveText('已连接酒馆');
  await expectContained(page, frame, insets);
  const navigation = client.getByRole('navigation');
  const library = navigation.getByRole('link', { name: '资料', exact: true });
  await expectContained(page, library, insets);
  await library.click();
  await expect(client.getByText('当前栏目：资料')).toBeVisible();
  await navigation.getByRole('link', { name: '配置', exact: true }).click();
  await expect(client.getByText('当前栏目：配置')).toBeVisible();
}

test('Tauri safe-area portrait, landscape and reduced height keep iframe navigation reachable', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize(portrait);
  await openWorkshop(page, safeArea);
  await expectNavigation(page, safeArea);
  await page.screenshot({ path: testInfo.outputPath('portrait.png') });

  const landscape = { top: 0, right: 47, bottom: 21, left: 47 };
  await page.setViewportSize({ width: 844, height: 390 });
  await setInsets(page, landscape);
  await expectNavigation(page, landscape);
  await page.screenshot({ path: testInfo.outputPath('landscape.png') });

  await page.setViewportSize(portrait);
  const reduced = { ...safeArea, bottom: 420 };
  await setInsets(page, reduced);
  await expectNavigation(page, reduced);
  await setInsets(page, safeArea);
  await expectNavigation(page, safeArea);
  await page.getByTitle('道渊工坊', { exact: true }).contentFrame()
    .getByRole('button', { name: '返回酒馆' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

for (const [name, viewport] of [['mobile', portrait], ['desktop', { width: 1440, height: 900 }]] as const) {
  test(`ordinary Tavern ${name} keeps iframe and navigation visible`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    await openWorkshop(page);
    await expectNavigation(page, { top: 0, right: 0, bottom: 0, left: 0 });
    expect(errors).toEqual([]);
  });
}

test('Tauri recovery controls remain reachable with very little available height', async ({ page }) => {
  await page.setViewportSize(portrait);
  await page.route('**/client.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await openWorkshop(page, safeArea);
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible({ timeout: 22_000 });
  const reduced = { ...safeArea, bottom: 640 };
  await setInsets(page, reduced);
  const reload = page.getByRole('button', { name: '重新加载', exact: true });
  await reload.scrollIntoViewIfNeeded();
  await expectContained(page, reload, reduced);
  const reloading = page.waitForRequest((request) => new URL(request.url()).pathname === '/workshop/configurations');
  await reload.click();
  await reloading;
  const close = page.getByRole('button', { name: '关闭', exact: true });
  await close.scrollIntoViewIfNeeded();
  await expectContained(page, close, reduced);
  await close.click();
  await expect(page.getByRole('dialog')).toBeHidden();
});
