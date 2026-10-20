'use client';

import { memo } from 'react';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { PackageCard } from './PackageCard';
import type { PackageGridProps } from './directory/package-grid-props';

type Props<Item extends PublicPackageListItemV1> = Pick<PackageGridProps<Item>,
  'showPublisher' | 'renderAction' | 'renderStatus'> & {
  item: Item;
  downloadCount: number | null;
};

function MasonryPackageCardContent<Item extends PublicPackageListItemV1>({
  item, downloadCount, showPublisher, renderAction, renderStatus,
}: Props<Item>) {
  return <PackageCard item={item} layout="gallery" downloadCount={downloadCount}
    showPublisher={showPublisher} action={renderAction?.(item)} status={renderStatus?.(item)} />;
}

// Layout updates move wrappers; they must not rerender images, menus, or action
// factories whose inputs did not change. Preserve the generic item contract.
export const MasonryPackageCard = memo(MasonryPackageCardContent) as typeof MasonryPackageCardContent;
