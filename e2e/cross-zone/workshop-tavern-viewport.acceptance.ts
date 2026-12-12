import { expect, test, type Locator, type Page } from '@playwright/test';
import { installWorkshopBootstrap, type TavernFixture } from '../fixtures/workshop-tavern';
import { startWorkshopViewportServer, type WorkshopViewportServer } from '../fixtures/workshop-viewport-server';
import { tauriLayoutContractStyles } from '../fixtures/tavern-layout-contract';

let server: WorkshopViewportServer;
type Insets = { top: number; right: number; bottom: number; left: number };
const portrait = { width: 390, height: 844 };
const zero: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const systemInsets: Insets = { top: 47, right: 0, bottom: 34, left: 0 };

test.beforeAll(async () => {
  server = await startWorkshopViewportServer({ modelSystemInsets: true });
});
test.afterAll(async () => { await server?.close(); });

async function setInsets(page: Page, insets: Insets, system = insets) {
  await page.evaluate((values) => {
    for (const [edge, value] of Object.entries(values)) {
      document.documentElement.style.setProperty(`--tt-inset-${edge}`, `${value}px`);
    }
    document.documentElement.style.setProperty('--tt-viewport-bottom-inset', `${values.bottom}px`);
  }, insets);
  // A controlled UA env model in desktop engines, never native iOS acceptance.
  // This is separate from the host's inset input, including keyboard reduction.
  for (const frame of page.frames().filter((frame) => frame !== page.mainFrame())) {
    await frame.evaluate((values) => {
      for (const [edge, value] of Object.entries(values)) {
        document.documentElement.style.setProperty(`--fixture-system-inset-${edge}`, `${value}px`);
      }
    }, system);
  }
}

async function openWorkshop(page: Page, insets?: Insets) {
  await page.route((url) => url.origin !== server.origin, (route) => route.abort());
  // /host retains upstream transformed html + fixed body. The Tauri contract
  // below also retains its root reset, not just an invented safe rectangle.
  await page.goto(`${server.origin}/host`);
  if (insets) {
    await page.addStyleTag({ content: tauriLayoutContractStyles });
    await setInsets(page, insets);
  }
  await installWorkshopBootstrap(page, `${server.origin}/daoyuan-workshop.js`);
  await page.evaluate(() => {
    document.querySelector('button')!.addEventListener('click', () => {
      (Reflect.get(window, '__workshopTavernFixture') as TavernFixture).emitButtonClicked('道渊工坊');
    });
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'DaoYuan Workshop' })).toBeVisible();
  await setInsets(page, insets ?? zero);
}

async function expectContained(page: Page, target: Locator, insets: Insets) {
  await expect.poll(async () => {
    const box = await target.boundingBox();
    const viewport = page.viewportSize()!;
    return box !== null && box.width > 0 && box.height > 0
      && box.x >= insets.left - 1 && box.y >= insets.top - 1
      && box.x + box.width <= viewport.width - insets.right + 1
      && box.y + box.height <= viewport.height - insets.bottom + 1;
  }, { message: 'The user control must be inside the available viewport' }).toBe(true);
}

async function expectUsefulWindow(page: Page, insets: Insets, fullscreen: boolean) {
  const frame = page.getByTitle('DaoYuan Workshop', { exact: true });
  await expectContained(page, frame, insets);
  await expect.poll(async () => {
    const box = await frame.boundingBox();
    const viewport = page.viewportSize()!;
    const width = viewport.width - insets.left - insets.right;
    const height = viewport.height - insets.top - insets.bottom;
    if (!box) return false;
    // A tiny contained frame must fail. Mobile fills its available safe frame;
    // desktop keeps an inset dialog but uses most of the ordinary test viewport.
    return fullscreen
      ? Math.abs(box.x - insets.left) <= 1 && Math.abs(box.y - insets.top) <= 1
        && Math.abs(box.width - width) <= 1 && Math.abs(box.height - height) <= 1
      : box.width / width > 0.85 && box.height / height > 0.85;
  }, { message: 'The window must use the available space, not merely avoid overflow' }).toBe(true);
}

async function expectSingleSafeArea(page: Page, insets: Insets) {
  const client = page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame();
  await expect(client.getByRole('status', { name: 'Connection status' })).toHaveText('Connected to Tavern');
  const close = client.getByRole('button', { name: 'Close Workshop', exact: true });
  const navigation = client.getByRole('navigation');
  await expect.poll(async () => {
    const [closeBox, navBox] = await Promise.all([
      close.boundingBox(), navigation.boundingBox(),
    ]);
    const font = await client.locator('html').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const safeBottom = page.viewportSize()!.height - insets.bottom;
    return closeBox !== null && navBox !== null
      && closeBox.y >= insets.top - 1 && closeBox.y - insets.top < 2 * font
      && safeBottom - navBox.y - navBox.height >= -1
      && safeBottom - navBox.y - navBox.height <= font;
  }, { message: 'Top controls and bottom navigation must not reserve a second system safe area' }).toBe(true);
}

async function expectContentReachable(page: Page, insets: Insets) {
  const client = page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame();
  const header = client.getByRole('banner');
  const first = client.getByRole('status', { name: 'Connection status' });
  const end = client.getByRole('button', { name: 'Final action', exact: true });
  await first.scrollIntoViewIfNeeded();
  const headerBox = (await header.boundingBox())!;
  const firstBox = (await first.boundingBox())!;
  expect(firstBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
  await end.scrollIntoViewIfNeeded();
  const endBox = (await end.boundingBox())!;
  const navBox = (await client.getByRole('navigation').boundingBox())!;
  expect(endBox.y + endBox.height).toBeLessThanOrEqual(navBox.y + 1);
  await end.click();
  await expect(client.getByText('Final action completed', { exact: true })).toBeVisible();
  const handle = client.getByRole('button', { name: "Open checks and adjustments", exact: true });
  await handle.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expectContained(page, handle, insets);
  const handleBox = (await handle.boundingBox())!;
  const currentNavBox = (await client.getByRole('navigation').boundingBox())!;
  expect(handleBox.y + handleBox.height).toBeLessThanOrEqual(currentNavBox.y + 1);
  await handle.click();
  const drawer = client.getByRole('dialog', { name: "Checks and adjustments", exact: true });
  await expect(drawer).toBeVisible();
  await expectContained(page, drawer, insets);
  const notes = drawer.getByRole('textbox', { name: 'Check notes', exact: true });
  await notes.scrollIntoViewIfNeeded();
  await expectContained(page, notes, insets);
  await notes.click();
  await notes.fill('可编辑');
  await expect(notes).toBeFocused();
  const last = drawer.getByRole('button', { name: 'Final drawer action', exact: true });
  await last.scrollIntoViewIfNeeded();
  await expectContained(page, last, insets);
  await last.click();
  await expect(drawer.getByText('Final drawer action completed', { exact: true })).toBeVisible();
  const close = drawer.getByRole('button', { name: "Close checks and adjustments", exact: true });
  await expectContained(page, close, insets);
  await close.click();
  await expect(drawer).toBeHidden();
  await expect(handle).toBeFocused();
}

async function expectNavigation(page: Page, insets: Insets, mobile: boolean) {
  const frame = page.getByTitle('DaoYuan Workshop', { exact: true });
  const client = frame.contentFrame();
  await expect(client.getByRole('status', { name: 'Connection status' })).toHaveText('Connected to Tavern');
  await expectUsefulWindow(page, insets, mobile);
  const navigation = client.getByRole('navigation');
  const library = navigation.getByRole('link', { name: 'Library', exact: true });
  await expectContained(page, library, insets);
  await library.click();
  await expect(client.getByText('Current section: Library')).toBeVisible();
  // Real SPA navigation drops the initial ownership query; document state stays.
  await expect.poll(() => client.locator('html').evaluate(() => location.search)).toBe('');
  if (mobile) await expectSingleSafeArea(page, insets);
  await navigation.getByRole('link', { name: "Configuration", exact: true }).click();
  await expect(client.getByText('Current section: Configuration')).toBeVisible();
}

test('controlled Tauri contract: safe area is consumed once through navigation, resize and reopening', async ({ page }, testInfo) => {
  // Five layouts in sequence: 12 s alone in WebKit on a 4-core cloud VM, and
  // past 30 s there while the pre-push gate runs four suites at once.
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize(portrait);
  await openWorkshop(page, systemInsets);
  await expectNavigation(page, systemInsets, true);
  await expectContentReachable(page, systemInsets);
  await page.screenshot({ path: testInfo.outputPath('desktop-model-portrait.png') });

  const landscape = { top: 0, right: 47, bottom: 21, left: 47 };
  await page.setViewportSize({ width: 844, height: 390 });
  await setInsets(page, landscape);
  await expectNavigation(page, landscape, false);

  await page.setViewportSize(portrait);
  const reduced = { ...systemInsets, bottom: 420 };
  await setInsets(page, reduced, systemInsets);
  await expectNavigation(page, reduced, true);
  await expectContentReachable(page, reduced);
  await setInsets(page, systemInsets);
  await expectNavigation(page, systemInsets, true);
  await page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame()
    .getByRole('button', { name: 'Close Workshop', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await setInsets(page, systemInsets);
  await expectNavigation(page, systemInsets, true);
  expect(errors).toEqual([]);
});

for (const [name, viewport] of [['mobile', portrait], ['desktop', { width: 1440, height: 900 }]] as const) {
  test(`SillyTavern root-style model on ${name} keeps a useful navigable window`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    await openWorkshop(page);
    await expectNavigation(page, zero, name === 'mobile');
    if (name === 'mobile') await expectContentReachable(page, zero);
    expect(errors).toEqual([]);
  });
}

async function installParentVisualViewportModel(page: Page) {
  await page.addInitScript(() => {
    if (window.parent !== window) return;
    // Model the observed native boundary: only the parent visual viewport
    // changes; layout viewport and child environment inputs do not change.
    const viewport = Object.assign(new EventTarget(), {
      width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1,
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  });
}

test('controlled parent VisualViewport: keyboard occlusion does not require layout viewport resize', async ({ page }) => {
  await page.setViewportSize(portrait);
  await installParentVisualViewportModel(page);
  await openWorkshop(page, systemInsets);
  const visibleBottom = 471;
  const occluded = { ...systemInsets, bottom: portrait.height - visibleBottom };
  await page.evaluate((height) => {
    Object.assign(window.visualViewport!, { height });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, visibleBottom);
  expect(await page.evaluate(() => innerHeight)).toBe(portrait.height);
  await expectNavigation(page, occluded, true);
  await expectContentReachable(page, occluded);

  await page.evaluate((bottom) => {
    Object.assign(window.visualViewport!, { height: bottom - 12, offsetTop: 12 });
    window.visualViewport!.dispatchEvent(new Event('scroll'));
  }, visibleBottom);
  await expectUsefulWindow(page, occluded, true);
  await page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame()
    .getByRole('button', { name: 'Close Workshop', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.evaluate(() => {
    Object.assign(window.visualViewport!, { height: innerHeight, offsetTop: 0 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await setInsets(page, systemInsets);
  await expectNavigation(page, systemInsets, true);
});

test('controlled landscape keyboard: the real drawer input fits a very short visible viewport', async ({ page }) => {
  await page.setViewportSize({ width: 874, height: 402 });
  await installParentVisualViewportModel(page);
  const landscape = { top: 0, right: 62, bottom: 20, left: 62 };
  await openWorkshop(page, landscape);
  await page.evaluate(() => {
    Object.assign(window.visualViewport!, { height: 126 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  const available = { ...landscape, bottom: 402 - 126 };
  await expectUsefulWindow(page, available, false);
  const client = page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame();
  const handle = client.getByRole('button', { name: "Open checks and adjustments", exact: true });
  await handle.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expectContained(page, handle, available);
  await handle.click();
  const drawer = client.getByRole('dialog', { name: "Checks and adjustments", exact: true });
  await expectContained(page, drawer, available);
  const notes = drawer.getByRole('textbox', { name: 'Check notes', exact: true });
  await notes.scrollIntoViewIfNeeded();
  await expectContained(page, notes, available);
  await notes.click();
  await notes.fill('横屏输入');
  await expect(notes).toBeFocused();
  const close = drawer.getByRole('button', { name: "Close checks and adjustments", exact: true });
  await expectContained(page, close, available);
  await close.click();
  await expect(drawer).toBeHidden();
  await expect(handle).toBeFocused();
});

test('controlled Tauri contract: recovery remains reachable above a reduced safe boundary', async ({ page }) => {
  await page.setViewportSize(portrait);
  await page.route('**/client.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await openWorkshop(page, systemInsets);
  await expect(page.getByRole('button', { name: "Reload", exact: true })).toBeVisible({ timeout: 22_000 });
  const reduced = { ...systemInsets, bottom: 640 };
  await setInsets(page, reduced, systemInsets);
  const reload = page.getByRole('button', { name: "Reload", exact: true });
  await reload.scrollIntoViewIfNeeded();
  await expectContained(page, reload, reduced);
  const close = page.getByRole('button', { name: 'Close', exact: true });
  await close.scrollIntoViewIfNeeded();
  await expectContained(page, close, reduced);
  await page.unroute('**/client.js');
  const reloading = page.waitForRequest((request) => new URL(request.url()).pathname === '/workshop/configurations');
  await reload.click();
  await reloading;
  const client = page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame();
  await expect(client.getByRole('status', { name: 'Connection status' })).toHaveText('Connected to Tavern');
  await setInsets(page, systemInsets);
  await client.getByRole('button', { name: 'Return to Tavern', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});
