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
  expect(iframeSrc).toContain(await page.evaluate(() => window.location.origin));
  expect(iframeSrc).toContain('/embed/v52/characters/');
  expect(decodeURIComponent(iframeSrc)).toContain('/embed/v52/characters/林雪');

  const embedFrame = page.frameLocator('dao-modal-frame iframe');
  await expect(embedFrame.getByRole('button', { name: 'Close embed' })).toBeVisible();
  await embedFrame.getByRole('button', { name: 'Close embed' }).click();
  await expect(modalFrame).toHaveCount(0);
});

test('Tavern widget prefetches the embed path as a document before opening the iframe', async ({ page }) => {
  const embedRequestHeaders: Array<Record<string, string>> = [];
  const cdp = await page.context().newCDPSession(page);
  const requestUrls = new Map<string, string>();
  const requestExtraHeaders = new Map<string, Record<string, string>>();
  const maybeCaptureEmbedRequest = (requestId: string) => {
    const url = requestUrls.get(requestId);
    const headers = requestExtraHeaders.get(requestId);
    if (url?.includes('/embed/') && headers) {
      embedRequestHeaders.push(headers);
    }
  };

  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent', (event) => {
    requestUrls.set(event.requestId, event.request.url);
    maybeCaptureEmbedRequest(event.requestId);
  });
  cdp.on('Network.requestWillBeSentExtraInfo', (event) => {
    requestExtraHeaders.set(event.requestId, Object.fromEntries(
      Object.entries(event.headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
    ));
    maybeCaptureEmbedRequest(event.requestId);
  });

  await page.goto('/scripts/fixture.html');
  await page.locator('#assistant .mes_text dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);
  await expect(page.locator('dao-modal-frame')).toHaveCount(0);

  await expect.poll(() => embedRequestHeaders.some((headers) => (
    headers['sec-purpose']?.includes('prefetch')
      && headers['sec-fetch-dest'] === 'document'
      && headers['sec-fetch-mode'] === 'navigate'
  ))).toBe(true);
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
