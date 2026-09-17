'use client';

import { Button } from '@daoyuan/ui/button';

import styles from './local-preview-visuals.module.css';

/** 条目分页的基准页容量:节点检查器与调整结果差异视图共用。 */
export const LOCAL_PREVIEW_ENTRY_PAGE_SIZE = 6;

export interface LocalPreviewEntryPagerProps {
  /** 分页导航的无障碍名称,例如「功能包条目分页」。 */
  label: string;
  /** 当前页码(从 0 开始),越界时收敛到最后一页。 */
  page: number;
  /** 当前页容量:检查器传入视口自适应页大小,差异视图使用基准页容量。 */
  pageSize: number;
  /** 条目总数。 */
  totalEntries: number;
  onPageChange(page: number): void;
}

/**
 * 条目分页控件:上一页 / 计数 / 下一页三段,计数带 aria-live 播报。
 * 计数沿用公开内容清单的「已显示至 X / Y」文案;条目只有一页(或没有条目)
 * 时不渲染,调用方无需自行判断。
 */
export function LocalPreviewEntryPager({
  label,
  onPageChange,
  page,
  pageSize,
  totalEntries,
}: Readonly<LocalPreviewEntryPagerProps>) {
  const pageCount = Math.max(1, Math.ceil(totalEntries / pageSize));
  if (pageCount <= 1) return null;
  const currentPage = Math.min(Math.max(page, 0), pageCount - 1);
  const shownEntries = Math.min(totalEntries, (currentPage + 1) * pageSize);
  return (
    <nav aria-label={label} className={styles.entryPager}>
      <Button
        disabled={currentPage === 0}
        onClick={() => onPageChange(currentPage - 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        上一页
      </Button>
      <span aria-live="polite" className={styles.entryPager__meta}>
        已显示至 <strong>{shownEntries}</strong> / {totalEntries}
      </span>
      <Button
        disabled={currentPage === pageCount - 1}
        onClick={() => onPageChange(currentPage + 1)}
        size="sm"
        type="button"
        variant="outline"
      >
        下一页
      </Button>
    </nav>
  );
}
