import { expect, test, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';

const embedResponse = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>Daoyuan embed fixture</title>
  </head>
  <body>
    <main>
      <button type="button">Close embed</button>
    </main>
    <script>
      document.querySelector('button').addEventListener('click', () => {
        window.parent.postMessage({ source: 'daoyuan-embed', type: 'close', version: 1 }, '*');
      });
    </script>
  </body>
</html>`;

async function readModalIframeSrc(page: Page): Promise<string> {
  return page.locator('dao-modal-frame').evaluate((frame) => {
    const iframe = frame.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe) {
      throw new Error('Missing embed iframe');
    }

    return iframe.getAttribute('src') ?? '';
  });
}

async function startCrossOriginParentServer(childSrc: string): Promise<{ close(): Promise<void>; url: string }> {
  const server = createServer((request, response) => {
    if (request.url !== '/embed-host') {
      response.writeHead(404).end('not found');
      return;
    }

    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
      <html lang="zh-CN">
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

async function readScreenshotPixel(page: Page, x: number, y: number): Promise<number[]> {
  const screenshot = await page.screenshot();
  const { data, info } = await sharp(screenshot).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;

  return Array.from(data.slice(offset, offset + 4));
}

function expectShallowBlackOverlayOnMagenta(pixel: number[]): void {
  expect(pixel[0]).toBeGreaterThan(165);
  expect(pixel[0]).toBeLessThan(200);
  expect(pixel[1]).toBeLessThan(35);
  expect(pixel[2]).toBeGreaterThan(165);
  expect(pixel[2]).toBeLessThan(200);
}

test('Tavern widget highlights safe message text and opens an embed frame', async ({ page }) => {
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
    await import('/scripts/prod/latest/daoyuan-term-widget.min.js?repeat=1');
  });
  await expect(message.locator('dao-term')).toHaveCount(initialTermCount);

  await message.locator('dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  await page.locator('dao-term-popover [data-open-embed]').click();

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);
  const modalChrome = await modalFrame.evaluate((frame) => ({
    hasToolbar: Boolean(frame.shadowRoot?.querySelector('.toolbar')),
    hasCloseTarget: Boolean(frame.shadowRoot?.querySelector('[data-close]')),
  }));
  expect(modalChrome).toEqual({
    hasToolbar: false,
    hasCloseTarget: false,
  });
  await modalFrame.evaluate((frame) => {
    frame.shadowRoot?.querySelector<HTMLElement>('.overlay')?.click();
  });
  await expect(modalFrame).toHaveCount(1);

  const iframeSrc = await readModalIframeSrc(page);
  expect(iframeSrc).toMatch(/^https?:\/\/(127\.0\.0\.1|localhost):\d+\//);
  expect(iframeSrc).toContain('/embed/v52/characters/');
  expect(decodeURIComponent(iframeSrc)).toContain('/embed/v52/characters/林雪');

  const embedFrame = page.frameLocator('dao-modal-frame iframe');
  await expect(embedFrame.getByRole('button', { name: 'Close embed' })).toBeVisible();
  await embedFrame.getByRole('button', { name: 'Close embed' }).click();
  await expect(modalFrame).toHaveCount(0);
});

test('Tavern widget warms the first embed document and reuses it on the first modal open', async ({ page }) => {
  const targetPath = '/embed/v52/characters/%E6%9E%97%E9%9B%AA';
  const requestIds = new Set<string>();
  await page.route(`**${targetPath}`, async (route) => {
    await route.fulfill({
      body: embedResponse,
      contentType: 'text/html; charset=utf-8',
    });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (event) => {
    if (!event.request.url.includes(targetPath)) {
      return;
    }
    requestIds.add(event.requestId);
  });

  await page.goto('/scripts/fixture.html');
  await page.locator('#assistant .mes_text dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);
  await expect(page.locator('dao-modal-frame')).toHaveCount(1);
  await expect(page.locator('dao-modal-frame')).toHaveAttribute('data-frame-warming', 'true');

  await expect.poll(() => requestIds.size).toBe(1);

  await page.locator('dao-term-popover [data-open-embed]').click();
  await expect(page.frameLocator('dao-modal-frame iframe').getByRole('button', { name: 'Close embed' })).toBeVisible();
  await expect(page.locator('dao-modal-frame')).not.toHaveAttribute('data-frame-warming', 'true');

  await expect.poll(() => requestIds.size).toBe(1);
});

test('Tavern widget keeps the popover near a term after host layout offsets', async ({ page }) => {
  await page.goto('/scripts/fixture.html');
  await page.addStyleTag({
    content: `
      #chat {
        margin-block-start: 20rem;
      }
    `,
  });

  await page.locator('#assistant .mes_text dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  const position = await page.evaluate(() => {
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

  expect(position.popoverTop).toBeGreaterThanOrEqual(position.termBottom);
  expect(position.popoverTop - position.termBottom).toBeLessThan(24);
});

test('Tavern widget stream path highlights after DOM commit with fade wrappers and rollback', async ({ page }) => {
  await page.goto('/scripts/fixture.html?no-auto=1');

  await page.evaluate(async () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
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
      eventOn(event: string, listener: (...args: unknown[]) => void) {
        const set = listeners.get(event) ?? new Set();
        set.add(listener);
        listeners.set(event, set);
        return {
          stop() {
            set.delete(listener);
          },
        };
      },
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
    body.textContent = '';
    mes.append(body);
    chat.append(mes);

    await import('/scripts/prod/latest/daoyuan-term-widget.runtime.min.js');
    await window.DaoYuanTermWidget.install({
      root: document.body,
      version: 'v52',
      origin: window.location.origin,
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
  });

  const emit = async (event: string, ...args: unknown[]) => {
    await page.evaluate(([eventName, eventArgs]) => {
      (window as unknown as { __streamFixtureBridge__: { emit: (name: string, ...rest: unknown[]) => void } })
        .__streamFixtureBridge__
        .emit(eventName, ...eventArgs);
    }, [event, args] as const);
    await page.evaluate(() => new Promise<void>((resolve) => {
      queueMicrotask(() => resolve());
    }));
  };

  // Token before DOM write: bookkeeping only, no highlight yet.
  await emit('stream_token_received');
  await expect(page.locator('#stream-mes dao-term')).toHaveCount(0);

  // Incomplete cross-token alias (广寒 → 广寒宫圣女) with fade wrappers must stay uncommitted.
  await page.evaluate(() => {
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    body.innerHTML = '<span class="text_segment">广</span><span class="text_segment">寒</span>';
  });
  await emit('stream_token_received');
  await expect.poll(async () => page.locator('#stream-mes dao-term').count()).toBe(0);

  // Complete the longer term across fade wrappers + trailing text so the capability-derived stable window can commit mid-stream.
  await page.evaluate(() => {
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    const filler = '。'.repeat(20);
    body.innerHTML = [
      '<span class="text_segment">广</span>',
      '<span class="text_segment">寒</span>',
      '<span class="text_segment">宫</span>',
      '<span class="text_segment">圣</span>',
      '<span class="text_segment">女</span>',
      `<span class="text_segment">${filler}</span>`,
    ].join('');
  });
  await emit('stream_token_received');

  // Visible streaming highlight before generation end.
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('广寒宫圣女', { timeout: 5000 });
  await expect(page.locator('#stream-mes dao-term span.text_segment').first()).toBeVisible();

  await emit('generation_ended', 99);
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('广寒宫圣女');

  // Non-pure-append rollback rewrites the message root only.
  await page.evaluate(() => {
    const body = document.querySelector('#stream-mes .mes_text');
    if (!body) {
      throw new Error('Missing stream message body');
    }
    body.innerHTML = '林雪出现';
  });
  await emit('message_updated', 99);
  await expect(page.locator('#stream-mes dao-term')).toHaveCount(1);
  await expect(page.locator('#stream-mes dao-term').first()).toHaveText('林雪');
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
        directShadowText: Array.from(term.shadowRoot.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent),
        color: style.color,
        hostColor: hostStyle.color,
        textDecorationColor: style.textDecorationColor,
        textDecorationLine: style.textDecorationLine,
        textDecorationStyle: style.textDecorationStyle,
        textDecorationThickness: style.textDecorationThickness,
      };
    })
  ));
  const styleByText = Object.fromEntries(styles.map((style) => [style.text, style]));
  const loreStyle = styles.find((style) => style.kind === 'lore');

  for (const style of styles) {
    expect(style.directShadowText).toEqual([]);
  }
  if (!styleByText['林雪']) {
    throw new Error('Missing character term style.');
  }
  if (!loreStyle) {
    throw new Error('Missing lore term style.');
  }
  expect(styleByText['林雪']).toMatchObject({
    kind: 'character',
    color: styleByText['林雪'].hostColor,
    textDecorationColor: 'rgba(228, 200, 120, 0.56)',
    textDecorationLine: 'underline',
    textDecorationStyle: 'solid',
    textDecorationThickness: '1.5px',
  });
  expect(loreStyle).toMatchObject({
    kind: 'lore',
    color: loreStyle.hostColor,
    textDecorationColor: 'rgba(121, 205, 193, 0.64)',
    textDecorationLine: 'underline',
    textDecorationStyle: 'dotted',
    textDecorationThickness: '1.5px',
  });
});

test('Tavern widget installs into the parent page from a JS-Slash-Runner-like iframe', async ({ page }) => {
  await page.goto('/scripts/fixture.html?no-auto=1');

  await expect(page.locator('#assistant dao-term')).toHaveCount(0);

  await page.evaluate(async () => {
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

test('cross-origin embed modal softly dims the host page outside the dialog', async ({ page }) => {
  const parentServer = await startCrossOriginParentServer(
    'http://127.0.0.1:3000/embed/v52/characters/%E6%9E%97%E9%9B%AA',
  );

  try {
    await page.goto(parentServer.url);
    await expect(page.frameLocator('iframe').locator('.l-modal-backdrop')).toBeVisible();

    const pixel = await readScreenshotPixel(page, 16, 96);

    expectShallowBlackOverlayOnMagenta(pixel);
  } finally {
    await parentServer.close();
  }
});

test('embed modal backdrop is a shallow tint before client hydration', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();

  try {
    await page.goto('/embed/v52/characters/%E6%9E%97%E9%9B%AA');
    await expect(page.locator('.l-modal-backdrop')).toBeVisible();

    const embedChrome = await page.locator('.l-modal-backdrop').evaluate((backdrop) => {
      const view = backdrop.ownerDocument.defaultView;
      if (!view) {
        throw new Error('Missing window for embed route');
      }

      const html = backdrop.ownerDocument.documentElement;
      const body = backdrop.ownerDocument.body;
      return {
        htmlBackground: view.getComputedStyle(html).backgroundColor,
        bodyBackground: view.getComputedStyle(body).backgroundColor,
        backdropBackground: view.getComputedStyle(backdrop).backgroundColor,
      };
    });

    expect(embedChrome).toEqual({
      htmlBackground: 'rgba(0, 0, 0, 0)',
      bodyBackground: 'rgba(0, 0, 0, 0)',
      backdropBackground: 'rgba(5, 6, 4, 0.3)',
    });
  } finally {
    await context.close();
  }
});
