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
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-assets`}
      aria-labelledby={`${regionId}-assets-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-assets-title`}>图片资源</h2>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ul className="c-pub-entry-list">
        {page.items.map((asset) => (
          <li className="c-pub-entry" key={asset.assetId}>
            <div className="c-pub-entry__row">
              <strong className="c-pub-entry__label">{asset.label}</strong>
              <code className="c-pub-entry__id">{asset.path}</code>
              <small className="c-pub-entry__size">
                {asset.width} × {asset.height} · {formatBytes(asset.byteLength)}
              </small>
            </div>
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
