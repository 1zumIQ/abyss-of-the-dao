import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const previewLabel = 'README 安全预览';
const shortContent = `
  <h3>1.1.0</h3>
  <p>支持工坊图片，刷新状态栏即可生效。</p>
  <h3>1.0.0</h3>
  <p>修复草稿丢失，保留未发送的内容。</p>
`;

async function renderPreview(page: Page, split: boolean, content = shortContent) {
  // A CSS fixture: use the renderer's semantic output and the real owning styles,
  // without requiring authenticated drafts or a second Markdown implementation.
  await page.setContent(`
    <html lang="zh-CN"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>README layout fixture</title>
    </head><body>
      <div class="${split ? 'c-readme__split' : ''}">
        ${split ? '<div aria-hidden="true"></div>' : ''}
        <section class="c-markdown c-readme__preview" aria-label="${previewLabel}">
          ${content}
        </section>
      </div>
    </body></html>
  `);
  await page.addStyleTag({ content: `
    :root { --space-4: 1rem; --space-10: 2.5rem; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 1rem; }
  ` });
  for (const path of [
    '../packages/ui/src/styles/tokens.css',
    '../packages/ui/src/styles/markdown.css',
    '../apps/workshop/src/modules/authoring/ui/editor/readme/readme.css',
  ]) {
    await page.addStyleTag({ path: fileURLToPath(new URL(path, import.meta.url)) });
  }
}

for (const { name, width, height, split } of [
  { name: 'desktop split', width: 1280, height: 900, split: true },
  { name: 'mobile preview', width: 390, height: 844, split: false },
]) {
  test(`Markdown content stays together when the ${name} panel grows`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await renderPreview(page, split);
    const preview = page.getByRole('region', { name: previewLabel });
    const textPositions = () => preview.getByText(/^(1\.[01]\.0|支持工坊图片|修复草稿丢失)/)
      .evaluateAll((elements) => elements.map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().top;
      }));
    const before = await textPositions();
    const originalPanel = await preview.boundingBox();
    expect(before).toHaveLength(4);

    await page.setViewportSize({ width, height: height + 300 });

    const after = await textPositions();
    const tallerPanel = await preview.boundingBox();
    expect(tallerPanel!.height).toBeGreaterThan(originalPanel!.height);
    for (const [index, top] of before.entries()) {
      expect(Math.abs(after[index] - top)).toBeLessThan(1);
    }
  });
}

test('long Markdown remains scrollable within the split preview', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await renderPreview(page, true, shortContent + '<p>后续版本的更新说明。</p>'.repeat(40)
    + '<p>更新记录结束。</p>');
  const preview = page.getByRole('region', { name: previewLabel });
  const end = preview.getByText('更新记录结束。');
  const originalPanel = await preview.boundingBox();
  await expect(end).not.toBeInViewport();

  await end.scrollIntoViewIfNeeded();

  await expect(end).toBeInViewport();
  expect(await preview.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await preview.boundingBox())!.height).toBeCloseTo(originalPanel!.height);
});
