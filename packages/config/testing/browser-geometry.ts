import { expect, type Locator, type Page } from '@playwright/test';

/** A rendered box in CSS pixels, as Playwright measures it. */
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

/** Sub-pixel layout rounds differently between engines; one CSS pixel absorbs it. */
const tolerance = 1;

/** The element's rendered box; fails when it is not rendered. */
export async function bounds(locator: Locator): Promise<Box> {
  const rect = await locator.boundingBox();
  expect(rect, 'element is rendered').not.toBeNull();
  return rect!;
}

async function boxOf(target: Locator | Box): Promise<Box> {
  return 'boundingBox' in target ? bounds(target) : target;
}

/**
 * Resolves once every finite animation on the page has finished and two more frames have painted,
 * so geometry and screenshots read the settled layout. Infinite animations, such as spinners, are
 * left running.
 */
export async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      // A canceled animation rejects `finished` with an AbortError; it has settled all the same.
      .map((animation) => animation.finished.catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
      })));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

/** The element neither moved nor changed size since `before` was measured. */
export async function expectSameBounds(locator: Locator, before: Box): Promise<void> {
  const after = await bounds(locator);
  for (const coordinate of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(after[coordinate] - before[coordinate]), `${coordinate} changed`).toBeLessThanOrEqual(tolerance);
  }
}

/** The document never scrolls sideways. */
export async function expectNoPageOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);
}

/** The element's content fits its box, so neither scrollbar can appear. */
export async function expectNoOverflow(locator: Locator): Promise<void> {
  const size = await locator.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(size.scrollWidth, 'content fits the width').toBeLessThanOrEqual(size.clientWidth);
  expect(size.scrollHeight, 'content fits the height').toBeLessThanOrEqual(size.clientHeight);
}

/** `inner` lies inside `outer` on every edge. */
export async function expectContained(inner: Locator | Box, outer: Locator | Box): Promise<void> {
  const [child, container] = await Promise.all([boxOf(inner), boxOf(outer)]);
  expect(child.x, 'left edge inside').toBeGreaterThanOrEqual(container.x - tolerance);
  expect(child.y, 'top edge inside').toBeGreaterThanOrEqual(container.y - tolerance);
  expect(child.x + child.width, 'right edge inside').toBeLessThanOrEqual(container.x + container.width + tolerance);
  expect(child.y + child.height, 'bottom edge inside').toBeLessThanOrEqual(container.y + container.height + tolerance);
}

/** `inner` lies inside `outer` horizontally. */
export async function expectContainedHorizontally(inner: Locator | Box, outer: Locator | Box): Promise<void> {
  const [child, container] = await Promise.all([boxOf(inner), boxOf(outer)]);
  expect(child.x, 'left edge inside').toBeGreaterThanOrEqual(container.x - tolerance);
  expect(child.x + child.width, 'right edge inside').toBeLessThanOrEqual(container.x + container.width + tolerance);
}

/** Two elements can sit beside or below one another without overlapping. */
export async function expectDisjoint(first: Locator | Box, second: Locator | Box): Promise<void> {
  const [a, b] = await Promise.all([boxOf(first), boxOf(second)]);
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  expect(Math.min(overlapX, overlapY), 'overlap on both axes').toBeLessThanOrEqual(0);
}

/** Two boxes share an edge or axis within a pixel. */
export function expectAligned(
  first: Box,
  second: Box,
  axis: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY',
): void {
  const read = (box: Box) => {
    switch (axis) {
      case 'left': return box.x;
      case 'right': return box.x + box.width;
      case 'top': return box.y;
      case 'bottom': return box.y + box.height;
      case 'centerX': return box.x + box.width / 2;
      case 'centerY': return box.y + box.height / 2;
    }
  };
  expect(Math.abs(read(first) - read(second)), `${axis} aligned`).toBeLessThanOrEqual(tolerance);
}

/** `upper` ends at or above where `lower` starts. */
export function expectAbove(upper: Box, lower: Box): void {
  expect(upper.y + upper.height, 'ends above').toBeLessThanOrEqual(lower.y + tolerance);
}

/**
 * A length design token, such as `--control-block-size-mobile`, resolved to CSS pixels on the page, so a
 * size check follows the token instead of pinning its value.
 */
export async function tokenLength(page: Page, property: `--${string}`): Promise<number> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute;visibility:hidden;block-size:var(${name})`;
    // `appendChild`, not `append`: with Workers types loaded, `Element.append` is HTMLRewriter's.
    document.body.appendChild(probe);
    const length = probe.getBoundingClientRect().height;
    probe.remove();
    return length;
  }, property);
}
