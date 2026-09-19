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
  /** 完整目录续读仍在加载:随机排序要等集合到齐才揭示,下载量排序要等完整目录。 */
  collectionLoading?: boolean;
  /** 完整目录续读失败:下载量排序保持阻断(部分排名会把缺项当成 0),随机排序揭示部分集合。 */
  collectionFailed?: boolean;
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
  collectionLoading = false,
  collectionFailed = false,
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
  const collectionPending = collectionLoading || collectionFailed;
  const downloadsSortPending = downloadCounts === null || collectionPending;
  // 下载量排序需要完整目录的计数,读不到之前不能展示(缺项会被当成 0 参与排名)。
  // 阻断与"随机序未就绪"是同一件事:展示顺序还不是最终顺序,因此复用同一个揭示
  // ——网格保持挂载但在 hidden 下,骨架替代绘制,解除后再走一次揭示。失败是另一种
  // 状态:它不是加载中,继续用可见的 alert + 重试替换网格。
  const rankingPending = sort === 'downloads' && downloadsSortPending;
  // 稳定随机对任意子集给出同一总序,但完整集合到齐之前排列不是最终排列:续读会把
  // 新条目按分数插到可见卡片之前。这段等待与 seed 等待、下载量等待同属"顺序未最终
  // 确定",交给同一个揭示;计数失败不得旁路它——随机排序不消费计数,两者无关。
  const insertionPending = sort === 'random' && collectionLoading;
  const displayPending = orderPending || insertionPending || (rankingPending && !countsFailed);

  const grid = (
    <DirectoryOrderReveal
      orderPending={displayPending}
      itemCount={sortedItems.length}
      // 水合帧的文案必须与 ISR 壳一致(壳只烘焙默认排序),所以排序相关的等待原因
      // 只在展示顺序就绪后才换上;之前用通用的「正在整理目录内容」。
      label={!orderPending && rankingPending
        ? (collectionPending ? '正在准备完整目录，可切换其他排序继续浏览。' : '正在读取下载量…')
        : undefined}
    >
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
    // `!orderPending` 是结构层面的水合保证:水合帧(seed 未就绪)永远走揭示分支,
    // 与排序无关,失败分支只在展示顺序就绪后才可能出现。
    : !orderPending && rankingPending && countsFailed
      ? <div role="alert" className="c-directory-load-status">
          下载量读取失败。<button type="button" className="c-button c-button--outline" onClick={retryCounts}>重试下载量</button>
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
