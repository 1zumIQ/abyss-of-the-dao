import { expect, type Page } from '@playwright/test';

export type DirectoryCardRect = Readonly<{
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
}>;

/**
 * Local directory thumbnails use index-dependent SVG aspect ratios without
 * network access, keeping decoded image geometry stable across reorders.
 */
export async function stubDirectoryCardImages(page: Page, origin: string): Promise<void> {
  await page.route(`${origin}/card/*.svg`, async (route) => {
    const index = Number(new URL(route.request().url()).pathname.split('/').at(-1)?.replace('.svg', ''));
    const height = [300, 600, 500, 720][index % 4];
    const hue = (index * 43) % 360;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 40% 24%)"/><stop offset="1" stop-color="hsl(${hue + 60} 55% 65%)"/></linearGradient></defs><path fill="url(#g)" d="M0 0h400v${height}H0z"/><circle fill="#fff" opacity=".2" cx="320" cy="120" r="170"/><text x="32" y="${height - 36}" fill="#fff" font-size="56">${index + 1}</text></svg>`,
    });
  });
}

/** Masonry cards whose horizontal ranges intersect must have separate vertical ranges. */
export function expectNoOverlap(cards: readonly DirectoryCardRect[]): void {
  expect(cards.length, 'Overlap checks require multiple mounted cards').toBeGreaterThan(1);
  for (const card of cards) {
    expect(card.width, `Card ${card.key} must have visible width`).toBeGreaterThan(0);
    expect(card.height, `Card ${card.key} must have visible height`).toBeGreaterThan(0);
  }
  for (let index = 0; index < cards.length; index += 1) {
    for (const other of cards.slice(index + 1)) {
      const card = cards[index];
      const overlapsX = Math.min(card.x + card.width, other.x + other.width) - Math.max(card.x, other.x);
      const overlapsY = Math.min(card.y + card.height, other.y + other.height) - Math.max(card.y, other.y);
      expect(overlapsX < 1 || overlapsY < 1, `Overlapping cards: ${card.key}, ${other.key}`).toBe(true);
    }
  }
}
