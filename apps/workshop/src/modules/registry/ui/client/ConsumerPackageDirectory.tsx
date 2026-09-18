'use client';

import { useMemo, type ReactNode } from 'react';

import { DirectorySortMenuContent } from './DirectorySortMenuSlot';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import type { PublicDirectorySort } from '@/modules/registry/domain/directory-sort';

import { DirectorySortControl } from './DirectorySortControl';
import { DirectoryOrderReveal } from './DirectoryOrderReveal';
import { useDirectoryOrderPending, useDirectorySortedItems } from './use-directory-sort';
import { usePackageDownloadCounts } from './use-package-download-counts';
import { VirtualizedPackageGrid } from './VirtualizedPackageGrid';

export interface ConsumerPackageDirectoryProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  sort: PublicDirectorySort;
  onSortChange: (sort: PublicDirectorySort) => void;
  collectionPending?: boolean;
  layout?: 'list' | 'gallery';
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyPending?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** 完整目录续读的加载/失败状态,渲染在列表之后。 */
  loadStatus?: ReactNode;
  status?: ReactNode;
  headingActions?: ReactNode;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片操作区下方的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

/**
 * 消费者 package 目录的唯一组合入口：同一页 items 同时决定批量下载量读取、
 * 排序、空态以及静态/虚拟化列表，页面不再分别组装这些行为。
 */
export function ConsumerPackageDirectory<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  layout = 'list',
  sort,
  onSortChange,
  collectionPending = false,
  title,
  titleId,
  hasActiveFilters = false,
  emptyPending = false,
  emptyTitle = '公开目录还没有内容',
  emptyDescription = '首个通过审核并完成发布的版本会出现在这里。',
  loadStatus,
  status,
  headingActions,
  showPublisher = true,
  renderAction,
  renderStatus,
}: ConsumerPackageDirectoryProps<Item>) {
  const packageIds = useMemo(
    () => items.map(({ packageId }) => packageId),
    [items],
  );
  const { counts: downloadCounts, failed: countsFailed, retry: retryCounts } = usePackageDownloadCounts(packageIds);

  const sortedItems = useDirectorySortedItems(items, sort, downloadCounts);
  const orderPending = useDirectoryOrderPending();
  const downloadsSortPending = downloadCounts === null || collectionPending;

  // 水合帧的内容分支必须与排序无关:ISR 壳按默认状态烘焙,任何 sort 相关的
  // 分支选择(下载量等待态)都要等展示顺序就绪后再生效,否则深链会水合失配。
  const grid = (
    <DirectoryOrderReveal orderPending={orderPending}>
      <VirtualizedPackageGrid
        downloadCounts={downloadCounts}
        items={sortedItems}
        layout={layout}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    </DirectoryOrderReveal>
  );

  const content = items.length === 0
    ? emptyPending ? null : (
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
    : !orderPending && sort === 'downloads' && downloadsSortPending
      ? <div role={countsFailed ? 'alert' : 'status'} className="c-directory-load-status">
          {countsFailed ? <>下载量读取失败。<button type="button" className="c-button c-button--outline" onClick={retryCounts}>重试下载量</button></>
            : collectionPending ? '正在准备完整目录，可切换其他排序继续浏览。' : '正在读取下载量…'}
        </div>
      : grid;

  const sortControlProps = {
    sort,
    onSortChange,
    downloadsDisabled: collectionPending || (downloadCounts === null && !countsFailed),
    downloadsHint: collectionPending ? '完整目录加载后可排序' : '下载量暂不可用',
  };

  return (
    <section className="l-stack" aria-labelledby={titleId}>
      <div className={layout === 'gallery' ? 'c-pub-list-head c-pub-list-head--gallery' : 'c-pub-list-head'}>
        {headingActions}
        <h2 className="sr-only" id={titleId} tabIndex={-1}>{title}</h2>
        <DirectorySortControl {...sortControlProps} />
      </div>
      <DirectorySortMenuContent><DirectorySortControl {...sortControlProps} mobile /></DirectorySortMenuContent>
      {status}
      {content}
      {loadStatus}
    </section>
  );
}
