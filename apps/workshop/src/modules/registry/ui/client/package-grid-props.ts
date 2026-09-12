import type { ReactNode } from 'react';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';

export interface PackageGridProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  layout?: 'list' | 'gallery';
  downloadCounts: ReadonlyMap<string, number> | null;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** 卡片操作区下方的安装状态。 */
  renderStatus?: (item: Item) => ReactNode;
}

