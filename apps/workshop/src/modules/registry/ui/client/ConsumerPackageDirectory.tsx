'use client';

import { useMemo, type ReactNode } from 'react';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';

import { usePackageDownloadCounts } from './use-package-download-counts';
import { VirtualizedPackageGrid } from './VirtualizedPackageGrid';

export interface ConsumerPackageDirectoryProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  pagination?: ReactNode;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片操作区下方的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

/**
 * 消费者 package 目录的唯一组合入口：同一页 items 同时决定批量下载量读取、
 * 空态以及静态/虚拟化列表，页面不再分别组装这些行为。
 */
export function ConsumerPackageDirectory<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  title,
  titleId,
  hasActiveFilters = false,
  emptyTitle = '公开目录还没有内容',
  emptyDescription = '首个通过审核并完成发布的版本会出现在这里。',
  pagination,
  showPublisher = true,
  renderAction,
  renderStatus,
}: ConsumerPackageDirectoryProps<Item>) {
  const packageIds = useMemo(
    () => items.map(({ packageId }) => packageId),
    [items],
  );
  const downloadCounts = usePackageDownloadCounts(packageIds);

  const content = items.length === 0
    ? (
      <section className="c-empty">
        <p className="c-empty__title">
          {hasActiveFilters ? '没有找到匹配的内容' : emptyTitle}
        </p>
        <p className="c-empty__description">
          {hasActiveFilters
            ? '试试更短的关键词，或清除筛选后查看全部内容。'
            : emptyDescription}
        </p>
      </section>
    )
    : (
      <VirtualizedPackageGrid
        downloadCounts={downloadCounts}
        items={items}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    );

  return (
    <section className="l-stack" aria-labelledby={titleId}>
      <div className="c-pub-list-head">
        <h2 id={titleId} tabIndex={-1}>{title}</h2>
        <span className="c-pub-list-head__count">{items.length} 项</span>
      </div>
      {content}
      {pagination}
    </section>
  );
}
