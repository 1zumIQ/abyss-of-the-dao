import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { decodeTermIndex } from '@daoyuan/content/terms/index';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { modalMessages } from '@daoyuan/modal/messages';
import { resolveEmbedFrameCopy } from '@daoyuan/embed/host/frame-copy';
import { termWidget as widget, workshopAccess as access } from '../fixtures/app-copy';
import { copy } from '../fixtures/copy';

// The widget's copy is read in English, the language `serveEnglishTavernHost`
// gives the fixture host.
const frameCopy = resolveEmbedFrameCopy(null);
const modal = copy(modalMessages);
const workshopCharacter = widget('Workshop · Character');

const workshopPackageId = `mod:pub_v1_${'a'.repeat(32)}.term_overlay`;
const workshopEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const workshopEntryIndexStateEvent =
  'daoyuan:workshop-entry-index-state' as const;

const embedResponse = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Daoyuan embed fixture</title>
  </head>
  <body>
    <main>
      <button type="button">Close embed</button>
    </main>
    <script>
      window.parent.postMessage({ source: 'daoyuan-embed', type: 'ready', version: 1 }, '*');
      document.querySelector('button').addEventListener('click', () => {
        window.parent.postMessage({ source: 'daoyuan-embed', type: 'close', version: 1 }, '*');
      });
    </script>
  </body>
</html>`;

/**
 * The Scripts fixture is a Chinese Tavern host, and the widget's popover copy
 * follows the host language. Serve it as an English host for specs that read
 * that copy.
 */
async function serveEnglishTavernHost(page: Page): Promise<void> {
  await page.route('**/scripts/fixture.html*', async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const english = html.replace(/<html lang="[^"]*">/u, '<html lang="en">');
    if (english === html) throw new Error('The Tavern fixture no longer declares its host language');
    await route.fulfill({ response, body: english });
  });
}

async function readModalIframeSrc(page: Page): Promise<string> {
  return page.locator('dao-modal-frame').evaluate((frame) => {
    const iframe = frame.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe) {
      throw new Error('Missing embed iframe');
    }

    return iframe.getAttribute('src') ?? '';
  });
}

async function fixtureCharacterEmbedTarget(request: APIRequestContext): Promise<URL> {
  const response = await request.get('/scripts/prod/latest/term-index/latest.json');
  expect(response.ok()).toBe(true);
  const index = decodeTermIndex(await response.json()).data;
  const record = index.records.find((item) => item.kind === 'character' && item.title === '林雪');
  if (!record?.embedHref) throw new Error('Fixture term index is missing the 林雪 embed target');
  return new URL(record.embedHref);
}

async function startCrossOriginParentServer(childSrc: string): Promise<{ close(): Promise<void>; url: string }> {
  const server = createServer((request, response) => {
    if (request.url !== '/embed-host') {
      response.writeHead(404).end('not found');
      return;
    }

    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <style>
            html,
            body {
              margin: 0;
              min-height: 100dvh;
              background: rgb(255, 0, 255);
            }

            iframe {
              position: fixed;
              inset: 0;
              width: 100dvw;
              height: 100dvh;
              border: 0;
              background: transparent;
            }
          </style>
        </head>
        <body>
          <iframe title="Cross-origin DaoYuan embed" src="${childSrc}"></iframe>
        </body>
      </html>`);
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${address.port}/embed-host`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function readScreenshotPixel(page: Page, cssX: number, cssY: number): Promise<number[]> {
  const screenshot = await page.screenshot();
  const { data, info } = await sharp(screenshot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const viewport = page.viewportSize();
  if (!viewport) {
    throw new Error('Missing viewport for screenshot sampling');
  }

  // Screenshots are device pixels; convert CSS coordinates so Pixel 5 (DPR ~2.75)
  // does not accidentally sample near modal chrome instead of the dimmed host strip.
  const x = Math.min(info.width - 1, Math.max(0, Math.round(cssX * (info.width / viewport.width))));
  const y = Math.min(info.height - 1, Math.max(0, Math.round(cssY * (info.height / viewport.height))));
  const offset = (y * info.width + x) * info.channels;

  return Array.from(data.slice(offset, offset + 4));
}

/** The backdrop and dialog fade and scale in; sample them once the frame's animations end. */
async function settleFrameAnimations(element: Locator): Promise<void> {
  await element.evaluate(async (node) => {
    await Promise.all(node.ownerDocument.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined)));
  });
}

/**
 * Why `pixel` is not a shallow black tint over the magenta host, or undefined
 * when it is. A shallow dark or light theme tint leaves red and blue near
 * 180–190. The ordinary page backdrop dims both below 170.
 */
function shallowBlackOverlayOnMagentaProblem([red = 0, green = 0, blue = 0]: readonly number[]): string | undefined {
  const inBand = (channel: number) => channel > 172 && channel < 210;
  if (inBand(red) && inBand(blue) && green < 40 && Math.abs(red - blue) < 12) return undefined;
  return `rgb(${red}, ${green}, ${blue}) is not a shallow black tint over magenta`;
}

async function installStreamingWidgetFixture(
  page: Page,
  {
    forceInteractiveFallback = false,
    initialMessage = '',
    pendingWorkshopEntry = false,
    workshopOrigin,
  }: {
    forceInteractiveFallback?: boolean;
    initialMessage?: string;
    pendingWorkshopEntry?: boolean;
    workshopOrigin?: string;
  } = {},
): Promise<void> {
  await page.goto('/scripts/fixture.html?no-auto=1');

  await page.evaluate(async ({
    entryId,
    forceInteractiveFallback,
    initialMessage,
    packageId,
    pendingWorkshopEntry,
    workshopEntryIndexStateEvent,
    workshopOrigin,
  }) => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const subscribe = (event: string, listener: (...args: unknown[]) => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return {
        stop() {
          set.delete(listener);
        },
      };
    };
    const bridge = {
      tavern_events: {
        STREAM_TOKEN_RECEIVED: 'stream_token_received',
        GENERATION_ENDED: 'generation_ended',
        GENERATION_STOPPED: 'generation_stopped',
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
        MESSAGE_UPDATED: 'message_updated',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_SWIPED: 'message_swiped',
        MORE_MESSAGES_LOADED: 'more_messages_loaded',
      },
      eventOn: subscribe,
      eventMakeFirst: subscribe,
      retrieveDisplayedMessage(messageId: number) {
        const body = document.querySelector(`#stream-mes[mesid="${messageId}"] .mes_text`);
        return {
          length: body ? 1 : 0,
          get: () => body,
        };
      },
      getChatMessages(messageId: number, options?: { role?: string; hide_state?: string }) {
        if (messageId !== 99) {
          return [];
        }
        if (options?.role === 'assistant') {
          return [{ message_id: 99, role: 'assistant', is_hidden: false }];
        }
        return [{ message_id: 99, role: 'assistant', is_hidden: false }];
      },
      emit(event: string, ...args: unknown[]) {
        for (const listener of listeners.get(event) ?? []) {
          listener(...args);
        }
      },
    };

    (window as unknown as { __DaoYuanTermWidgetTavernBridge__: typeof bridge }).__DaoYuanTermWidgetTavernBridge__ = bridge;
    (window as unknown as { __streamFixtureBridge__: typeof bridge }).__streamFixtureBridge__ = bridge;
    (window as unknown as { SillyTavern: { getContext: () => { streamingProcessor: { messageId: number } } } }).SillyTavern = {
      getContext: () => ({ streamingProcessor: { messageId: 99 } }),
    };

    const chat = document.querySelector('#chat') ?? document.body;
    const mes = document.createElement('div');
    mes.id = 'stream-mes';
    mes.className = 'mes';
    mes.setAttribute('mesid', '99');
    mes.setAttribute('is_user', 'false');
    mes.setAttribute('is_system', 'false');
    const body = document.createElement('div');
    body.className = 'mes_text';
    body.textContent = initialMessage;
    mes.append(body);
    chat.append(mes);

    if (pendingWorkshopEntry) {
      const resolvedWorkshopOrigin = workshopOrigin ?? window.location.origin;
      const snapshot = (revision: number) => ({
        schemaVersion: 1 as const,
        data: {
          revision,
          workshopOrigin: resolvedWorkshopOrigin,
          entries: [{
            packageId,
            packageDisplayName: '雪境奇谭',
            version: '1.2.3',
            entryId,
            kind: 'character' as const,
            displayName: '林雪',
            primaryKeys: ['雪姬'],
          }],
        },
      });
      type WorkshopEntryIndex = ReturnType<typeof snapshot>;
      let state: WorkshopEntryIndex | 'pending' | 'failed' = 'pending';
      let resolveInitial!: (value: WorkshopEntryIndex) => void;
      const initialRead = new Promise<WorkshopEntryIndex>((resolve) => {
        resolveInitial = resolve;
      });
      const entryError = () => Object.assign(
        new Error('Workshop entry fixture read failed'),
        { code: 'WORKSHOP_ENTRIES_READ_FAILED' },
      );
      const getEntry = async (): Promise<WorkshopEntryIndex> => {
        if (state === 'pending') return initialRead;
        if (state === 'failed') throw entryError();
        return state;
      };
      const notify = (): void => {
        window.dispatchEvent(new Event(workshopEntryIndexStateEvent));
      };
      const workshopEntryFixture = {
        resolve(revision: number) {
          const value = snapshot(revision);
          state = value;
          resolveInitial(value);
        },
        setAvailable(revision: number) {
          state = snapshot(revision);
          notify();
        },
        fail() {
          state = 'failed';
          notify();
        },
        uninstall() {
          Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
          notify();
        },
      };
      Object.assign(window, {
        DaoyuanWorkshopAPI: Object.freeze({
          open() {},
          getEntry,
          async getImages() {
            throw Object.assign(new Error('No Workshop images'), {
              code: 'WORKSHOP_IMAGES_EMPTY',
            });
          },
        }),
        __workshopEntryFixture__: workshopEntryFixture,
      });
    }

    // Fixture-local short term index: max term length 5 → unstableSuffixLength 4.
    const shortIndex = {
      schemaVersion: 2,
      sourceVersion: 'v52',
      generatedAt: '2026-07-06T00:00:00.000Z',
      canonicalOrigin: window.location.origin,
      assetOrigin: window.location.origin,
      appOrigin: window.location.origin,
      records: [
        {
          id: 'character:林雪',
          kind: 'character',
          title: '林雪',
          terms: ['林雪', '广寒宫圣女'],
          summary: '广寒宫圣女',
          href: `${window.location.origin}/v52/characters/linxue`,
          embedHref: `${window.location.origin}/embed/v52/characters/linxue`,
          priority: 10,
        },
      ],
    };
    const indexUrl = URL.createObjectURL(new Blob([JSON.stringify(shortIndex)], { type: 'application/json' }));

    if (forceInteractiveFallback) {
      Reflect.deleteProperty(window, 'Highlight');
    }
    await import(`/scripts/prod/latest/daoyuan-term-widget.runtime.min.js?build=${Date.now()}`);
    const termWidget = (window as Window & {
      DaoYuanTermWidget?: { install(options: Record<string, unknown>): Promise<void> };
    }).DaoYuanTermWidget;
    if (!termWidget) throw new Error('Missing DaoYuanTermWidget runtime');
    await termWidget.install({
      root: document.body,
      version: 'v52',
      origin: window.location.origin,
      indexUrl,
      scanRules: {
        roots: [{
          match: { type: 'selector', value: '#stream-mes .mes_text' },
          eligibility: 'any',
        }],
        skip: [
          {
            match: {
              type: 'selector',
              value: 'a, button, code, input, kbd, noscript, option, pre, samp, script, select, style, textarea',
            },
            mode: 'closest-ancestor',
          },
          {
            match: {
              type: 'selector',
              value: '[data-daoyuan-term-ignore], [aria-hidden="true"], [contenteditable]:not([contenteditable="false"])',
            },
            mode: 'closest-ancestor',
          },
          {
            match: { type: 'tag-prefix', value: 'dao-' },
            mode: 'closest-ancestor',
          },
        ],
      },
      tavernBridge: bridge,
    });
  }, {
    entryId: workshopEntryId,
    forceInteractiveFallback,
    initialMessage,
    packageId: workshopPackageId,
    pendingWorkshopEntry,
    workshopEntryIndexStateEvent,
    workshopOrigin,
  });
}

test('Tavern widget overlays installed Workshop entries without creating a second owner', async ({ page }) => {
  await serveEnglishTavernHost(page);
  await page.route('**/workshop/embed/packages/**', async (route) => {
    await route.fulfill({
      body: embedResponse,
      contentType: 'text/html; charset=utf-8',
    });
  });

  await installStreamingWidgetFixture(page, {
    initialMessage: '林雪踏雪归来，人称雪姬',
    pendingWorkshopEntry: true,
  });

  const term = page.locator('#stream-mes dao-term').filter({ hasText: /^林雪$/u });
  const primaryKeyTerm = page.locator('#stream-mes dao-term').filter({ hasText: /^雪姬$/u });
  const popover = page.locator('dao-term-popover');
  await expect(term).toHaveCount(1);
  await expect(primaryKeyTerm).toHaveCount(0);
  await expect(term).toHaveText('林雪');
  await term.click();
  await expect(popover).toHaveCount(1);
  const dialog = popover.getByRole('dialog', { name: '林雪' });
  await expect(dialog).toContainText('广寒宫圣女');
  await expect(dialog.getByText(workshopCharacter, { exact: true }))
    .toHaveCount(0);

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopEntryFixture__?: { resolve(revision: number): void };
    }).__workshopEntryFixture__;
    if (!fixture) throw new Error('Missing Workshop entry fixture');
    fixture.resolve(1);
  });

  await expect(popover).toHaveCount(0);
  await expect(term).toHaveCount(1);
  await expect(primaryKeyTerm).toHaveCount(1);
  await term.click();
  await expect(popover).toHaveCount(1);
  await expect(dialog).toContainText(workshopCharacter);
  await expect(dialog).toContainText('——「雪境奇谭」');
  await expect(dialog.getByRole('button', { name: new RegExp(`林雪\\s*${widget('Character')}$`, 'u') }))
    .toBeVisible();

  await dialog.getByRole('button', { name: widget('Explore lore') }).click();
  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);
  const exactEmbedPath =
    `/workshop/embed/packages/${encodeURIComponent(workshopPackageId)}`
    + `/releases/1.2.3/entries/${workshopEntryId}`;
  await expect.poll(() => page.frames().filter((frame) => {
    try {
      return new URL(frame.url()).pathname === exactEmbedPath;
    } catch {
      return false;
    }
  }).length).toBe(1);
  const embedFrame = page.frames().find((frame) => (
    new URL(frame.url()).pathname === exactEmbedPath
  ));
  if (!embedFrame) throw new Error('Missing exact Workshop embed frame');
  await expect(embedFrame.getByRole('button', { name: 'Close embed' }))
    .toBeVisible();
  await embedFrame.getByRole('button', { name: 'Close embed' }).click();
  await expect(modalFrame).toHaveCount(0);
  await expect(page.locator('#stream-mes dao-term')).toHaveCount(2);
  await term.click();
  await expect(popover).toHaveCount(1);
  await expect(dialog).toContainText(workshopCharacter);

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopEntryFixture__?: { fail(): void };
    }).__workshopEntryFixture__;
    if (!fixture) throw new Error('Missing Workshop entry fixture');
    fixture.fail();
  });
  await expect(popover).toHaveCount(0);
  await expect(primaryKeyTerm).toHaveCount(0);
  await term.click();
  await expect(popover).toHaveCount(1);
  await expect(dialog).toContainText('广寒宫圣女');
  await expect(dialog.getByText(workshopCharacter, { exact: true }))
    .toHaveCount(0);

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopEntryFixture__?: { setAvailable(revision: number): void };
    }).__workshopEntryFixture__;
    if (!fixture) throw new Error('Missing Workshop entry fixture');
    fixture.setAvailable(2);
  });
  await expect(popover).toHaveCount(0);
  await expect(primaryKeyTerm).toHaveCount(1);
  await term.click();
  await expect(popover).toHaveCount(1);
  await expect(dialog).toContainText(workshopCharacter);

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopEntryFixture__?: { uninstall(): void };
    }).__workshopEntryFixture__;
    if (!fixture) throw new Error('Missing Workshop entry fixture');
    fixture.uninstall();
  });
  await expect(popover).toHaveCount(0);
  await expect(term).toHaveCount(1);
  await expect(primaryKeyTerm).toHaveCount(0);
  await term.click();
  await expect(popover).toHaveCount(1);
  await expect(dialog).toContainText('广寒宫圣女');
  await expect(dialog.getByText(workshopCharacter, { exact: true }))
    .toHaveCount(0);
});

test('Workshop embedded access gate surface completes the term-widget handshake', async ({
  baseURL,
  page,
  request,
}) => {
  await serveEnglishTavernHost(page);
  // The Workshop is composed under the Wiki's origin, as in production.
  const workshopOrigin = process.env.WORKSHOP_PLAYWRIGHT_BASE_URL ?? new URL(baseURL!).origin;
  const exactEmbedPath =
    `/workshop/embed/packages/${encodeURIComponent(workshopPackageId)}`
    + `/releases/1.2.3/entries/${workshopEntryId}`;
  const gateWarmupUrl = new URL(
    '/workshop/embed/access-gate/unauthenticated',
    workshopOrigin,
  );
  gateWarmupUrl.searchParams.set('returnTo', exactEmbedPath);
  await expect.poll(async () => {
    try {
      return (await request.get(gateWarmupUrl.href)).status();
    } catch {
      return 0;
    }
  }, { timeout: 30_000 }).toBe(200);

  let requestedEmbedPath = '';
  await page.route(`${workshopOrigin}/workshop/embed/packages/**`, async (route) => {
    const requested = new URL(route.request().url());
    requestedEmbedPath = requested.pathname;
    const gate = new URL(
      '/workshop/embed/access-gate/unauthenticated',
      requested.origin,
    );
    gate.searchParams.set('returnTo', `${requested.pathname}${requested.search}`);
    // Serve the gate in place, as the Workshop's access proxy rewrites it.
    await route.continue({ url: gate.href });
  });

  await installStreamingWidgetFixture(page, {
    initialMessage: '林雪踏雪归来',
    pendingWorkshopEntry: true,
    workshopOrigin,
  });

  await page.evaluate(() => {
    const fixture = (window as typeof window & {
      __workshopEntryFixture__?: { resolve(revision: number): void };
    }).__workshopEntryFixture__;
    if (!fixture) throw new Error('Missing Workshop entry fixture');
    fixture.resolve(1);
  });

  const term = page.locator('#stream-mes dao-term').filter({ hasText: /^林雪$/u });
  await expect(term).toHaveCount(1);
  await term.click();
  const popover = page.locator('dao-term-popover');
  await popover.getByRole('button', { name: widget('Explore lore') }).click();

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame.getByRole('dialog')).toHaveAttribute('aria-busy', 'false');

  expect(requestedEmbedPath).toBe(exactEmbedPath);
  const embedFrame = page.frames().find((frame) => {
    try {
      return new URL(frame.url()).pathname === exactEmbedPath;
    } catch {
      return false;
    }
  });
  if (!embedFrame) throw new Error('Missing exact Workshop access-gate frame');

  await expect(embedFrame.getByRole('heading', {
    name: access('entrySignInTitle'),
  })).toBeVisible();
  await expect(embedFrame.getByRole('button', { name: access('signIn') }))
    .toBeVisible();
  await embedFrame.getByRole('button', { name: modal('closeDetails') }).click();
  await expect(modalFrame).toHaveCount(0);
});

test('Tavern widget highlights safe message text and opens an embed frame', async ({ page, request }) => {
  await serveEnglishTavernHost(page);
  const target = await fixtureCharacterEmbedTarget(request);
  await page.route('**/embed/**', async (route) => {
    await route.fulfill({
      body: embedResponse,
      contentType: 'text/html; charset=utf-8',
    });
  });

  await page.goto('/scripts/fixture.html');

  const message = page.locator('#assistant .mes_text');
  await expect(message.locator('dao-term').first()).toBeVisible();
  const termTexts = await message.locator('dao-term').evaluateAll((terms) => (
    terms.map((term) => term.textContent?.trim() ?? '')
  ));
  expect(termTexts[0]).toBe('林雪');
  expect(termTexts).toEqual(expect.arrayContaining(['林雪', '境界']));
  await expect(page.locator('#user dao-term')).toHaveCount(0);
  await expect(page.locator('#system dao-term')).toHaveCount(0);
  await expect(page.locator('#hidden dao-term')).toHaveCount(0);
  await expect(page.locator('#fixture-npc-name')).toHaveCount(0);
  await expect(page.locator('pre.mes_text dao-term')).toHaveCount(0);
  await expect(page.locator('textarea.mes_text dao-term')).toHaveCount(0);
  await expect(page.locator('textarea.mes_text')).toHaveValue('林雪在输入框里不应被处理');

  const initialTermCount = await message.locator('dao-term').count();
  await page.evaluate(async () => {
    const repeatWidgetUrl = '/scripts/prod/latest/daoyuan-term-widget.min.js?repeat=1';
    await import(repeatWidgetUrl);
  });
  await expect(message.locator('dao-term')).toHaveCount(initialTermCount);

  await message.locator('dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  await page.locator('dao-term-popover').getByRole('button', { name: widget('Explore lore') }).click();

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);

  const iframeSrc = await readModalIframeSrc(page);
  expect(iframeSrc).toMatch(/^https?:\/\/(127\.0\.0\.1|localhost):\d+\//);
  expect(new URL(iframeSrc).origin).toBe(target.origin);
  expect(new URL(iframeSrc).pathname).toBe(target.pathname);
  const iframeAllow = await modalFrame.evaluate((frame) => (
    frame.shadowRoot?.querySelector<HTMLIFrameElement>('iframe')?.getAttribute('allow') ?? ''
  ));
  expect(iframeAllow).toContain('storage-access');

  const embedFrame = page.frameLocator('dao-modal-frame iframe');
  await expect(embedFrame.getByRole('button', { name: 'Close embed' })).toBeVisible();
  await embedFrame.getByRole('button', { name: 'Close embed' }).click();
  await expect(modalFrame).toHaveCount(0);
});

test('fixture embed scenarios never leave an empty or uncloseable modal', async ({ page }) => {
  await page.goto('/scripts/fixture.html?no-auto=1');
  const modalFrame = page.locator('dao-modal-frame');

  for (const buttonName of ['Open 林雪 embed', 'Open 广寒宫 embed']) {
    await page.getByRole('button', { name: buttonName, exact: true }).click();
    await page.frameLocator('dao-modal-frame iframe')
      .getByRole('button', { name: modal('closeDetails'), exact: true }).click();
    await expect(modalFrame).toHaveCount(0);
  }

  for (const buttonName of [
    'Open character 404 embed',
    'Open lore 404 embed',
    'Open version 404 embed',
  ]) {
    await page.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(page.frameLocator('dao-modal-frame iframe').locator('body'))
      .toContainText(/\S/, { useInnerText: true });
    await modalFrame.getByRole('button', { name: frameCopy.closeFrameLabel, exact: true }).click();
    await expect(modalFrame).toHaveCount(0);
  }

  for (const buttonName of [
    'Open 403 hard failure embed',
    'Open 503 hard failure embed',
  ]) {
    await page.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(modalFrame.getByText(frameCopy.fallbackTitle, { exact: true })).toBeVisible();
    await modalFrame.getByRole('button', { name: frameCopy.closeLabel, exact: true }).click();
    await expect(modalFrame).toHaveCount(0);
  }
});

test('a short screen can scroll to and close the iframe error fallback', async ({ page }) => {
  const viewport = { width: 568, height: 256 };
  await page.setViewportSize(viewport);
  await page.goto('/scripts/fixture.html?no-auto=1');
  await page.getByRole('button', { name: 'Force iframe error fallback', exact: true }).click();
  const frame = page.locator('dao-modal-frame');
  const close = frame.getByRole('button', { name: frameCopy.closeLabel, exact: true });
  await frame.getByText(frameCopy.fallbackTitle, { exact: true }).hover();
  await page.mouse.wheel(0, viewport.height);
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(frame).toHaveCount(0);
});

test('Tavern widget warms the first embed document and reuses it on the first modal open', async ({ page, request }) => {
  await serveEnglishTavernHost(page);
  const target = await fixtureCharacterEmbedTarget(request);
  const requestIds = new Set<string>();
  await page.route((url) => url.origin === target.origin && url.pathname === target.pathname, async (route) => {
    await route.fulfill({
      body: embedResponse,
      contentType: 'text/html; charset=utf-8',
    });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== target.origin || url.pathname !== target.pathname) {
      return;
    }
    requestIds.add(event.requestId);
  });

  await page.goto('/scripts/fixture.html');
  await page.locator('#assistant .mes_text dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);
  await expect(page.locator('dao-modal-frame')).toHaveCount(1);
  await expect(page.locator('dao-modal-frame')).toHaveAttribute('inert', '');
  expect(new URL(await readModalIframeSrc(page)).pathname).toBe(target.pathname);

  await expect.poll(() => requestIds.size).toBe(1);

  await page.locator('dao-term-popover').getByRole('button', { name: widget('Explore lore') }).click();
  await expect(page.frameLocator('dao-modal-frame iframe').getByRole('button', { name: 'Close embed' })).toBeVisible();
  await expect(page.locator('dao-modal-frame')).not.toHaveAttribute('inert', '');

  await expect.poll(() => requestIds.size).toBe(1);
});

test('Tavern widget keeps the popover near a term through host offsets and viewport changes', async ({ page }) => {
  await page.goto('/scripts/fixture.html');
  await page.addStyleTag({
    content: `
      #chat {
        margin-block-start: 20rem;
      }
      @media (min-width: 35rem) {
        #chat { margin-block-start: 12rem; }
      }
    `,
  });

  await page.locator('#assistant .mes_text dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  const readPosition = () => page.evaluate(() => {
    const term = document.querySelector<HTMLElement>('#assistant .mes_text dao-term');
    const popover = document.querySelector<HTMLElement>('dao-term-popover');
    if (!term || !popover) {
      throw new Error('Missing term or popover.');
    }

    const termRect = term.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();

    return {
      popoverTop: popoverRect.top,
      termBottom: termRect.bottom,
    };
  });

  const position = await readPosition();
  expect(position.popoverTop).toBeGreaterThanOrEqual(position.termBottom);
  expect(position.popoverTop - position.termBottom).toBeLessThan(24);

  await page.setViewportSize({ width: 700, height: 844 });
  await expect.poll(async () => {
    const resized = await readPosition();
    return resized.popoverTop - resized.termBottom;
  }).toBeLessThan(24);
  const resized = await readPosition();
  expect(resized.termBottom).toBeLessThan(position.termBottom);
  expect(resized.popoverTop).toBeGreaterThanOrEqual(resized.termBottom);
});

test('Tavern widget stream path highlights after DOM commit with fade wrappers and rollback', async ({ page }) => {
  await installStreamingWidgetFixture(page, { forceInteractiveFallback: true });

  // Drive stream steps in-page so MutationObserver + scheduler settle in the same turn
  // as DOM writes (matches Tavern token-after-DOM more closely than split Playwright evaluates).
  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    const settle = async (): Promise<void> => {
      await new Promise<void>((resolve) => {
        queueMicrotask(() => {
          queueMicrotask(() => {
            setTimeout(() => resolve(), 0);
          });
        });
      });
    };

    // Token before DOM write: bookkeeping only, no highlight yet.
    bridge.emit('stream_token_received');
    await settle();
    if (body.querySelectorAll('dao-term').length !== 0) {
      throw new Error('Unexpected mid-token highlight before DOM write');
    }

    // An incomplete prefix of the cross-token domain alias must stay uncommitted.
    body.innerHTML = '<span class="text_segment">广</span><span class="text_segment">寒</span>';
    bridge.emit('stream_token_received');
    await settle();
    if (body.querySelectorAll('dao-term').length !== 0) {
      throw new Error('Incomplete 广寒 should not commit');
    }

    // Complete term + capability-sized filler. Short index: maxTermLength=5 → unstable=4 → filler 5.
    const unstableSuffixLength = 4;
    const filler = '。'.repeat(unstableSuffixLength + 1);
    body.innerHTML = [
      '<span class="text_segment">广</span>',
      '<span class="text_segment">寒</span>',
      '<span class="text_segment">宫</span>',
      '<span class="text_segment">圣</span>',
      '<span class="text_segment">女</span>',
      `<span class="text_segment">${filler}</span>`,
    ].join('');
    bridge.emit('stream_token_received');
    await settle();
  });

  // Visible streaming highlight before generation end.
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('广寒宫圣女', { timeout: 5000 });
  await expect(page.locator('#stream-mes dao-term span.text_segment').first()).toBeVisible();

  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const settle = async (): Promise<void> => {
      await new Promise<void>((resolve) => {
        queueMicrotask(() => {
          queueMicrotask(() => {
            setTimeout(() => resolve(), 0);
          });
        });
      });
    };
    // SillyTavern core currently emits chat.length, not the zero-based mesid.
    bridge.emit('generation_ended', 100);
    await settle();
  });
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('广寒宫圣女');
  await page.locator('#stream-mes dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dao-term-popover')).toHaveCount(0);

  // Non-pure-append rollback rewrites the message root only.
  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    body.innerHTML = '林雪出现';
    bridge.emit('message_updated', 99);
    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          setTimeout(() => resolve(), 0);
        });
      });
    });
  });
  await expect(page.locator('#stream-mes dao-term')).toHaveCount(1);
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('林雪');
});

test('Tavern widget paints terms in closed semantic runs before generation ends', async ({ page }) => {
  await installStreamingWidgetFixture(page);

  const supportsCustomHighlights = await page.evaluate(() => (
    typeof (window as Window & { Highlight?: unknown }).Highlight === 'function'
    && Boolean((CSS as unknown as { highlights?: unknown }).highlights)
  ));
  test.skip(!supportsCustomHighlights, 'CSS Custom Highlight API is unavailable');

  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }

    bridge.emit('stream_token_received');
    body.innerHTML = '<p>旁白林雪</p><p>后续内容</p>';
    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          setTimeout(() => resolve(), 0);
        });
      });
    });
  });

  const transient = await page.evaluate(() => {
    const registry = (CSS as unknown as {
      highlights: Map<string, Iterable<Range>>;
    }).highlights;
    const names = Array.from(registry.keys()).filter((name) => name.startsWith('dao-stream-'));
    return {
      daoTermCount: document.querySelectorAll('#stream-mes dao-term').length,
      rangeTexts: names.flatMap((name) => (
        Array.from(registry.get(name) ?? [], (range) => range.toString())
      )),
    };
  });

  expect(transient).toEqual({
    daoTermCount: 0,
    rangeTexts: ['林雪'],
  });
});

test('Tavern widget makes CSS-painted terms interactive before MVU post-response work finishes', async ({ page }) => {
  await installStreamingWidgetFixture(page);

  const supportsCustomHighlights = await page.evaluate(() => (
    typeof (window as Window & { Highlight?: unknown }).Highlight === 'function'
    && Boolean((CSS as unknown as { highlights?: unknown }).highlights)
  ));
  test.skip(!supportsCustomHighlights, 'CSS Custom Highlight API is unavailable');

  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }

    bridge.emit('stream_token_received');
    body.textContent = '林雪说了很久';
    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          setTimeout(() => resolve(), 0);
        });
      });
    });
  });

  const transient = await page.evaluate(() => {
    const registry = (CSS as unknown as {
      highlights: Map<string, { size: number }>;
    }).highlights;
    const names = Array.from(registry.keys()).filter((name) => name.startsWith('dao-stream-'));
    return {
      daoTermCount: document.querySelectorAll('#stream-mes dao-term').length,
      paintedRangeCount: names.reduce((total, name) => total + (registry.get(name)?.size ?? 0), 0),
    };
  });
  expect(transient).toEqual({
    daoTermCount: 0,
    paintedRangeCount: 1,
  });

  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;

    // The completed message is mesid=99; current SillyTavern emits chat.length=100.
    // MVU's awaited MESSAGE_RECEIVED work has not completed or rerendered anything yet.
    bridge.emit('generation_ended', 100);
    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          setTimeout(() => resolve(), 0);
        });
      });
    });
  });

  const interactive = await page.evaluate(() => {
    const registry = (CSS as unknown as {
      highlights: Map<string, { size: number }>;
    }).highlights;
    const names = Array.from(registry.keys()).filter((name) => name.startsWith('dao-stream-'));
    return {
      daoTermCount: document.querySelectorAll('#stream-mes dao-term').length,
      paintedRangeCount: names.reduce((total, name) => total + (registry.get(name)?.size ?? 0), 0),
    };
  });
  expect(interactive).toEqual({
    daoTermCount: 1,
    paintedRangeCount: 0,
  });

  const term = page.locator('#stream-mes dao-term');
  await expect(term).toHaveCount(1);
  await term.click();
  await expect(page.locator('dao-term-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dao-term-popover')).toHaveCount(0);

  // MVU's eventual affected-message refresh replaces the interactive wrapper.
  // The inactive message must reconcile back to interactive DOM, not CSS paint.
  await page.evaluate(async () => {
    const bridge = (window as unknown as {
      __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void };
    }).__streamFixtureBridge__;
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    body.textContent = '林雪完成了变量更新';
    bridge.emit('character_message_rendered', 99);
    await new Promise<void>((resolve) => {
      queueMicrotask(() => {
        queueMicrotask(() => {
          setTimeout(() => resolve(), 0);
        });
      });
    });
  });

  await expect(term).toHaveCount(1);
  await term.click();
  await expect(page.locator('dao-term-popover')).toBeVisible();
});

test('Tavern widget inherits host text color while styling character and lore underlines', async ({ page }) => {
  await page.goto('/scripts/fixture.html');
  await expect(page.locator('#assistant .mes_text dao-term').first()).toBeVisible();

  const styles = await page.locator('#assistant .mes_text dao-term').evaluateAll((terms) => (
    terms.map((term) => {
      const button = term.shadowRoot?.querySelector('button');
      const hostMessage = term.closest('.mes_text');
      if (!button) {
        throw new Error('Missing term shadow button.');
      }
      if (!hostMessage) {
        throw new Error('Missing host message.');
      }

      const style = term.ownerDocument.defaultView!.getComputedStyle(button);
      const hostStyle = term.ownerDocument.defaultView!.getComputedStyle(hostMessage);
      return {
        text: term.textContent?.trim() ?? '',
        kind: term.getAttribute('data-term-kind'),
        color: style.color,
        hostColor: hostStyle.color,
        textDecorationColor: style.textDecorationColor,
        textDecorationLine: style.textDecorationLine,
        textDecorationStyle: style.textDecorationStyle,
      };
    })
  ));
  const styleByText = Object.fromEntries(styles.map((style) => [style.text, style]));
  const loreStyle = styles.find((style) => style.kind === 'lore');

  if (!styleByText['林雪']) {
    throw new Error('Missing character term style.');
  }
  if (!loreStyle) {
    throw new Error('Missing lore term style.');
  }
  expect(styleByText['林雪']).toMatchObject({
    kind: 'character',
    color: styleByText['林雪'].hostColor,
    textDecorationLine: 'underline',
  });
  expect(loreStyle).toMatchObject({
    kind: 'lore',
    color: loreStyle.hostColor,
    textDecorationLine: 'underline',
  });
  expect(styleByText['林雪'].textDecorationColor).not.toBe(loreStyle.textDecorationColor);
  expect(styleByText['林雪'].textDecorationStyle).not.toBe(loreStyle.textDecorationStyle);
});

test('Tavern widget installs into the parent page from a JS-Slash-Runner-like iframe', async ({ page }) => {
  await page.goto('/scripts/fixture.html?no-auto=1');

  await expect(page.locator('#assistant dao-term')).toHaveCount(0);

  await page.evaluate(() => {
    const iframe = document.createElement('iframe');
    iframe.hidden = true;
    document.body.append(iframe);
    const iframeDocument = iframe.contentDocument;
    if (!iframeDocument) {
      throw new Error('Missing iframe document');
    }
    iframeDocument.open();
    iframeDocument.write(`<!doctype html>
      <html>
        <body>
          <script type="module">
            await import('/scripts/prod/latest/daoyuan-term-widget.min.js?iframe=1');
          </script>
        </body>
      </html>`);
    iframeDocument.close();
  });

  await expect(page.locator('#assistant dao-term').first()).toBeVisible();
  await expect(page.locator('#user dao-term')).toHaveCount(0);
});

test('Preview loader mounts draggable diagnostics without closing the configuration helper', async ({ page }) => {
  await page.goto('/scripts/fixture.html?no-auto=1');

  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = `
      #bp-switch-bubble {
        position: fixed;
        top: 40vh;
        left: 3.75rem;
        width: 2.5rem;
        height: 2.5rem;
        z-index: 1000000;
      }
      #bp-switch-panel {
        position: fixed;
        top: 35vh;
        left: 6.875rem;
        display: none;
        z-index: 999998;
      }
    `;
    document.head.append(style);
    const helperBubble = document.createElement('button');
    helperBubble.id = 'bp-switch-bubble';
    helperBubble.type = 'button';
    helperBubble.textContent = 'C';
    helperBubble.setAttribute('aria-label', 'DaoYuan configuration helper');
    const helperPanel = document.createElement('aside');
    helperPanel.id = 'bp-switch-panel';
    helperPanel.textContent = 'Configuration helper panel';
    helperBubble.addEventListener('click', (event) => {
      event.stopPropagation();
      helperPanel.style.display = helperPanel.style.display === 'block' ? 'none' : 'block';
    });
    document.addEventListener('click', (event) => {
      if (!helperPanel.contains(event.target as Node) && event.target !== helperBubble) {
        helperPanel.style.display = 'none';
      }
    });
    document.body.append(helperBubble, helperPanel);

    const iframe = document.createElement('iframe');
    iframe.hidden = true;
    document.body.append(iframe);
    const iframeDocument = iframe.contentDocument;
    if (!iframeDocument) {
      throw new Error('Missing iframe document');
    }
    iframeDocument.open();
    iframeDocument.write(`<!doctype html>
      <html>
        <body>
          <script type="module">
            await import('/scripts/preview/latest/daoyuan-term-widget.min.js?iframe-preview=1');
          <\/script>
        </body>
      </html>`);
    iframeDocument.close();
  });

  const diagnosticBubble = page.getByRole('button', {
    name: 'Open DaoYuan Preview diagnostics',
    exact: true,
  });
  await expect(diagnosticBubble).toBeVisible();
  await expect(page.locator('#assistant dao-term').first()).toBeVisible();

  const helperBubble = page.getByRole('button', { name: 'DaoYuan configuration helper', exact: true });
  await helperBubble.click();
  await expect(page.locator('#bp-switch-panel')).toBeVisible();

  const beforeDrag = await diagnosticBubble.boundingBox();
  if (!beforeDrag) {
    throw new Error('Missing preview diagnostic bubble bounds');
  }
  await page.mouse.move(beforeDrag.x + beforeDrag.width / 2, beforeDrag.y + beforeDrag.height / 2);
  await page.mouse.down();
  await page.mouse.move(beforeDrag.x - 48, beforeDrag.y + 72, { steps: 5 });
  await page.mouse.up();
  const afterDrag = await diagnosticBubble.boundingBox();
  expect(afterDrag?.x).toBeLessThan(beforeDrag.x - 24);
  expect(afterDrag?.y).toBeGreaterThan(beforeDrag.y + 40);
  await expect(page.locator('#bp-switch-panel')).toBeVisible();

  await diagnosticBubble.click();
  const diagnosticPanel = page.getByRole('dialog', { name: 'DaoYuan Term Widget Preview diagnostics' });
  await expect(diagnosticPanel).toBeVisible();
  await expect(diagnosticPanel.getByRole('textbox', { name: 'Diagnostic results' }))
    .toHaveValue(/\S/u);
  await expect(page.locator('#bp-switch-panel')).toBeVisible();

  const layers = await page.evaluate(() => ({
    diagnosticBubble: Number.parseInt(getComputedStyle(
      document.querySelector('#dao-term-preview-diagnostics-bubble')!,
    ).zIndex, 10),
    diagnosticPanel: Number.parseInt(getComputedStyle(
      document.querySelector('#dao-term-preview-diagnostics-panel')!,
    ).zIndex, 10),
    helperBubble: Number.parseInt(getComputedStyle(document.querySelector('#bp-switch-bubble')!).zIndex, 10),
    helperPanel: Number.parseInt(getComputedStyle(document.querySelector('#bp-switch-panel')!).zIndex, 10),
  }));
  expect(layers.diagnosticBubble).toBeLessThan(layers.helperPanel);
  expect(layers.diagnosticPanel).toBeLessThan(layers.helperPanel);
  expect(layers.helperPanel).toBeLessThan(layers.helperBubble);

  await diagnosticPanel.getByRole('button', { name: 'Close diagnostics', exact: true }).click();
  await expect(diagnosticBubble).toBeVisible();
  await expect(page.locator('#bp-switch-panel')).toBeVisible();
});

test('the Widget modal softly dims a dark Tavern page without covering it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/scripts/fixture.html?no-auto=1');
  await page.addStyleTag({ content: 'html, body { background: magenta; }' });
  await page.getByRole('button', { name: 'Open 林雪 embed', exact: true }).click();

  const dialog = page.frameLocator('dao-modal-frame iframe').getByRole('dialog', { name: '林雪' });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => shallowBlackOverlayOnMagentaProblem(await readScreenshotPixel(page, 8, 8)))
    .toBeUndefined();
});

test('a light cross-origin embed softly dims the host page outside the dialog', async ({ page, baseURL }) => {
  const parentServer = await startCrossOriginParentServer(
    new URL('/embed/v52/characters/%E6%9E%97%E9%9B%AA?theme=light', baseURL).href,
  );

  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(parentServer.url);
    const backdrop = page.frameLocator('iframe').locator('.l-modal-backdrop');
    await expect(backdrop).toBeVisible();
    await settleFrameAnimations(backdrop);

    // Sample a CSS corner well inside the mobile backdrop padding, away from
    // modal chrome. Hydration can restart the tint's fade, so the settled
    // sample is the one the whole band holds for, not a second screenshot.
    await expect.poll(async () => shallowBlackOverlayOnMagentaProblem(await readScreenshotPixel(page, 8, 8)))
      .toBeUndefined();
  } finally {
    await parentServer.close();
  }
});

test('embed modal backdrop is a shallow tint before client hydration', async ({ browser, baseURL }) => {
  if (!baseURL) throw new Error('Expected a Playwright baseURL.');
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const parentServer = await startCrossOriginParentServer(
    new URL('/embed/v52/characters/%E6%9E%97%E9%9B%AA', baseURL).href,
  );

  try {
    await page.goto(parentServer.url);
    const backdrop = page.frameLocator('iframe').locator('.l-modal-backdrop');
    await expect(backdrop).toBeVisible();
    await settleFrameAnimations(backdrop);
    expect(shallowBlackOverlayOnMagentaProblem(await readScreenshotPixel(page, 8, 8))).toBeUndefined();

    const embedChrome = await backdrop.evaluate((backdrop) => {
      const view = backdrop.ownerDocument.defaultView;
      if (!view) {
        throw new Error('Missing window for embed route');
      }

      const html = backdrop.ownerDocument.documentElement;
      const body = backdrop.ownerDocument.body;
      const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"]');
      if (!dialog) {
        throw new Error('Missing embed dialog');
      }

      const backdropRect = backdrop.getBoundingClientRect();
      const dialogRect = dialog.getBoundingClientRect();
      return {
        htmlBackground: view.getComputedStyle(html).backgroundColor,
        bodyBackground: view.getComputedStyle(body).backgroundColor,
        scrollbarGutter: view.getComputedStyle(html).scrollbarGutter,
        viewportWidth: view.innerWidth,
        backdropLeft: backdropRect.left,
        backdropWidth: backdropRect.width,
        dialogCenter: dialogRect.left + dialogRect.width / 2,
      };
    });

    expect(embedChrome).toMatchObject({
      htmlBackground: 'rgba(0, 0, 0, 0)',
      bodyBackground: 'rgba(0, 0, 0, 0)',
      scrollbarGutter: 'auto',
    });
    expect(embedChrome.backdropLeft).toBe(0);
    expect(embedChrome.backdropWidth).toBe(embedChrome.viewportWidth);
    expect(embedChrome.dialogCenter).toBeCloseTo(embedChrome.viewportWidth / 2, 0);
  } finally {
    await context.close();
    await parentServer.close();
  }
});
