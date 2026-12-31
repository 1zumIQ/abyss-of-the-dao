'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import type { ReactNode } from 'react';

import { ConsumerReleaseEntryButton } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseEntryButton';

import type { ConsumerReleaseEntryPageV1 } from '@daoyuan/registry/domain/release-browse';
import { replacementTargetOwnerLabel } from '@daoyuan/registry/domain/presentation';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';

export type ConsumerReleaseEntryItem = ConsumerReleaseEntryPageV1['items'][number];

type EntryActions = Readonly<{
  onDetailShow(entry: ConsumerReleaseEntryItem): void;
  onIntent?(entry: ConsumerReleaseEntryItem | null): void;
  pendingDetail: boolean;
}>;

function EntryGroup<Entry extends ConsumerReleaseEntryItem>({
  items,
  onDetailShow,
  onIntent,
  pendingDetail,
  renderState,
  title,
  titleId,
}: EntryActions & Readonly<{
  items: readonly Entry[];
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
              onIntent={onIntent && ((active) => onIntent(active ? entry : null))}
              onShow={() => onDetailShow(entry)}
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
  onIntent,
  onPage,
  page,
  pendingDetail,
  pendingPage,
  regionId,
}: EntryActions & Readonly<{
  onPage(offset: number | 'previous'): void;
  page: ConsumerReleaseEntryPageV1;
  pendingPage: boolean;
  regionId: string;
}>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  // Character and Worldbook share a signed ordering. Group only adjacent
  // additions, so a mixed inventory is read in exactly that order.
  type Addition = Extract<ConsumerReleaseEntryItem, { operation: 'add' }>;
  const groups: { kind: Addition['kind']; items: Addition[] }[] = [];
  const replacements = page.items.filter((entry) => entry.operation === 'replace');
  for (const entry of page.items) {
    if (entry.operation === 'replace') break;
    const last = groups.at(-1);
    if (last?.kind === entry.kind) last.items.push(entry);
    else groups.push({ kind: entry.kind, items: [entry] });
  }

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
            key={group.items[0].entryId}
            items={group.items}
            pendingDetail={pendingDetail}
            title={entryKindLabel(group.kind, locale)}
            titleId={`${regionId}-entries-${group.items[0].entryId}-title`}
            onDetailShow={onDetailShow}
            onIntent={onIntent}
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
                  value1: entryKindLabel(entry.kind, locale),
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
        onPrevious={() => onPage('previous')}
        onNext={() => {
          if (page.nextOffset !== null) onPage(page.nextOffset);
        }}
      />
    </section>
  );
}
