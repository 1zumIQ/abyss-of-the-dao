import { expect, test, type Page } from '@playwright/test';

type WikiCardFrame = { key: string; x: number; y: number; width: number; height: number };
type WikiFrame = { time: number; cards: WikiCardFrame[]; scroll: number; overflow: boolean };
declare global {
  interface Window {
    wikiSidebarClicks: number;
    wikiReflowFrames: WikiFrame[];
    wikiReflowDone: boolean;
  }
}

test.use({ baseURL: process.env.WIKI_PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
  isMobile: false, hasTouch: false, viewport: { width: 1730, height: 1000 } });

async function openGallery(page: Page) {
  await page.goto('/v54');
  const grid = page.getByRole('region', { name: '人物列表', exact: true });
  await expect(grid).toBeVisible();
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => grid.getByRole('article').count()).toBeGreaterThan(12);
  await page.evaluate(() => document.fonts.ready);
  return page.getByRole('button', { name: /^(收起|展开)人物筛选栏$/ });
}

async function captureNextClick(page: Page) {
  await page.getByRole('button', { name: /^(收起|展开)人物筛选栏$/ }).evaluate((button) => {
    button.addEventListener('click', () => {
      window.wikiReflowFrames = [];
      window.wikiReflowDone = false;
      const started = performance.now();
      const sample = () => {
        window.wikiReflowFrames.push({ time: performance.now() - started, scroll: scrollY,
          overflow: document.documentElement.scrollWidth > innerWidth,
          cards: Array.from(document.querySelectorAll('section[aria-label="人物列表"] article'), (card) => {
            const { x, y, width, height } = card.getBoundingClientRect();
            return { key: card.querySelector('h2')?.textContent ?? '', x, y, width, height };
          }),
        });
        if (performance.now() - started < 1100) requestAnimationFrame(sample);
        else window.wikiReflowDone = true;
      };
      sample();
    }, { once: true });
  });
}

function assertSeparated(cards: WikiCardFrame[]) {
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    for (const other of cards.slice(i + 1)) {
      const x = Math.min(card.x + card.width, other.x + other.width) - Math.max(card.x, other.x);
      const y = Math.min(card.y + card.height, other.y + other.height) - Math.max(card.y, other.y);
      expect(x < 1 || y < 1, `${JSON.stringify(card)} overlaps ${JSON.stringify(other)}`).toBe(true);
    }
  }
}

async function settledCards(page: Page): Promise<WikiCardFrame[]> {
  const read = () => page.getByRole('region', { name: '人物列表', exact: true }).getByRole('article')
    .evaluateAll((cards) => cards.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return { key: card.querySelector('h2')?.textContent ?? '', x, y, width, height };
    }));
  let result: WikiCardFrame[] = [];
  await expect(async () => {
    const before = await read();
    // Longer than the shared coalescing interval, so a gap between the CSS
    // transition and the next grid update cannot masquerade as completion.
    await page.waitForTimeout(200);
    result = await read();
    expect(result).toEqual(before);
  }).toPass({ timeout: 10_000 });
  return result;
}

test('Wiki uses the same delayed live reflow without losing visible characters or the weekly group', async ({ page }) => {
  const toggle = await openGallery(page);
  for (let index = 0; index < 2; index += 1) {
    await captureNextClick(page);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.wikiReflowDone)).toBe(true);
    const frames = await page.evaluate(() => window.wikiReflowFrames);
    const start = frames[0];
    const initialVisible = start.cards.filter((card) => card.y < 1000 && card.y + card.height > 0);
    expect(initialVisible.length).toBeGreaterThan(6);
    const lead = frames.find((frame) => frame.time > 40 && frame.time < 130)!;
    expect(lead).toBeDefined();
    const first = start.cards[0];
    const shifted = lead.cards.find((card) => card.key === first.key)!;
    expect(Math.abs(shifted.x - first.x)).toBeGreaterThan(1);
    expect(Math.abs(shifted.width - first.width)).toBeLessThan(1);
    for (const frame of frames.filter((sample) => sample.time < 600)) {
      for (const card of initialVisible) expect(frame.cards.some((item) => item.key === card.key)).toBe(true);
    }
    expect(frames.every((frame) => !frame.overflow)).toBe(true);
    assertSeparated(await settledCards(page));
    const group = page.getByRole('group', { name: /^(本周|上周) Top \d+，共 \d+ 位人物$/ });
    if (await group.count()) {
      const label = await group.getAttribute('aria-label');
      const count = Number(label?.match(/共 (\d+) 位/)?.[1]);
      expect(await group.getByRole('article').count()).toBe(count);
    }
  }
});

for (const top of [0, 1800]) {
  test(`Wiki accepts every rapid click at scroll ${top} and releases the scroll guard`, async ({ page }) => {
    const toggle = await openGallery(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await toggle.focus();
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(top);
    const position = (await toggle.boundingBox())!;
    await toggle.evaluate((button) => {
      window.wikiSidebarClicks = 0;
      button.addEventListener('click', () => { window.wikiSidebarClicks += 1; });
    });
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      await page.waitForTimeout(40);
    }
    expect(await page.evaluate(() => window.wikiSidebarClicks)).toBe(12);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await captureNextClick(page);
    await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.evaluate(() => window.wikiReflowDone)).toBe(true);
    const frames = await page.evaluate(() => window.wikiReflowFrames);
    expect(frames.every((frame) => Math.abs(frame.scroll - top) < 1 && !frame.overflow)).toBe(true);
    assertSeparated(await settledCards(page));
    expect(await page.evaluate(() => scrollY)).toBe(top);
    expect(await toggle.boundingBox()).toEqual(position);
    if (top > 0) {
      await toggle.evaluate((button) => button.blur());
      await page.mouse.wheel(0, 500);
      await expect(toggle).not.toBeInViewport();
      await page.mouse.wheel(0, -200);
      await expect(toggle).toBeInViewport();
    }
  });
}

for (const route of ['/v54/lore', '/v54/fortunes']) {
  test(`Wiki directory sidebar is interruptible on ${route}`, async ({ page }) => {
    await page.goto(route);
    const toggle = page.getByRole('button', { name: /^(收起|展开)目录侧栏$/ });
    await expect(toggle).toBeVisible();
    // Ensure the server-rendered control has hydrated before the input burst.
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 500 });
    }).toPass();
    await toggle.evaluate((button) => {
      window.wikiSidebarClicks = 0;
      button.addEventListener('click', () => { window.wikiSidebarClicks += 1; });
    });
    const position = (await toggle.boundingBox())!;
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      await page.waitForTimeout(40);
    }
    expect(await page.evaluate(() => window.wikiSidebarClicks)).toBe(12);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await toggle.boundingBox()).toEqual(position);
  });
}
