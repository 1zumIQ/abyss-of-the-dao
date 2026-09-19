'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { INITIAL_VISIBLE_ITEMS } from './VirtualizedPackageMasonry';
import { readDirectoryGridGeometry } from './directory-grid-geometry';
import { resolveDirectorySkeletonTiles } from './directory-order-skeleton-tiles';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * 顺序就绪前的目录骨架:金色发丝进度线加错落微光瓦片(微光与进度线来自
 * `@daoyuan/ui` 的共享原语)。pending 与淡出两种状态都由外层 `c-reveal-completing`
 * 类驱动;`label` 说明这次等待的原因(整理目录内容 / 读取下载量 / 续读完整目录)。
 * 瓦片数按首屏算出(见下方 hook),其余不依赖数据。
 */
export function DirectoryOrderSkeleton({
  exiting,
  itemCount,
  label = '正在整理目录内容',
}: Readonly<{ exiting: boolean; itemCount: number; label?: string }>) {
  const tilesRef = useRef<HTMLDivElement | null>(null);
  const tileCount = useDirectorySkeletonTiles(tilesRef, itemCount);

  return (
    <div
      className="c-directory-order__skeleton"
      role="status"
      aria-hidden={exiting || undefined}
    >
      <div className="c-reveal-progress c-directory-order__progress" aria-hidden="true" />
      <div
        ref={tilesRef}
        className="c-directory-masonry__initial c-directory-order__tiles"
        aria-hidden="true"
      >
        {Array.from({ length: tileCount }, (_, index) => (
          <div className="c-directory-order__tile" key={index}>
            <div className="c-skeleton c-directory-order__tile-media" />
            <div className="c-skeleton c-directory-order__tile-line" />
            <div className="c-skeleton c-directory-order__tile-line c-directory-order__tile-line--short" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

/**
 * 瓦片数跟着首屏走:水合帧之前只能用瀑布流在量到几何前的静态窗口常量,水合后立刻
 * (布局 effect,首帧之前)换成按真实盒子与视口算出的覆盖数,并在盒子或视口变化时重算。
 * 目录里没有那么多条目时以条目数封顶,免得小结果集被骨架撑长。
 */
function useDirectorySkeletonTiles(
  tilesRef: RefObject<HTMLDivElement | null>,
  itemCount: number,
): number {
  const [tileCount, setTileCount] = useState(() => Math.min(itemCount, INITIAL_VISIBLE_ITEMS));

  useBrowserLayoutEffect(() => {
    const element = tilesRef.current;
    if (!element) return undefined;
    const update = () => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0) return;
      const tileHeights = Array.from(element.children, (tile) => tile.getBoundingClientRect().height)
        .filter((height) => height > 0);
      if (tileHeights.length === 0) return;
      setTileCount(resolveDirectorySkeletonTiles({
        columns: readDirectoryGridGeometry(element, bounds.width).columns,
        // 读者可能已经滚过骨架顶边,那时最多也只补满一屏。
        firstScreenHeightPx: window.innerHeight - Math.max(0, bounds.top),
        itemCount,
        minTileHeightPx: Math.min(...tileHeights),
      }));
    };

    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    window.addEventListener('resize', update);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [itemCount, tilesRef]);

  return Math.min(itemCount, tileCount);
}
