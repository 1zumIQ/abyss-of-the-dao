'use client';

import { INITIAL_VISIBLE_ITEMS } from './VirtualizedPackageMasonry';

/**
 * 顺序就绪前的目录骨架:金色发丝进度线加错落微光瓦片。纯展示组件,
 * pending 与淡出两种状态都由外层 `.c-directory-order--completing` 类驱动;
 * `label` 说明这次等待的原因(整理目录内容 / 读取下载量 / 续读完整目录)。
 */
export function DirectoryOrderSkeleton({
  exiting,
  label = '正在整理目录内容',
}: Readonly<{ exiting: boolean; label?: string }>) {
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
        {Array.from({ length: INITIAL_VISIBLE_ITEMS }, (_, index) => (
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
