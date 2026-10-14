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
  /** Installation status below card actions. */
  renderStatus?: (item: Item) => ReactNode;
}
