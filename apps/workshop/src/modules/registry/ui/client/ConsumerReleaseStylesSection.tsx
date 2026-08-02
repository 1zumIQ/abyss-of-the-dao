'use client';

import {
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
  type ConsumerReleaseStyleDetailPageV1,
  type ConsumerReleaseStylePageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { formatBytes } from '@/modules/registry/domain/presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';
import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';

export function ConsumerReleaseStylesSection({
  detail,
  detailOffsetCount,
  onDetailHide,
  onDetailNext,
  onDetailPrevious,
  onDetailShow,
  onPage,
  page,
  pendingDetail,
  pendingPage,
  regionId,
}: Readonly<{
  detail: ConsumerReleaseStyleDetailPageV1 | null;
  detailOffsetCount: number;
  onDetailHide(): void;
  onDetailNext(): void;
  onDetailPrevious(): void;
  onDetailShow(path: string): void;
  onPage(offset: number): void;
  page: ConsumerReleaseStylePageV1;
  pendingDetail: boolean;
  pendingPage: boolean;
  regionId: string;
}>) {
  return (
    <section className="c-pub-content__section" aria-labelledby={`${regionId}-styles`}>
      <div className="c-pub-content__section-head">
        <h3 id={`${regionId}-styles`}>样式</h3>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ol className="c-pub-content__styles" start={page.offset + 1}>
        {page.items.map((style) => {
          const selected = detail?.path === style.path;
          return (
            <li key={style.path}>
              <span>第 {style.ordinal + 1} 项</span>
              <code>{style.path}</code>
              <small>{formatBytes(style.byteLength)}</small>
              <button
                className="c-button c-button--ghost c-button--sm"
                type="button"
                aria-expanded={selected}
                aria-controls={`${regionId}-style-detail`}
                disabled={pendingDetail}
                onClick={() => selected
                  ? onDetailHide()
                  : onDetailShow(style.path)}
              >
                {selected ? '收起 CSS' : '查看 CSS'}
              </button>
            </li>
          );
        })}
      </ol>
      <ConsumerReleaseInventoryPager
        currentEnd={page.offset + page.items.length}
        nextOffset={page.nextOffset}
        pending={pendingPage}
        previousAvailable={page.offset > 0}
        totalCount={page.totalCount}
        onPrevious={() => onPage(Math.max(
          0,
          page.offset - CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
        ))}
        onNext={() => {
          if (page.nextOffset !== null) onPage(page.nextOffset);
        }}
      />
      {detail ? (
        <div className="c-pub-content__detail" id={`${regionId}-style-detail`}>
          <div className="c-pub-content__section-head">
            <h4><code>{detail.path}</code></h4>
            <RegistryBadge tone="outline">CSS</RegistryBadge>
          </div>
          <ConsumerReleaseTextFragment
            caption={`样式代码，${formatBytes(detail.page.totalByteLength)}`}
            nextOffset={detail.page.nextOffset}
            pending={pendingDetail}
            previousAvailable={detailOffsetCount > 1}
            source={detail.page.source}
            onPrevious={onDetailPrevious}
            onNext={onDetailNext}
          />
        </div>
      ) : null}
    </section>
  );
}
