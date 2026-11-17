import { expect, test, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain';

/**
 * A route modal opens over its background page without replacing it. The
 * `/modal/**` transport keeps the background's page leaf only, so a page that
 * can be a background owns everything between the `(route-modal)` layout and
 * itself; a layout or loading boundary in between is dropped when the modal
 * route commits and the whole page remounts, losing its search results,
 * scroll window and measurements. The chrome around the page names the
 * background too, not the modal's target.
 */

const TARGET_NAME = '林若悠';
const TARGET_SEGMENT = encodeURIComponent(TARGET_NAME);

type BackgroundProbe = {
  /** Selectors of the background nodes that must stay the same DOM nodes. */
  nodes: Record<string, string>;
  /** Selector of the elements counted on every frame, as the listed cards or rows. */
  counted: string;
};

/** Marks the background's nodes and counts its items on every frame from now on. */
async function watchBackground(page: Page, probe: BackgroundProbe) {
  await page.evaluate(({ nodes, counted }) => {
    const marked = window as unknown as { __backgroundCounts: number[] };
    for (const [name, selector] of Object.entries(nodes)) {
      const node = document.querySelector(selector);
      if (!node) throw new Error(`Missing background node: ${name}`);
      (node as unknown as { __backgroundMark: string }).__backgroundMark = name;
    }
    marked.__backgroundCounts = [];
    const sample = () => {
      const count = document.querySelectorAll(counted).length;
      if (marked.__backgroundCounts.at(-1) !== count) marked.__backgroundCounts.push(count);
      requestAnimationFrame(sample);
    };
    sample();
  }, probe);
}

/** The marks the background's nodes still carry, and every item count seen since the watch began. */
async function readBackground(page: Page, probe: BackgroundProbe) {
  return page.evaluate(({ nodes }) => ({
    marks: Object.fromEntries(Object.entries(nodes).map(([name, selector]) => [
      name,
      (document.querySelector(selector) as unknown as { __backgroundMark?: string } | null)?.__backgroundMark ?? null,
    ])),
    counts: (window as unknown as { __backgroundCounts: number[] }).__backgroundCounts,
  }), probe);
}

function expectSameNodes(probe: BackgroundProbe, marks: Record<string, string | null>) {
  expect(marks).toEqual(Object.fromEntries(Object.keys(probe.nodes).map((name) => [name, name])));
}

async function mobileShellTitle(page: Page) {
  return page.locator('.c-mobile-shell-title__page').first().textContent();
}

test('a searched Gallery stays mounted and filtered while a character modal opens over it', async ({ page }) => {
  const probe: BackgroundProbe = {
    nodes: { main: 'main.c-gallery-page', results: '.l-results-panel', card: '.c-character-card' },
    counted: '.c-character-card',
  };
  await page.goto(`/v51?q=${TARGET_SEGMENT}`);
  const card = page.getByTestId(`character-card-${TARGET_NAME}`);
  await expect(card).toBeVisible();
  await expect(page.locator('.c-character-card')).toHaveCount(1);
  const title = await mobileShellTitle(page);
  await watchBackground(page, probe);

  await card.getByRole('link', { name: `View ${TARGET_NAME} details` }).click();
  const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');
  await expect(page).toHaveURL(`/v51/characters/${TARGET_SEGMENT}`);

  const background = await readBackground(page, probe);
  expectSameNodes(probe, background.marks);
  // The filtered list never gives way to the unfiltered one.
  expect(background.counts).toEqual([1]);
  expect(await mobileShellTitle(page)).toBe(title);
});

test('the Changelog keeps its page and its mobile chrome while a character modal opens over it', async ({ page }) => {
  const probe: BackgroundProbe = {
    nodes: { main: 'main.c-changelog-page', content: '.c-changelog__content' },
    counted: 'main.c-changelog-page',
  };
  await page.goto('/changelog#v50', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.c-changelog__virtual-row').first()).toBeAttached();
  const link = page.getByRole('link', { name: TARGET_NAME, exact: true }).first();
  await expect(link).toBeVisible();
  const title = await mobileShellTitle(page);
  const activeTab = page.getByRole('navigation', { name: 'Mobile navigation' }).locator('[aria-current="page"]');
  await expect(activeTab).toHaveText('Changelog');
  // The session control enables once the shell hydrates; a link clicked before
  // then is a plain document link, not the route modal under test.
  await expect(page.getByRole('button', {
    name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
  })).toBeEnabled();
  await watchBackground(page, probe);

  await link.click();
  const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');

  const background = await readBackground(page, probe);
  expectSameNodes(probe, background.marks);
  expect(background.counts).toEqual([1]);
  // The chrome names the page behind the modal, not the modal's character.
  expect(await mobileShellTitle(page)).toBe(title);
  await expect(activeTab).toHaveText('Changelog');
});

// A board lists characters only when the Wiki reads a seeded applause store.
test('a rankings board keeps its page while a character modal opens over it', { tag: '@applause-board' }, async ({ page }) => {
  const probe: BackgroundProbe = {
    nodes: { main: 'main' },
    counted: 'main',
  };
  await page.goto(`/applause/rankings/weekly/${getPreviousBeijingWeekId(new Date())}`, { waitUntil: 'domcontentloaded' });
  const link = page.locator('main a[href*="/characters/"]').first();
  await expect(link).toBeVisible();
  const title = await mobileShellTitle(page);
  await watchBackground(page, probe);

  await link.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');

  const background = await readBackground(page, probe);
  expectSameNodes(probe, background.marks);
  expect(background.counts).toEqual([1]);
  expect(await mobileShellTitle(page)).toBe(title);
});
