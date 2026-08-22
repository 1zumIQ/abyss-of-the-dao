import type { ReactNode } from 'react';

import type { PublicPackageListItemV2 } from '@/modules/registry/domain/contracts';

import { PackageCard } from './PackageCard';

export interface PackageDirectoryProps<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
> {
  items: readonly Item[];
  hasActiveFilters?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** 发布者详情页传 false:卡片不再重复页面顶部已有的作者署名。 */
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片标题行右端的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

export function PackageDirectory<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
>({
  items,
  hasActiveFilters = false,
  emptyTitle = '公开目录还没有内容',
  emptyDescription = '首个通过审核并完成发布的版本会出现在这里。',
  showPublisher = true,
  renderAction,
  renderStatus,
}: PackageDirectoryProps<Item>) {
  if (items.length === 0) {
    return (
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
    );
  }

  return (
    <section className="c-pub-grid" aria-label="公开内容">
      {items.map((item) => (
        <PackageCard
          action={renderAction?.(item)}
          item={item}
          key={item.packageId}
          showPublisher={showPublisher}
          status={renderStatus?.(item)}
        />
      ))}
    </section>
  );
}
