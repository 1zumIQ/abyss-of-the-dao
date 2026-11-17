import type { Page } from '@playwright/test';

/**
 * Waits until the page has nothing left to do on its own: finite animations
 * have finished, the main thread has gone idle twice (React commits, effects
 * and idle-time work such as viewport prefetch have run) and two frames have
 * painted. Use it before asserting that something did not happen.
 */
export async function waitForSettledPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const idle = () => new Promise<void>((resolve) => { requestIdleCallback(() => resolve(), { timeout: 1_000 }); });
    const running = () => document.getAnimations().filter((animation) => (
      animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity
    ));
    // Work that just committed can start further animations; settle until none remain.
    for (let pass = 0; pass < 5; pass += 1) {
      await idle();
      const animations = running();
      if (animations.length === 0) break;
      await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
    }
    await idle();
    await new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); });
  });
}

/** Resolves after `count` frames have painted, to pace input between frames. */
export async function nextFrames(page: Page, count = 1): Promise<void> {
  await page.evaluate(async (frames) => {
    for (let frame = 0; frame < frames; frame += 1) {
      await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
    }
  }, count);
}
