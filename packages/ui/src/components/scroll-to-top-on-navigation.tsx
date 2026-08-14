'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

export type ScrollToTopOnNavigationProps = {
  /**
   * 命中这些前缀的路径变化不滚动(任意一端命中即跳过)。用于显式
   * `scroll: false` 的导航(如 wiki 的 `/modal/*` 路由:打开、切换、关闭
   * 都必须保持背景滚动位置)。
   */
  skipPathnamePrefixes?: readonly string[];
  /**
   * 路径变化后 DOM 中存在匹配元素时不滚动。用于路由 modal(拦截路由)打开
   * 的场景:URL 与 history.length 都会变化,但背景页面必须保持滚动位置,
   * 且页面会立即挂载 `role="dialog"` 浮层——用浮层存在与否区分
   * "新页面导航"与"背景之上打开浮层"。
   */
  skipWhenSelector?: string;
};

/**
 * App Router 16 在导航进入已被预取的静态页面(cache 命中、未创建新 segment)
 * 时不会重置窗口滚动,导致新页面继承旧页面的滚动位置。此组件在 SPA
 * push 导航后把窗口同步滚回顶部;浏览器回退/前进的滚动恢复由 Next.js
 * 负责,组件不干预。
 *
 * push 与历史遍历的区分依据 `history.length`:回退/前进/replace 不改变
 * 长度(push 后回退会截断 forward 链,长度可能持平或减少——长度变化必为
 * push 导航,长度不变可能为回退/前进,也可能是一次恰被截断的回退后 push,
 * 后者与前进在信息论上不可区分,保持不滚动、交由 Next.js 处理)。
 */
export function ScrollToTopOnNavigation({
  skipPathnamePrefixes,
  skipWhenSelector,
}: ScrollToTopOnNavigationProps) {
  const pathname = usePathname();
  const previousPathnameRef = useRef(pathname);
  const historyLengthRef = useRef(0);

  useEffect(() => {
    historyLengthRef.current = window.history.length;
  }, []);

  // hash 锚点导航(pathname 不变但 history.length +1)会让基线漂移,导致
  // 后续回退被误判为 push;历史遍历后同步基线。length 在回退/前进时不变,
  // 同步只校准,不改变"长度变化即 push"的判定。
  useEffect(() => {
    const syncHistoryLength = () => {
      historyLengthRef.current = window.history.length;
    };
    window.addEventListener('hashchange', syncHistoryLength);
    window.addEventListener('popstate', syncHistoryLength);
    return () => {
      window.removeEventListener('hashchange', syncHistoryLength);
      window.removeEventListener('popstate', syncHistoryLength);
    };
  }, []);

  useEffect(() => {
    const previousPathname = previousPathnameRef.current;
    previousPathnameRef.current = pathname;
    if (pathname === previousPathname) return;
    const historyLength = window.history.length;
    const isPushNavigation = historyLength !== historyLengthRef.current;
    historyLengthRef.current = historyLength;
    if (!isPushNavigation) return;
    if (
      skipPathnamePrefixes?.some(
        (prefix) => previousPathname.startsWith(prefix) || pathname.startsWith(prefix),
      )
    ) {
      return;
    }
    if (skipWhenSelector && document.querySelector(skipWhenSelector)) return;
    // 'instant' 显式覆盖 CSS scroll-behavior:smooth,保证同步归零,
    // 不与 App Router / window virtualizer 的滚动处理竞争。
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, skipPathnamePrefixes, skipWhenSelector]);

  return null;
}
