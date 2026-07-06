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

  const message = page.locator('.mes_text').first();
  await expect(message.locator('dao-term').first()).toBeVisible();
  const termTexts = await message.locator('dao-term').evaluateAll((terms) => (
    terms.map((term) => term.textContent?.trim() ?? '')
  ));
  expect(termTexts[0]).toBe('林雪');
  expect(termTexts).toEqual(expect.arrayContaining(['林雪', '境界']));
  await expect(page.locator('pre.mes_text dao-term')).toHaveCount(0);
  await expect(page.locator('textarea.mes_text dao-term')).toHaveCount(0);
  await expect(page.locator('textarea.mes_text')).toHaveValue('林雪在输入框里不应被处理');

  await message.locator('dao-term').first().click();
  await expect(page.locator('dao-term-popover')).toHaveCount(1);

  await page.locator('dao-term-popover [data-open-embed]').click();

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);
  const modalChrome = await modalFrame.evaluate((frame) => ({
    hasToolbar: Boolean(frame.shadowRoot?.querySelector('.toolbar')),
    hasBackdropCloseTarget: Boolean(frame.shadowRoot?.querySelector('.overlay[data-close]')),
    hasFrameCloseButton: Boolean(frame.shadowRoot?.querySelector('.frame > .frame-close[data-close]')),
  }));
  expect(modalChrome).toEqual({
    hasToolbar: false,
    hasBackdropCloseTarget: false,
    hasFrameCloseButton: false,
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
