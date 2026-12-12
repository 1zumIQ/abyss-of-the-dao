'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { ConsumerReleaseEntryButton } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseEntryButton';

import {
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  type ConsumerReleaseEntryPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import { entryKindLabelForLocale } from '@daoyuan/registry/domain/presentation';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import { REGISTRY_ENTRY_GROUP_ORDER } from './kinds';

export function EntriesSection({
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
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const groups = REGISTRY_ENTRY_GROUP_ORDER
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
        <h2 id={`${regionId}-entries-title`}>{t("entries")}</h2>
        <span className="c-pub-showcase__count">{t("total")} {page.totalCount} {t("items")}</span>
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
                {entryKindLabelForLocale(group.kind, locale)}
              </h3>
              <span className="c-pub-entry-group__count">
                {group.items.length} {t("items")}</span>
            </div>
            <ol className="c-pub-entry-list" aria-busy={pendingDetail}>
              {group.items.map((entry) => (
                <li className="c-pub-entry" key={entry.entryId}>
                  <ConsumerReleaseEntryButton
                    label={entry.label}
                    pending={pendingDetail}
                    onShow={() => onDetailShow(entry.entryId)}
                  >
                    <span
                      className="c-pub-entry__state"
                      data-enabled={entry.defaultEnabled || undefined}
                    >
                      <span aria-hidden="true" />
                      {entry.defaultEnabled ? t("enabled_by_default") : t("disabled_by_default")}
                    </span>
                  </ConsumerReleaseEntryButton>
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
