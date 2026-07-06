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

test('Tavern widget highlights safe message text and opens an embed frame', async ({ page }) => {
  await page.route('**/embed/**', async (route) => {
    await route.fulfill({
      body: embedResponse,
      contentType: 'text/html; charset=utf-8',
    });
  });

  await page.goto('/widgets/fixture.html');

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
    await import('/widgets/daoyuan-term-widget.js?repeat=1');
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

test('Tavern widget installs into the parent page from a JS-Slash-Runner-like iframe', async ({ page }) => {
  await page.goto('/widgets/fixture.html?no-auto=1');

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
            await import('/widgets/daoyuan-term-widget.js?iframe=1');
          </script>
        </body>
      </html>`);
    iframeDocument.close();
  });

  await expect(page.locator('#assistant dao-term').first()).toBeVisible();
  await expect(page.locator('#user dao-term')).toHaveCount(0);
});

test('Tavern embed modal lets the host page show through outside the dialog', async ({ page }) => {
  await page.goto('/widgets/fixture.html');
  await page.addStyleTag({
    content: `
      body {
        background: rgb(255, 0, 255) !important;
      }
    `,
  });

  await page.locator('#assistant .mes_text dao-term').first().click();
  await page.locator('dao-term-popover [data-open-embed]').click();
  await expect(page.locator('dao-modal-frame')).toHaveCount(1);
  await expect(page.frameLocator('dao-modal-frame iframe').locator('.l-modal-backdrop')).toBeVisible();

  const pixel = await readScreenshotPixel(page, 16, 96);

  expect(pixel[0]).toBeGreaterThan(230);
  expect(pixel[1]).toBeLessThan(30);
  expect(pixel[2]).toBeGreaterThan(230);
});

test('cross-origin embed modal lets the host page show through outside the dialog', async ({ page }) => {
  const parentServer = await startCrossOriginParentServer(
    'http://127.0.0.1:3000/embed/v52/characters/%E6%9E%97%E9%9B%AA',
  );

  try {
    await page.goto(parentServer.url);
    await expect(page.frameLocator('iframe').locator('.l-modal-backdrop')).toBeVisible();

    const pixel = await readScreenshotPixel(page, 16, 96);

    expect(pixel[0]).toBeGreaterThan(230);
    expect(pixel[1]).toBeLessThan(30);
    expect(pixel[2]).toBeGreaterThan(230);
  } finally {
    await parentServer.close();
  }
});

test('embed modal backdrop is fully transparent before client hydration', async ({ browser }) => {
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
      backdropBackground: 'rgba(0, 0, 0, 0)',
    });
  } finally {
    await context.close();
  }
});
