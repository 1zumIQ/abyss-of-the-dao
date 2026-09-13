export type MasonryFrame = { x: number; y: number; width: number; height: number };
export type MasonryMotion = { frame: MasonryFrame; animation: Animation };
export const MASONRY_REFLOW_INTERVAL = 150;
export const MASONRY_REFLOW_DURATION = 320;

export function captureMasonryFrames(grid: HTMLElement): Map<HTMLElement, MasonryFrame> {
  const origin = grid.getBoundingClientRect();
  return new Map(Array.from(grid.querySelectorAll<HTMLElement>('.c-directory-masonry__item'), (element) => {
    const rect = element.getBoundingClientRect();
    return [element, { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }];
  }));
}

/** Read all current visual positions before cancelling/writing any animation.
 * Retargeting from those positions keeps a reversal continuous. Only transforms
 * animate; actual card widths and measured heights change once per layout. */
export function animateMasonryFrames(
  grid: HTMLElement,
  targets: { element: HTMLElement; x: number; y: number; width: number }[],
  previous: Map<HTMLElement, MasonryFrame> | null,
  motions: Map<HTMLElement, MasonryMotion>,
): void {
  const origin = grid.getBoundingClientRect();
  const changes = targets.flatMap(({ element, ...target }) => {
    const frame = { ...target, height: element.offsetHeight };
    const running = motions.get(element);
    if (running && Object.keys(frame).every((key) => (
      Math.abs(frame[key as keyof MasonryFrame] - running.frame[key as keyof MasonryFrame]) < 0.5
    ))) return [];
    const rect = running ? element.getBoundingClientRect() : null;
    const from = previous?.get(element) ?? (rect
      ? { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }
      : null);
    return [{ element, frame, from, running }];
  });
  for (const { element, frame, from, running } of changes) {
    if (typeof element.animate !== 'function') continue;
    running?.animation.cancel();
    if (!from) {
      if (previous) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      continue;
    }
    const animation = element.animate([
      { transform: `translate(${from.x}px, ${from.y}px) scale(${from.width / frame.width}, ${from.height / Math.max(1, frame.height)})` },
      { transform: `translate(${frame.x}px, ${frame.y}px) scale(1)` },
    ], { duration: MASONRY_REFLOW_DURATION, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
    motions.set(element, { frame, animation });
    void animation.finished.then(() => {
      if (motions.get(element)?.animation !== animation) return;
      motions.delete(element);
      animation.cancel();
    }).catch(() => undefined);
  }
  for (const [element, motion] of motions) {
    if (!element.isConnected) {
      motion.animation.cancel();
      motions.delete(element);
    }
  }
}
