'use client';

import { useMemo, type CSSProperties, type ReactNode } from 'react';

import { DirectorySortMenuContent } from './DirectorySortMenuSlot';
import { Clock3, Download } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@daoyuan/ui/toggle-group';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';

import { usePackageDownloadCounts } from './use-package-download-counts';
import { VirtualizedPackageGrid } from './VirtualizedPackageGrid';

export interface ConsumerPackageDirectoryProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  sortable?: boolean;
  sort?: 'latest' | 'downloads';
  onSortChange?: (sort: 'latest' | 'downloads') => void;
  collectionPending?: boolean;
  layout?: 'list' | 'gallery';
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyPending?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  pagination?: ReactNode;
  status?: ReactNode;
  headingActions?: ReactNode;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片操作区下方的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

function DirectorySortControl({ sort, onSortChange, disabled, title, mobile = false }: {
  sort: 'latest' | 'downloads';
  onSortChange?: (sort: 'latest' | 'downloads') => void;
  disabled: boolean;
  title: string;
  mobile?: boolean;
}) {
  return <ToggleGroup type="single" value={sort} aria-label="目录排序"
    style={{ '--sort-control-count': 2, '--sort-control-index': sort === 'latest' ? 0 : 1 } as CSSProperties}
    className={`c-icon-segment c-directory-sort c-directory-sort--${mobile ? 'mobile' : 'desktop'}`}
    onValueChange={(value) => { if (value === 'latest' || value === 'downloads') onSortChange?.(value); }}>
    <ToggleGroupItem value="latest" className="c-icon-segment__option" aria-label="最新发布" title="最新发布"><Clock3 aria-hidden="true" /></ToggleGroupItem>
    <ToggleGroupItem value="downloads" className="c-icon-segment__option" aria-label="下载量" disabled={disabled} title={title}><Download aria-hidden="true" /></ToggleGroupItem>
  </ToggleGroup>;
}

/**
 * 消费者 package 目录的唯一组合入口：同一页 items 同时决定批量下载量读取、
 * 空态以及静态/虚拟化列表，页面不再分别组装这些行为。
 */
export function ConsumerPackageDirectory<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  layout = 'list',
  sortable = false,
  sort = 'latest',
  onSortChange,
  collectionPending = false,
  title,
  titleId,
  hasActiveFilters = false,
  emptyPending = false,
  emptyTitle = '公开目录还没有内容',
  emptyDescription = '首个通过审核并完成发布的版本会出现在这里。',
  pagination,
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

  const sortedItems = useMemo(() => sortable && sort === 'downloads' && downloadCounts
    ? [...items].sort((left, right) => (downloadCounts.get(right.packageId) ?? 0) - (downloadCounts.get(left.packageId) ?? 0))
    : items, [downloadCounts, items, sort, sortable]);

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
    : sortable && sort === 'downloads' && (downloadCounts === null || collectionPending)
      ? <div role={countsFailed ? 'alert' : 'status'} className="c-directory-load-status">
          {countsFailed ? <>下载量读取失败。<button type="button" className="c-button c-button--outline" onClick={retryCounts}>重试下载量</button></>
            : collectionPending ? '正在准备完整目录，可切换最新发布继续浏览。' : '正在读取下载量…'}
        </div>
      : (
      <VirtualizedPackageGrid
        downloadCounts={downloadCounts}
        items={sortedItems}
        layout={layout}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    );

  const sortControlProps = {
    sort, onSortChange,
    disabled: collectionPending || (downloadCounts === null && !countsFailed),
    title: collectionPending ? '完整目录加载后可排序' : downloadCounts === null ? '下载量暂不可用' : '按下载量从高到低',
  };

  return (
    <section className="l-stack" aria-labelledby={titleId}>
      <div className={layout === 'gallery' ? 'c-pub-list-head c-pub-list-head--gallery' : 'c-pub-list-head'}>
        {headingActions}
        <h2 className={sortable ? 'sr-only' : undefined} id={titleId} tabIndex={-1}>{title}</h2>
        {sortable ? <DirectorySortControl {...sortControlProps} /> : <span className="c-pub-list-head__count">{items.length} 项</span>}
      </div>
      {sortable ? <DirectorySortMenuContent><DirectorySortControl {...sortControlProps} mobile /></DirectorySortMenuContent> : null}
      {status}
      {content}
      {pagination}
    </section>
  );
}
