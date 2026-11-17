import { expect, type Page } from '@playwright/test';
import { nextFrames } from './settle';

export type WikiCardFrame = {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

/** The mounted gallery cards; the reorder sampler reads the same set. */
export const CARD_SELECTOR = 'section[aria-label="Character list"] article';

/** Every mounted card's viewport frame, keyed by the name the card shows. */
async function readCardFrames(page: Page): Promise<WikiCardFrame[]> {
  return page.evaluate((selector) => (
    Array.from(document.querySelectorAll(selector), (card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return { key: card.querySelector('h2')?.textContent ?? '', x, y, width, height };
    })
  ), CARD_SELECTOR);
}

/** Cards never overlap: a reflow that leaves two of them on top of each other is
 * the failure this asserts against, whatever moved them there. */
export function expectNoOverlap(cards: readonly WikiCardFrame[]): void {
  expect(cards.length, 'Overlap checks require multiple mounted cards').toBeGreaterThan(1);
  for (const card of cards) {
    expect(card.width, `Card ${card.key} must have visible width`).toBeGreaterThan(0);
    expect(card.height, `Card ${card.key} must have visible height`).toBeGreaterThan(0);
  }
  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index];
    for (const other of cards.slice(index + 1)) {
      const x = Math.min(card.x + card.width, other.x + other.width) - Math.max(card.x, other.x);
      const y = Math.min(card.y + card.height, other.y + other.height) - Math.max(card.y, other.y);
      expect(x < 1 || y < 1, `${JSON.stringify(card)} overlaps ${JSON.stringify(other)}`).toBe(true);
    }
  }
}

/** Reads the cards until two reads a coalescing interval apart agree. */
export async function settleCards(page: Page): Promise<WikiCardFrame[]> {
  let result: WikiCardFrame[] = [];
  await expect(async () => {
    // Delayed entrance keyframes hold the same backwards-filled rectangle for
    // several frames. Equal rectangles during that delay do not mean settled.
    await page.locator(CARD_SELECTOR).evaluateAll(async (cards) => {
      const animations = cards.flatMap((card) => card.getAnimations())
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
      await Promise.allSettled(animations.map((animation) => animation.finished));
    });
    const before = await readCardFrames(page);
    // A dozen painted frames outlast the shared coalescing interval, so a gap
    // between the CSS transition and the next grid update cannot masquerade
    // as completion.
    await nextFrames(page, 12);
    result = await readCardFrames(page);
    expect(result).toEqual(before);
  }).toPass({ timeout: 10_000 });
  return result;
}
