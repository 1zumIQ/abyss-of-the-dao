import { expect, test } from '@playwright/test';

const wikiListFixturePath = [
  '/v53/lore/',
  encodeURIComponent('叙事机制'),
  '/',
  `9-${encodeURIComponent('机遇')}`,
].join('');

test('shared Markdown lists keep visible native markers after the global reset', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 900 });
  await page.goto(wikiListFixturePath);

  const reader = page.getByRole('region', { name: "Lore content" });
  await expect(reader.getByRole('heading', {
    name: '核心机制：机缘获取与等价交换(严格执行)',
  })).toBeVisible();

  const ordered = reader.locator('.c-markdown > ol');
  const unordered = ordered.locator(':scope > li > ul').first();
  await expect(ordered).toBeVisible();
  await expect(unordered).toBeAttached();

  const listPresentation = await reader.locator('.c-markdown').evaluate((root) => {
    const readList = (list: HTMLOListElement | HTMLUListElement) => ({
      listStyleType: getComputedStyle(list).listStyleType,
      itemDisplays: Array.from(list.children, (item) => getComputedStyle(item).display),
    });
    const rootOrdered = root.querySelector<HTMLOListElement>(':scope > ol');
    const nestedUnordered = rootOrdered?.querySelector<HTMLUListElement>(':scope > li > ul');
    if (!rootOrdered || !nestedUnordered) {
      throw new Error('Expected the Wiki Markdown fixture to contain nested lists');
    }
    return {
      ordered: readList(rootOrdered),
      unordered: readList(nestedUnordered),
      horizontalOverflow: document.documentElement.scrollWidth
        - document.documentElement.clientWidth,
    };
  });

  expect(listPresentation.ordered.listStyleType).toBe('decimal');
  expect(listPresentation.ordered.itemDisplays.length).toBeGreaterThan(0);
  expect(
    listPresentation.ordered.itemDisplays.every((display) => display === 'list-item'),
  ).toBe(true);
  expect(listPresentation.unordered.listStyleType).toContain('✦');
  expect(listPresentation.unordered.itemDisplays.length).toBeGreaterThan(0);
  expect(
    listPresentation.unordered.itemDisplays.every((display) => display === 'list-item'),
  ).toBe(true);
  expect(listPresentation.horizontalOverflow).toBeLessThanOrEqual(1);
});
