'use client';

import {
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  type ConsumerReleaseEntryDetailPageV1,
  type ConsumerReleaseEntryPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { entryKindLabels } from '@/modules/registry/domain/presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';
import { ConsumerReleaseTextFragment } from './ConsumerReleaseTextFragment';

export function ConsumerReleaseEntriesSection({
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
  detail: ConsumerReleaseEntryDetailPageV1 | null;
  detailOffsetCount: number;
  onDetailHide(): void;
  onDetailNext(): void;
  onDetailPrevious(): void;
  onDetailShow(entryId: string): void;
  onPage(offset: number): void;
  page: ConsumerReleaseEntryPageV1;
  pendingDetail: boolean;
  pendingPage: boolean;
  regionId: string;
}>) {
  return (
    <section className="c-pub-content__section" aria-labelledby={`${regionId}-entries`}>
      <div className="c-pub-content__section-head">
        <h3 id={`${regionId}-entries`}>条目清单</h3>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      <ol className="c-pub-content__entries" start={page.offset + 1}>
        {page.items.map((entry) => {
          const selected = detail?.entryId === entry.entryId;
          return (
            <li key={entry.entryId}>
              <span>{entryKindLabels[entry.kind]}</span>
              <code>{entry.entryId}</code>
              <RegistryBadge tone={entry.defaultEnabled ? 'secondary' : 'outline'}>
                {entry.defaultEnabled ? '默认开启' : '默认关闭'}
              </RegistryBadge>
              <button
                className="c-button c-button--ghost c-button--sm"
                type="button"
                aria-expanded={selected}
                aria-controls={`${regionId}-entry-detail`}
                disabled={pendingDetail}
                onClick={() => selected
                  ? onDetailHide()
                  : onDetailShow(entry.entryId)}
              >
                {selected ? '收起内容' : '查看内容与设置'}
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
          page.offset - CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
        ))}
        onNext={() => {
          if (page.nextOffset !== null) onPage(page.nextOffset);
        }}
      />
      {detail ? (
        <div className="c-pub-content__detail" id={`${regionId}-entry-detail`}>
          <div className="c-pub-content__section-head">
            <h4><code>{detail.entryId}</code></h4>
            <RegistryBadge tone="outline">{entryKindLabels[detail.kind]}</RegistryBadge>
          </div>
          <ConsumerReleaseTextFragment
            caption="内容较长时可继续翻页查看"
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
