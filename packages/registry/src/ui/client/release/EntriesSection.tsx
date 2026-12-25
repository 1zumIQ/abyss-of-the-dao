'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { ReactNode } from 'react';

import { ConsumerReleaseEntryButton } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseEntryButton';

import { CONSUMER_RELEASE_ENTRY_PAGE_ITEMS } from '@daoyuan/registry/domain/release-content-pages';
import type { ConsumerReleaseEntryPageV1 } from '@daoyuan/registry/domain/release-document-presentation';
import {
  entryKindLabelForLocale,
  replacementTargetOwnerLabel,
} from '@daoyuan/registry/domain/presentation';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import { REGISTRY_ENTRY_GROUP_ORDER } from './kinds/order';

type ConsumerReleaseEntryItem = ConsumerReleaseEntryPageV1['items'][number];
type ConsumerReleaseAddedEntryItem = Extract<ConsumerReleaseEntryItem, Readonly<{ operation: 'add' }>>;
type ConsumerReleaseReplacementEntryItem = Extract<ConsumerReleaseEntryItem, Readonly<{ operation: 'replace' }>>;

const isAddedEntry = (entry: ConsumerReleaseEntryItem): entry is ConsumerReleaseAddedEntryItem => (
  entry.operation === 'add'
);
const isReplacementEntry = (entry: ConsumerReleaseEntryItem): entry is ConsumerReleaseReplacementEntryItem => (
  entry.operation === 'replace'
);

function EntryGroup<Entry extends ConsumerReleaseEntryItem>({
  items,
  onDetailShow,
  pendingDetail,
  renderState,
  title,
  titleId,
}: Readonly<{
  items: readonly Entry[];
  onDetailShow(entryId: string): void;
  pendingDetail: boolean;
  renderState(entry: Entry): ReactNode;
  title: string;
  titleId: string;
}>) {
  const t = useTranslations(registryMessages);
  return (
    <section className="c-pub-entry-group" aria-labelledby={titleId}>
      <div className="c-pub-entry-group__head">
        <h3 id={titleId}>{title}</h3>
        <span className="c-pub-entry-group__count">
          {items.length} {t("items")}</span>
      </div>
      <ol className="c-pub-entry-list" aria-busy={pendingDetail}>
        {items.map((entry) => (
          <li className="c-pub-entry" key={entry.entryId}>
            <ConsumerReleaseEntryButton
              label={entry.label}
              pending={pendingDetail}
              onShow={() => onDetailShow(entry.entryId)}
            >
              {renderState(entry)}
            </ConsumerReleaseEntryButton>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The release inventory: additions grouped by kind with their default switch,
 * then the changes to existing entries, each named by the entry it patches.
 * A change has no switch of its own; its target keeps its own.
 */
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
  const additions = page.items.filter(isAddedEntry);
  const replacements = page.items.filter(isReplacementEntry);
  const groups = REGISTRY_ENTRY_GROUP_ORDER
    .map((kind) => ({
      kind,
      items: additions.filter((entry) => entry.kind === kind),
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
          <EntryGroup
            key={group.kind}
            items={group.items}
            pendingDetail={pendingDetail}
            title={entryKindLabelForLocale(group.kind, locale)}
            titleId={`${regionId}-entries-${group.kind}-title`}
            onDetailShow={onDetailShow}
            renderState={(entry) => (
              <span
                className="c-pub-entry__state"
                data-enabled={entry.defaultEnabled || undefined}
              >
                <span aria-hidden="true" />
                {entry.defaultEnabled ? t("enabled_by_default") : t("disabled_by_default")}
              </span>
            )}
          />
        ))}
        {replacements.length > 0 ? (
          <EntryGroup
            items={replacements}
            pendingDetail={pendingDetail}
            title={t("changes_to_existing_entries")}
            titleId={`${regionId}-entries-replacements-title`}
            onDetailShow={onDetailShow}
            renderState={(entry) => (
              <span className="c-pub-entry__state" title={entry.target.packageId}>
                {t("replacement_target_kind_in_owner", {
                  value1: entryKindLabelForLocale(entry.kind, locale),
                  value2: replacementTargetOwnerLabel(entry.target.packageId),
                })}
              </span>
            )}
          />
        ) : null}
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
