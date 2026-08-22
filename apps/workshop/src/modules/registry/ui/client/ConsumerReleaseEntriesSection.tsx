'use client';

import {
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  type ConsumerReleaseEntryDetailPageV1,
  type ConsumerReleaseEntryPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { entryKindLabels } from '@/modules/registry/domain/presentation';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import { ConsumerReleaseEntryDetailView } from './ConsumerReleaseEntryDetailView';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';

const ENTRY_GROUP_ORDER = ['worldbook', 'character', 'regex'] as const;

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
  const detailRegionId = `${regionId}-entry-detail`;
  const groups = ENTRY_GROUP_ORDER
    .map((kind) => ({
      kind,
      items: page.items.filter((entry) => entry.kind === kind),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <section
      className="c-pub-showcase__section"
      id={`${regionId}-entries`}
      aria-labelledby={`${regionId}-entries-title`}
    >
      <div className="c-pub-showcase__head">
        <h2 id={`${regionId}-entries-title`}>条目</h2>
        <RegistryBadge tone="outline">{page.totalCount} 项</RegistryBadge>
      </div>
      {groups.map((group) => (
        <section
          className="c-pub-entry-group"
          key={group.kind}
          aria-labelledby={`${regionId}-entries-${group.kind}-title`}
        >
          <div className="c-pub-entry-group__head">
            <h3 id={`${regionId}-entries-${group.kind}-title`}>
              {entryKindLabels[group.kind]}
            </h3>
            <span className="c-pub-entry-group__count">
              {group.items.length} 项
            </span>
          </div>
          <ol className="c-pub-entry-list">
            {group.items.map((entry) => {
              const selected = detail?.entryId === entry.entryId;
              return (
                <li className="c-pub-entry" key={entry.entryId}>
                  <button
                    className="c-pub-entry__toggle"
                    type="button"
                    aria-expanded={selected}
                    aria-controls={detailRegionId}
                    disabled={pendingDetail && !selected}
                    onClick={() => selected
                      ? onDetailHide()
                      : onDetailShow(entry.entryId)}
                  >
                    <span className="c-pub-entry__label">{entry.label}</span>
                    <RegistryBadge
                      tone={entry.defaultEnabled ? 'secondary' : 'outline'}
                    >
                      {entry.defaultEnabled ? '默认开启' : '默认关闭'}
                    </RegistryBadge>
                    <span className="c-pub-entry__chevron" aria-hidden="true">›</span>
                  </button>
                  {/* selected 蕴含 detail 非空(selected 由 detail.entryId 匹配而来)。 */}
                  {selected && detail ? (
                    <div className="c-pub-entry__detail" id={detailRegionId}>
                      <ConsumerReleaseEntryDetailView
                        detail={detail}
                        detailOffsetCount={detailOffsetCount}
                        pending={pendingDetail}
                        onPrevious={onDetailPrevious}
                        onNext={onDetailNext}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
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
    </section>
  );
}
