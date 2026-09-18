import type { CSSProperties } from 'react';

/**
 * 目录揭示时间线的唯一来源。masonry.css 的揭示规则只消费组件注入的自定义属性,
 * 不再各自写死毫秒数;揭示窗口由同一组常量推导,调整动画不会留下两处待同步的值。
 */
const REVEAL_STAGGER_STEP_MS = 30;
const REVEAL_STAGGER_CAP_MS = 240;
const REVEAL_RISE_MS = 420;
const REVEAL_SKELETON_EXIT_DELAY_MS = 100;
const REVEAL_SKELETON_EXIT_MS = 300;
const REVEAL_PROGRESS_MS = 280;
/** 最慢的卡片动画结束后留出的静止余量,随后卸载骨架。 */
const REVEAL_SETTLE_MARGIN_MS = 240;

/**
 * 揭示窗口 = max(卡片错落上浮, 骨架淡出, 进度线走满) + 余量;窗口结束后骨架
 * 卸载、`--completing` 移除,后续的筛选与滚动重挂载不再回放入场。
 */
export const REVEAL_WINDOW_MS = Math.max(
  REVEAL_STAGGER_CAP_MS + REVEAL_RISE_MS,
  REVEAL_SKELETON_EXIT_DELAY_MS + REVEAL_SKELETON_EXIT_MS,
  REVEAL_PROGRESS_MS,
) + REVEAL_SETTLE_MARGIN_MS;

/** 卡片错落延迟:按 index 递增、封顶。 */
export function revealDelayMs(index: number): string {
  return `${Math.min(index * REVEAL_STAGGER_STEP_MS, REVEAL_STAGGER_CAP_MS)}ms`;
}

type DirectoryOrderRevealStyle = CSSProperties & Readonly<{
  '--reveal-rise-ms': string;
  '--reveal-skeleton-delay-ms': string;
  '--reveal-skeleton-exit-ms': string;
  '--reveal-progress-ms': string;
}>;

/** 注入到 `.c-directory-order` 的动画时长,与 masonry.css 的揭示规则一一对应。 */
export const DIRECTORY_ORDER_REVEAL_TIMINGS: DirectoryOrderRevealStyle = Object.freeze({
  '--reveal-rise-ms': `${REVEAL_RISE_MS}ms`,
  '--reveal-skeleton-delay-ms': `${REVEAL_SKELETON_EXIT_DELAY_MS}ms`,
  '--reveal-skeleton-exit-ms': `${REVEAL_SKELETON_EXIT_MS}ms`,
  '--reveal-progress-ms': `${REVEAL_PROGRESS_MS}ms`,
});
