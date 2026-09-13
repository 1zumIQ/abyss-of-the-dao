import { expect, test, type Page } from '@playwright/test';
import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

type CardRect = { key: string; x: number; y: number; width: number; height: number };
type Frame = { time: number; cards: CardRect[]; scrollY: number; overflow: boolean };
declare global {
  interface Window {
    masonryFrames: Frame[];
    masonryFramesDone: boolean;
    sidebarClicks: number;
  }
}

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 1000 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/workshop/tooling/browser-fixtures/masonry/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    stylesheet: new URL('../apps/workshop/src/app/globals.css', import.meta.url),
  });
});
test.afterAll(async () => { await fixture?.close(); });

async function openDirectory(page: Page) {
  await page.route('https://masonry.example/card/*.svg', async (route) => {
    const index = Number(new URL(route.request().url()).pathname.split('/').at(-1)?.replace('.svg', ''));
    const height = [300, 600, 500, 720][index % 4];
    const hue = (index * 43) % 360;
    await route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 40% 24%)"/><stop offset="1" stop-color="hsl(${hue + 60} 55% 65%)"/></linearGradient></defs><path fill="url(#g)" d="M0 0h400v${height}H0z"/><circle fill="#fff" opacity=".2" cx="320" cy="120" r="170"/><text x="32" y="${height - 36}" fill="#fff" font-size="56">${index + 1}</text></svg>` });
  });
  await page.goto(fixture.origin);
  await expect(page.getByRole('heading', { name: '120 项公开内容' })).toBeVisible();
  const content = page.getByRole('region', { name: '公开内容', exact: true });
  await expect.poll(() => content.getByRole('article').count()).toBeGreaterThan(12);
  expect(await content.getByRole('article').count()).toBeLessThan(120);
  await page.evaluate(() => document.fonts.ready);
  return page.getByRole('button', { name: '切换目录侧栏' });
}

async function sampleNextClick(page: Page) {
  await page.getByRole('button', { name: '切换目录侧栏' }).evaluate((button) => {
    button.addEventListener('click', () => {
      window.masonryFrames = [];
      window.masonryFramesDone = false;
      const start = performance.now();
      const sample = () => {
        window.masonryFrames.push({
          time: performance.now() - start,
          scrollY: window.scrollY,
          overflow: document.documentElement.scrollWidth > innerWidth,
          cards: Array.from(document.querySelectorAll('section[aria-label="公开内容"] article'), (card) => {
            const { x, y, width, height } = card.getBoundingClientRect();
            return { key: card.querySelector('h2 a')?.getAttribute('href') ?? '', x, y, width, height };
          }),
        });
        if (performance.now() - start < 1000) requestAnimationFrame(sample);
        else window.masonryFramesDone = true;
      };
      sample();
    }, { once: true });
  });
}

function expectNoOverlap(cards: CardRect[]) {
  for (let i = 0; i < cards.length; i += 1) {
    for (const other of cards.slice(i + 1)) {
      const card = cards[i];
      const overlapsX = Math.min(card.x + card.width, other.x + other.width) - Math.max(card.x, other.x);
      const overlapsY = Math.min(card.y + card.height, other.y + other.height) - Math.max(card.y, other.y);
      expect(overlapsX < 1 || overlapsY < 1, `Overlapping cards: ${card.key}, ${other.key}`).toBe(true);
    }
  }
}

test('many cards move with the sidebar before changing columns and settle without gaps or overlap', async ({ page }) => {
  const toggle = await openDirectory(page);
  const topbarPosition = await toggle.boundingBox();
  for (let index = 0; index < 2; index += 1) {
    await sampleNextClick(page);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.masonryFramesDone)).toBe(true);
    const frames = await page.evaluate(() => window.masonryFrames);
    const start = frames[0];
    const first = start.cards[0];
    const second = start.cards[1];
    // The first visible rows must contain substantially more than three cards.
    expect(start.cards.filter((card) => card.y < 1000 && card.y + card.height > 0).length).toBeGreaterThan(6);
    const lead = frames.find((frame) => frame.time > 40 && frame.time < 130)!;
    expect(lead).toBeDefined();
    const leadFirst = lead.cards.find((card) => card.key === first.key)!;
    const leadSecond = lead.cards.find((card) => card.key === second.key)!;
    expect(Math.abs(leadFirst.x - first.x)).toBeGreaterThan(1);
    expect(Math.abs(leadFirst.width - first.width)).toBeLessThan(1);
    expect(Math.abs((leadSecond.x - leadFirst.x) - (second.x - first.x))).toBeLessThan(1);
    const final = frames.at(-1)!;
    expect(Math.abs(final.cards[0].width - first.width)).toBeGreaterThan(1);
    expect(frames.every((frame) => !frame.overflow)).toBe(true);
    expect(frames.every((frame) => frame.cards.length < 120)).toBe(true);
    expectNoOverlap(final.cards);
    // Keep the old visible window mounted throughout the column change.
    const initialVisible = start.cards.filter((card) => card.y < 1000 && card.y + card.height > 0);
    for (const frame of frames.filter((sample) => sample.time < 600)) {
      for (const card of initialVisible) expect(frame.cards.some((item) => item.key === card.key)).toBe(true);
    }
    expect(await toggle.boundingBox()).toEqual(topbarPosition);
  }
});

for (const scrollY of [0, 2000]) {
  test(`raw rapid clicks all reach the sidebar toggle with many cards at scroll ${scrollY}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const toggle = await openDirectory(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await toggle.focus();
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), scrollY);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    const position = (await toggle.boundingBox())!;
    await toggle.evaluate((button) => {
      window.sidebarClicks = 0;
      button.addEventListener('click', () => { window.sidebarClicks += 1; });
    });
    // Deliberately bypass locator actionability waits: real users can click
    // again while layout/animations are in flight. Do not await each state.
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      await page.waitForTimeout(40);
    }
    expect(await page.evaluate(() => window.sidebarClicks)).toBe(12);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await sampleNextClick(page);
    await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => window.sidebarClicks)).toBe(13);
    await expect.poll(() => page.evaluate(() => window.masonryFramesDone)).toBe(true);
    const frames = await page.evaluate(() => window.masonryFrames);
    expect(frames.every((frame) => Math.abs(frame.scrollY - scrollY) < 1 && !frame.overflow)).toBe(true);
    expectNoOverlap(frames.at(-1)!.cards);
    expect(await toggle.boundingBox()).toEqual(position);
    await expect(toggle).toBeInViewport();
    if (scrollY > 0) {
      // The temporary reflow guard must release: intentional scrolling still
      // hides/reveals navigation after the sidebar has settled.
      await toggle.evaluate((button) => button.blur());
      await page.mouse.wheel(0, 500);
      await expect(toggle).not.toBeInViewport();
      await page.mouse.wheel(0, -200);
      await expect(toggle).toBeInViewport();
    }
    expect(errors).toEqual([]);
  });
}

test('reduced motion keeps the sidebar responsive and the many-card layout usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const toggle = await openDirectory(page);
  for (const expanded of [false, true, false]) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
  }
  await expect(page.getByRole('region', { name: '公开内容' }).getByRole('article').first()).toBeVisible();
});
