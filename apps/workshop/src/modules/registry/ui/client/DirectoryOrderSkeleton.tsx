'use client';

/** 与 VirtualizedPackageMasonry 的首屏初始窗口同数量,保证揭示时布局对齐。 */
const SKELETON_TILE_COUNT = 12;

/**
 * 随机序就绪前的目录骨架:金色发丝进度线加错落微光瓦片。纯展示组件,
 * pending 与淡出两种状态都由外层 `.c-directory-order--completing` 类驱动。
 */
export function DirectoryOrderSkeleton({ exiting }: Readonly<{ exiting: boolean }>) {
  return (
    <div
      className="c-directory-order__skeleton"
      role="status"
      aria-hidden={exiting || undefined}
    >
      <div className="c-directory-order__progress" aria-hidden="true" />
      <div
        className="c-directory-masonry__initial c-directory-order__tiles"
        aria-hidden="true"
      >
        {Array.from({ length: SKELETON_TILE_COUNT }, (_, index) => (
          <div className="c-directory-order__tile" key={index}>
            <div className="c-skeleton c-directory-order__tile-media" />
            <div className="c-skeleton c-directory-order__tile-line" />
            <div className="c-skeleton c-directory-order__tile-line c-directory-order__tile-line--short" />
          </div>
        ))}
      </div>
      <span className="sr-only">正在整理目录内容</span>
    </div>
  );
}
