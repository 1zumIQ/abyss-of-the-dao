'use client';

import { memo } from 'react';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { PackageCard } from './PackageCard';
import type { PackageGridProps } from './directory/package-grid-props';
import { PackageFavoriteButton } from './favorites/PackageFavoriteButton';

type Props<Item extends PublicPackageListItemV1> = Pick<PackageGridProps<Item>,
  'deferCovers' | 'showPublisher' | 'renderAction' | 'renderStatus'> & {
  item: Item;
  downloadCount: number | null;
};

function MasonryPackageCardContent<Item extends PublicPackageListItemV1>({
  item, downloadCount, deferCovers, showPublisher, renderAction, renderStatus,
}: Props<Item>) {
  return <PackageCard item={item} downloadCount={downloadCount}
    deferCover={deferCovers} showPublisher={showPublisher} action={renderAction?.(item)} status={renderStatus?.(item)}
    favorite={<PackageFavoriteButton appearance="bookmark" packageId={item.packageId}
      displayName={item.latestRelease.displayName} />} />;
}

// Layout updates move wrappers; they must not rerender images, menus, or action
// factories whose inputs did not change. Preserve the generic item contract.
export const MasonryPackageCard = memo(MasonryPackageCardContent) as typeof MasonryPackageCardContent;
