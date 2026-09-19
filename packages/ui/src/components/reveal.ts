'use client';

import { useEffect, useState, type CSSProperties } from 'react';

/**
 * 揭示时间线的唯一来源:wiki 的画廊与 workshop 的目录共用同一套错落与窗口。
 * `reveal.css` 只消费这里注入的自定义属性,不写毫秒字面量;揭示窗口由同一组常量
 * 推导,调整动画不会留下两处待同步的值。
 */
const REVEAL_STAGGER_STEP_MS = 30;
const REVEAL_STAGGER_CAP_MS = 240;
const REVEAL_RISE_MS = 420;
const REVEAL_SKELETON_EXIT_DELAY_MS = 100;
const REVEAL_SKELETON_EXIT_MS = 300;
const REVEAL_PROGRESS_MS = 280;
/** 最慢的卡片动画结束后留出的静止余量,随后移除状态类。 */
const REVEAL_SETTLE_MARGIN_MS = 240;

/**
 * 揭示窗口 = max(卡片错落上浮, 骨架淡出, 进度线走满) + 余量;窗口结束后状态类移除,
 * 之后的筛选、排序与滚动重挂载不再回放入场。导出的原因只有一个:测试要断言这个
 * 窗口的值,而不是把 900 抄一遍。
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

type RevealTimingStyle = CSSProperties & Readonly<{
  '--reveal-rise-ms': string;
  '--reveal-skeleton-delay-ms': string;
  '--reveal-skeleton-exit-ms': string;
  '--reveal-progress-ms': string;
}>;

/** 注入到承载 `c-reveal-completing` 的容器上,与 reveal.css 的揭示规则一一对应。 */
export const REVEAL_TIMINGS: RevealTimingStyle = Object.freeze({
  '--reveal-rise-ms': `${REVEAL_RISE_MS}ms`,
  '--reveal-skeleton-delay-ms': `${REVEAL_SKELETON_EXIT_DELAY_MS}ms`,
  '--reveal-skeleton-exit-ms': `${REVEAL_SKELETON_EXIT_MS}ms`,
  '--reveal-progress-ms': `${REVEAL_PROGRESS_MS}ms`,
});

export type RevealPhase = 'pending' | 'revealing' | 'settled';

/**
 * 揭示窗口的状态类:两个 app 挂在各自的容器上(wiki 是页面根、workshop 是叠层容器),
 * `reveal.css` 的同名规则消费它。改动这里就必须同步改那条规则。
 */
export const REVEAL_STATE_CLASS = 'c-reveal-completing';

/**
 * 揭示相位机。等待信号可以再次变真(挂载后再次等待),那时回到 `pending`、就绪后再走
 * 一次同样的揭示;挂载时无需等待(纯客户端路由返回)直接 `settled`,不凭空播动画。
 *
 * 等待信号在渲染期同步跟进:放在渲染期是为了让内容显隐与状态类落在同一帧,骨架不会
 * 先消失再淡出。
 */
export function useRevealPhase(pending: boolean): RevealPhase {
  const [phase, setPhase] = useState<RevealPhase>(() => (pending ? 'pending' : 'settled'));
  const [previousPending, setPreviousPending] = useState(pending);
  if (previousPending !== pending) {
    setPreviousPending(pending);
    setPhase((current) => (
      pending ? 'pending' : current === 'pending' ? 'revealing' : current
    ));
  }

  useEffect(() => {
    if (phase !== 'revealing') return undefined;
    const timer = window.setTimeout(() => setPhase('settled'), REVEAL_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return phase;
}
