'use client';

import {
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  type ConsumerReleaseAssetPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';
import { ReleaseImageGallery } from './ReleaseImageGallery';

export function ConsumerReleaseAssetsSection({
  onPage,
  page,
  pending,
  regionId,
}: Readonly<{
  onPage(offset: number): void;
  page: ConsumerReleaseAssetPageV1;
  pending: boolean;
  regionId: string;
}>) {
  return (
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-assets`}
      aria-labelledby={`${regionId}-assets-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-assets-title`}>图片资源</h2>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ReleaseImageGallery
        images={page.items.map((asset) => ({
          url: asset.url,
          label: asset.label,
          width: asset.width,
          height: asset.height,
        }))}
      />
      <ConsumerReleaseInventoryPager
        currentEnd={page.offset + page.items.length}
        nextOffset={page.nextOffset}
        pending={pending}
        previousAvailable={page.offset > 0}
        totalCount={page.totalCount}
        onPrevious={() => onPage(Math.max(
          0,
          page.offset - CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
        ))}
        onNext={() => {
          if (page.nextOffset !== null) onPage(page.nextOffset);
        }}
      />
    </section>
  );
}
