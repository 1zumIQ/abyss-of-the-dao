'use client';

import {
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  type ConsumerReleaseAssetPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { formatBytes } from '@/modules/registry/domain/presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';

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
    <section className="c-pub-content__section" aria-labelledby={`${regionId}-assets`}>
      <div className="c-pub-content__section-head">
        <h3 id={`${regionId}-assets`}>图片资源</h3>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ul className="c-pub-content__assets">
        {page.items.map((asset) => (
          <li key={asset.assetId}>
            <strong>{asset.label}</strong>
            <code>{asset.path}</code>
            <small>
              {asset.width} × {asset.height} · {formatBytes(asset.byteLength)}
            </small>
          </li>
        ))}
      </ul>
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
