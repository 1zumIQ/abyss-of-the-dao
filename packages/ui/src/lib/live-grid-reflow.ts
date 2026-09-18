import { holdGridReflow } from '@daoyuan/ui/grid-reflow';

export type GridFrame = { x: number; y: number; width: number; height: number };
export type GridMotion = { frame: GridFrame; animation: Animation };
export const GRID_REFLOW_INTERVAL = 150;
export const GRID_REFLOW_DURATION = 320;

/** Shared resize cadence and scroll guard. Layout and visible-item ownership
 * stay with each grid; neither observer nor animation interrupts input. */
export function observeGridResize(grid: HTMLElement, {
  measure, mediaQuery, onStart, onEnd,
}: {
  measure: (animate: boolean) => void;
  mediaQuery: string;
  onStart: () => void;
  onEnd: () => void;
}): () => void {
  let lastWidth = grid.getBoundingClientRect().width;
  let measureTimer: number | undefined;
  let settleTimer: number | undefined;
  let release: (() => void) | undefined;
  const end = () => {
    if (!release) return;
    onEnd();
    release();
    release = undefined;
  };
  const resize = () => {
    const width = grid.getBoundingClientRect().width;
    // 宽度变成零(被遮罩隐藏)或从零回来(重新可见)是显隐切换,不是重排:立即测量,
    // 不走延迟 + 动画的那条路。延迟会让虚拟化在隐藏期间按旧测量继续撑窗口(整份列表
    // 被挂载),也会让重新可见后的窗口迟迟不接管。
    if (width <= 0 || lastWidth <= 0) {
      lastWidth = width;
      end();
      measure(false);
      return;
    }
    if (Math.abs(width - lastWidth) < 0.5) {
      if (!release) measure(false);
      return;
    }
    lastWidth = width;
    if (!window.matchMedia?.(mediaQuery).matches) {
      measure(false);
      return;
    }
    if (!release) {
      release = holdGridReflow();
      onStart();
    }
    if (measureTimer === undefined) {
      measureTimer = window.setTimeout(() => {
        measureTimer = undefined;
        measure(true);
      }, GRID_REFLOW_INTERVAL);
    }
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(end, GRID_REFLOW_INTERVAL + GRID_REFLOW_DURATION + 80);
  };
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  observer?.observe(grid);
  if (grid.parentElement) observer?.observe(grid.parentElement);
  window.addEventListener('resize', resize);
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', resize);
    window.clearTimeout(measureTimer);
    window.clearTimeout(settleTimer);
    release?.();
  };
}

export function captureGridFrames(grid: HTMLElement, elements: Iterable<HTMLElement>): Map<string | HTMLElement, GridFrame> {
  const origin = grid.getBoundingClientRect();
  return new Map(Array.from(elements, (element) => {
    const rect = element.getBoundingClientRect();
    return [element.style.viewTransitionName || element, { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }];
  }));
}

/** Read all current visual positions before cancelling/writing any animation.
 * Retargeting from those positions keeps a reversal continuous. Only transforms
 * animate; actual card widths and measured heights change once per layout. */
export function animateGridFrames(
  grid: HTMLElement,
  targets: { element: HTMLElement; x: number; y: number; width: number; transformX?: number; transformY?: number }[],
  previous: Map<string | HTMLElement, GridFrame> | null,
  motions: Map<HTMLElement, GridMotion>,
): void {
  const origin = grid.getBoundingClientRect();
  const changes = targets.flatMap(({ element, transformX, transformY, ...target }) => {
    const frame = { ...target, height: element.offsetHeight };
    const running = motions.get(element);
    if (running && Object.keys(frame).every((key) => (
      Math.abs(frame[key as keyof GridFrame] - running.frame[key as keyof GridFrame]) < 0.5
    ))) return [];
    const rect = running ? element.getBoundingClientRect() : null;
    const from = previous?.get(element.style.viewTransitionName || element) ?? (rect
      ? { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }
      : null);
    return [{ element, frame, from, running, transformX: transformX ?? frame.x, transformY: transformY ?? frame.y }];
  });
  for (const { element, frame, from, running, transformX, transformY } of changes) {
    if (typeof element.animate !== 'function') continue;
    running?.animation.cancel();
    if (!from) {
      if (previous) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      continue;
    }
    const animation = element.animate([
      { transform: `translate(${transformX + from.x - frame.x}px, ${transformY + from.y - frame.y}px) scale(${from.width / frame.width}, ${from.height / Math.max(1, frame.height)})` },
      { transform: `translate(${transformX}px, ${transformY}px) scale(1)` },
    ], { duration: GRID_REFLOW_DURATION, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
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
