import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Page } from '@playwright/test';
import { installWorkshopBootstrap, type TavernFixture } from '../fixtures/workshop-tavern';
import { startWorkshopViewportServer, type WorkshopViewportServer } from '../fixtures/workshop-viewport-server';
import { skipUnavailableCloudWebkit } from '../fixtures/cloud-browser-coverage';

skipUnavailableCloudWebkit('Workshop runtime');

let server: WorkshopViewportServer;
let tavernOrigin: string;

test.beforeAll(async () => {
  server = await startWorkshopViewportServer({ clientAfterLoad: true });
  // Different sites, not just different ports: Chromium can put the Workshop
  // frame in another renderer process, as in an actual remote Tavern embed.
  tavernOrigin = server.origin.replace('127.0.0.1', 'localhost');
});
test.afterAll(async () => { await server?.close(); });

async function openWorkshop(page: Page) {
  await page.route((url) => url.origin !== tavernOrigin && url.origin !== server.origin,
    (route) => route.abort());
  await page.goto(`${tavernOrigin}/host`);
  await installWorkshopBootstrap(page, `${server.origin}/daoyuan-workshop.js`, {
    jsSlashRunnerCleanup: true,
  });
  await page.evaluate(() => {
    document.querySelector('button')!.addEventListener('click', () => {
      (Reflect.get(window, '__workshopTavernFixture') as TavernFixture).emitButtonClicked('道渊工坊');
    });
  });
  await page.getByRole('button', { name: '道渊工坊', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'DaoYuan Workshop' })).toBeVisible();
}

async function expectConnectedAndClose(page: Page) {
  const client = page.getByTitle('DaoYuan Workshop', { exact: true }).contentFrame();
  const connected = client.getByRole('status', { name: 'Connection status' });
  await expect(connected).toHaveText('Connected to Tavern', { timeout: 15_000 });
  await expect(connected).toBeVisible();
  // The top-bar close action is mobile-only; this action uses the same actual
  // bridge dismissal on both desktop Chromium and mobile WebKit.
  await client.getByRole('button', { name: 'Return to Tavern', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'DaoYuan Workshop' })).toBeHidden();
}

test('connects when the real bridge chunk arrives six seconds after iframe load', async ({ page }) => {
  // A blocking module script would postpone iframe load and miss the original
  // five-second post-load failure. This import begins in the load listener.
  await page.route('**/client.js', async (route) => {
    await delay(6_100);
    await route.continue();
  });
  await openWorkshop(page);
  await expectConnectedAndClose(page);
});

test('connects when handshake delivery is slower than the old offer retry interval', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.parent) return;
    // Delay only the host's handshake callback after native cross-origin delivery.
    const nativeAdd = MessagePort.prototype.addEventListener;
    MessagePort.prototype.addEventListener = function (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (type !== 'message') return nativeAdd.call(this, type, listener, options);
      nativeAdd.call(this, type, (event: Event) => {
        const envelope = (event as MessageEvent<{ data?: { type?: string } }>).data;
        const deliver = () => typeof listener === 'function'
          ? listener.call(this, event)
          : listener.handleEvent(event);
        if (envelope?.data?.type === 'handshake') setTimeout(deliver, 1_000);
        else deliver();
      }, options);
    };
  });
  await openWorkshop(page);
  await expectConnectedAndClose(page);
});
