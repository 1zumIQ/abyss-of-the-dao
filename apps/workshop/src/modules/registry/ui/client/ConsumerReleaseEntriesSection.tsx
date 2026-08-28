'use client';

import { ChevronRight } from 'lucide-react';

import {
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  type ConsumerReleaseEntryPageV1,
} from '@/modules/registry/domain/release-document-presentation';
import { entryKindLabels } from '@/modules/registry/domain/presentation';
import { ConsumerReleaseInventoryPager } from './ConsumerReleaseInventoryPager';

const ENTRY_GROUP_ORDER = ['worldbook', 'character', 'regex'] as const;

export function ConsumerReleaseEntriesSection({
  onDetailShow,
  onPage,
  page,
  pendingDetail,
  pendingPage,
  regionId,
}: Readonly<{
  onDetailShow(entryId: string): void;
  onPage(offset: number): void;
  page: ConsumerReleaseEntryPageV1;
  pendingDetail: boolean;
  pendingPage: boolean;
  regionId: string;
}>) {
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
        <span className="c-pub-showcase__count">共 {page.totalCount} 项</span>
      </div>
      <div className="c-pub-entry-groups">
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
            <ol className="c-pub-entry-list" aria-busy={pendingDetail}>
              {group.items.map((entry) => (
                <li className="c-pub-entry" key={entry.entryId}>
                  <button
                    className="c-pub-entry__trigger"
                    type="button"
                    aria-haspopup="dialog"
                    aria-disabled={pendingDetail || undefined}
                    onClick={() => {
                      if (!pendingDetail) onDetailShow(entry.entryId);
                    }}
                  >
                    <span className="c-pub-entry__label">{entry.label}</span>
                    <span
                      className="c-pub-entry__state"
                      data-enabled={entry.defaultEnabled || undefined}
                    >
                      <span aria-hidden="true" />
                      {entry.defaultEnabled ? '默认开启' : '默认关闭'}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="c-pub-entry__chevron"
                    />
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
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
