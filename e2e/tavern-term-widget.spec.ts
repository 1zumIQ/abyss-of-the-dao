import { expect, test, type Page } from '@playwright/test';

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
