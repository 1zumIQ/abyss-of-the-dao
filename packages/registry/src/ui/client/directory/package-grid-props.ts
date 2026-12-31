import type { ReactNode } from 'react';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';

export interface PackageGridProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  downloadCounts: ReadonlyMap<string, number> | null;
  /** Cards of an order that is about to be replaced load no cover images. */
  deferCovers?: boolean;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** Installation status below card actions. */
  renderStatus?: (item: Item) => ReactNode;
}
