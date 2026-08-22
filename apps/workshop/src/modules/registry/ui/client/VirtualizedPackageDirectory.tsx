'use client';

import type { ReactNode } from 'react';

import type { PublicPackageListItemV2 } from '@/modules/registry/domain/contracts';
import { PackageDirectory } from '@/modules/registry/ui/PackageDirectory';

import { VirtualizedPackageGrid } from './VirtualizedPackageGrid';

export interface VirtualizedPackageDirectoryProps<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
> {
  items: readonly Item[];
  hasActiveFilters?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片标题行右端的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

/**
 * 客户端目录列表:空态复用 browser-safe 的 PackageDirectory,
 * 非空时切换为窗口虚拟滚动栅格(ui 区域为 browser-safe,
 * 虚拟滚动依赖 React hooks,只能放在 ui/client 区域)。
 */
export function VirtualizedPackageDirectory<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
>({
  items,
  hasActiveFilters = false,
  emptyTitle,
  emptyDescription,
  showPublisher = true,
  renderAction,
  renderStatus,
}: VirtualizedPackageDirectoryProps<Item>) {
  if (items.length === 0) {
    return (
      <PackageDirectory
        items={items}
        hasActiveFilters={hasActiveFilters}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        renderStatus={renderStatus}
      />
    );
  }

  return (
    <VirtualizedPackageGrid
      items={items}
      renderAction={renderAction}
      renderStatus={renderStatus}
      showPublisher={showPublisher}
    />
  );
}
