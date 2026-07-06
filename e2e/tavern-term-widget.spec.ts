import { expect, test, type Page } from '@playwright/test';

const embedResponse = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <title>Daoyuan embed fixture</title>
  </head>
  <body>
    <main>Embed fixture</main>
  </body>
</html>`;

async function clickPopoverEmbedButton(page: Page): Promise<void> {
  const buttonHandle = await page.locator('dao-term-popover').evaluateHandle((popover) => {
    const button = popover.shadowRoot?.querySelector<HTMLElement>('[data-open-embed]');
    if (!button) {
      throw new Error('Missing popover embed button');
    }

    return button;
  });
  const button = buttonHandle.asElement();
  if (!button) {
    await buttonHandle.dispose();
    throw new Error('Popover embed button handle is not an element');
  }

  await button.click();
  await buttonHandle.dispose();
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

async function postIframeCloseMessage(page: Page): Promise<void> {
  await page.locator('dao-modal-frame').evaluate((frame) => {
    const iframe = frame.shadowRoot?.querySelector<HTMLIFrameElement>('iframe');
    if (!iframe?.contentWindow || !iframe.src) {
      throw new Error('Missing iframe window for close message');
    }

    window.dispatchEvent(new MessageEvent('message', {
      data: { source: 'daoyuan-embed', type: 'close', version: 1 },
      origin: new URL(iframe.src).origin,
      source: iframe.contentWindow,
    }));
  });
}

test('Tavern widget highlights safe message text and opens an embed frame', async ({ page }) => {
  await page.route('https://daoyuan.mayuworld.com/embed/**', async (route) => {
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

  await clickPopoverEmbedButton(page);

  const modalFrame = page.locator('dao-modal-frame');
  await expect(modalFrame).toHaveCount(1);

  const iframeSrc = await readModalIframeSrc(page);
  expect(iframeSrc).toContain('/embed/v52/characters/');
  expect(decodeURIComponent(iframeSrc)).toContain('/embed/v52/characters/林雪');

  await postIframeCloseMessage(page);
  await expect(modalFrame).toHaveCount(0);
});
