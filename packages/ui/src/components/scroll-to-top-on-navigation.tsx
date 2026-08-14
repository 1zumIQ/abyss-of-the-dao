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
   * 的场景:URL 与历史条目都会变化,但背景页面必须保持滚动位置,
   * 且页面会立即挂载 `role="dialog"` 浮层——用浮层存在与否区分
   * "新页面导航"与"背景之上打开浮层"。
   */
  skipWhenSelector?: string;
};

// TypeScript 5.9 的 lib.dom 尚未收录 Navigation 接口,这里声明组件用到的子集。
type NavigationLike = {
  readonly currentEntry: { readonly key: string } | null;
  entries(): ReadonlyArray<{ readonly key: string }>;
};

function windowNavigation(): NavigationLike | undefined {
  return (window as Window & { navigation?: NavigationLike }).navigation;
}

/**
 * App Router 16 在导航进入已被预取的静态页面(cache 命中、未创建新 segment)
 * 时不会重置窗口滚动,导致新页面继承旧页面的滚动位置。此组件在 SPA push
 * 导航后把窗口同步滚回顶部;浏览器回退/前进的滚动恢复由 Next.js 负责,
 * 组件不干预。
 *
 * push 与历史遍历的区分:优先使用 Navigation API(现代浏览器全部支持)的
 * 历史条目 key——push 创建新条目(key 从未见过),回退/前进回到既有条目
 * (key 已见),replace 保持当前条目(key 不变)。因此"打开 modal 后关闭
 * (回退)再 push"这类截断 forward 链、`history.length` 持平的导航也能
 * 正确识别为 push。
 *
 * 无 Navigation API 时(旧浏览器、jsdom 测试环境)回退到 `history.length`
 * 启发式:长度变化即 push;回退/前进/replace 不改变长度,但"回退恰 1 级后
 * 再次 push"会截断 forward 链使长度持平,与前进在信息论上不可区分,
 * 保持不滚动、交由 Next.js 处理(该残留仅存在于无 Navigation API 的环境)。
 */
export function ScrollToTopOnNavigation({
  skipPathnamePrefixes,
  skipWhenSelector,
}: ScrollToTopOnNavigationProps) {
  const pathname = usePathname();
  const previousPathnameRef = useRef(pathname);
  const historyLengthRef = useRef(0);
  const seenEntryKeysRef = useRef(new Set<string>());

  useEffect(() => {
    historyLengthRef.current = window.history.length;
    // 挂载时并入当前会话历史的全部条目 key:挂载前(如刷新前)创建的条目
    // 同样是"既有条目",回退到它们属于历史遍历,不应滚动。
    const navigation = windowNavigation();
    if (navigation) {
      for (const entry of navigation.entries()) {
        if (entry.key) seenEntryKeysRef.current.add(entry.key);
      }
    }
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

    // 先判定"是否新建历史条目(push)"并同步检测状态,再应用跳过规则:
    // 被跳过的导航(如打开 modal)同样会创建新条目,必须记录其 key,
    // 否则关闭 modal 后的回退会被误判为 push 而滚顶。
    const navigation = windowNavigation();
    let isNewHistoryEntry: boolean;
    if (navigation?.currentEntry) {
      const key = navigation.currentEntry.key;
      const seenKeys = seenEntryKeysRef.current;
      isNewHistoryEntry = !seenKeys.has(key);
      for (const entry of navigation.entries()) {
        if (entry.key) seenKeys.add(entry.key);
      }
    } else {
      const historyLength = window.history.length;
      isNewHistoryEntry = historyLength !== historyLengthRef.current;
      historyLengthRef.current = historyLength;
    }
    if (!isNewHistoryEntry) return;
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
