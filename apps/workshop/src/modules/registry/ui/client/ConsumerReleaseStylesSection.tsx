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
  const detailRegionId = `${regionId}-style-detail`;
  return (
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-styles`}
      aria-labelledby={`${regionId}-styles-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-styles-title`}>样式</h2>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ol className="c-pub-entry-list" start={page.offset + 1}>
        {page.items.map((style) => {
          const selected = detail?.path === style.path;
          return (
            <li className="c-pub-entry" key={style.path}>
              <button
                className="c-pub-entry__toggle"
                type="button"
                aria-expanded={selected}
                aria-controls={detailRegionId}
                disabled={pendingDetail && !selected}
                onClick={() => selected
                  ? onDetailHide()
                  : onDetailShow(style.path)}
              >
                <span className="c-pub-entry__kind">第 {style.ordinal + 1} 项</span>
                <code className="c-pub-entry__id">{style.path}</code>
                <small className="c-pub-entry__size">
                  {formatBytes(style.byteLength)}
                </small>
                <span className="c-pub-entry__chevron" aria-hidden="true">›</span>
              </button>
              {/* selected 蕴含 detail 非空(selected 由 detail.path 匹配而来)。 */}
              {selected && detail ? (
                <div className="c-pub-entry__detail" id={detailRegionId}>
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
    </section>
  );
}
