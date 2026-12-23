'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { ConsumerReleaseEntryButton } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import {
  entryEnabledBadgeVariant,
  entryRecursionBadgeVariant,
} from '@daoyuan/release-presentation/ui/entry-badge-tones';

import type { ReviewEntrySummaryTransport } from '@daoyuan/review/domain';
import { Badge } from '@daoyuan/ui/badge';
import {
  ReviewEmptyNote,
  ReviewErrorNote,
  ReviewSection,
  ReviewSkeleton,
} from '@daoyuan/review/ui/display/ReviewSection';

import { REVIEW_ENTRY_GROUP_ORDER } from '../kinds';
import { reviewEntryKindLabel } from '../kinds/labels';
import { useReviewSectionPage } from './use-review-section-page';

function EntryRow({
  entry,
  onOpen,
}: Readonly<{
  entry: ReviewEntrySummaryTransport;
  onOpen(entryId: string): void;
}>) {
  const translateCopy = useTranslations(messages);
  // A replacement has no label or switch of its own: it is listed by the entry it patches.
  if (entry.operation === 'replace') {
    return (
      <li className="c-pub-entry c-review-entry" id={`review-entry-${entry.entryId}`}>
        <ConsumerReleaseEntryButton
          label={entry.target.entryId}
          onShow={() => onOpen(entry.entryId)}
          pending={false}
        >
          <Badge variant="outline">{translateCopy("entryrow.inPlaceReplacement")}</Badge>
          <code className="c-mono c-review-entry__id" title={`${entry.target.packageId} · ${entry.target.entryId}`}>
            {entry.target.packageId}
          </code>
        </ConsumerReleaseEntryButton>
      </li>
    );
  }
  return (
    <li className="c-pub-entry c-review-entry" id={`review-entry-${entry.entryId}`}>
      <ConsumerReleaseEntryButton
        label={entry.label}
        onShow={() => onOpen(entry.entryId)}
        pending={false}
      >
        {entry.enabled ? null : (
          <Badge variant={entryEnabledBadgeVariant(false)}>{translateCopy("entryrow.disable")}</Badge>
        )}
        {entry.recursionWarning ? (
          <Badge variant={entryRecursionBadgeVariant(false)}>{translateCopy("entryrow.enableRecursiveActivation")}</Badge>
        ) : entry.excludeRecursion === true ? (
          <Badge variant={entryRecursionBadgeVariant(true)}>{translateCopy("entryrow.recursionDisabled")}</Badge>
        ) : null}
        <code className="c-mono c-review-entry__id" title={entry.entryId}>
          {entry.entryId}
        </code>
      </ConsumerReleaseEntryButton>
    </li>
  );
}

/** Entries are grouped by type and open a detail modal. review-entry-{id} anchors support validation deep links. */
export function EntriesSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'entry'; entryId: string }): void;
  submissionId: string;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'entries');
  const items = section.page?.items ?? [];

  return (
    <ReviewSection anchorId="review-section-entries" title={translateCopy("reviewentriessectiondata.entry")}>
      {section.isLoading ? <ReviewSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewEmptyNote note={translateCopy("reviewentriessectiondata.thisSubmissionHasNoEntries")} />
        ) : (
          <div className="c-pub-entry-groups">
            {REVIEW_ENTRY_GROUP_ORDER.map((type) => {
              const groupItems = items.filter((entry) => entry.type === type);
              if (groupItems.length === 0) return null;
              return (
                <section
                  aria-labelledby={`review-entries-${type}-title`}
                  className="c-pub-entry-group"
                  key={type}
                >
                  <div className="c-pub-entry-group__head">
                    <h3 id={`review-entries-${type}-title`}>
                      {reviewEntryKindLabel(type, locale)}
                    </h3>
                    <span className="c-pub-entry-group__count">
                      {groupItems.length} {translateCopy(groupItems.length === 1 ? "reviewentriessectiondata.itemsOne" : "reviewentriessectiondata.items")}</span>
                  </div>
                  <ol className="c-pub-entry-list">
                    {groupItems.map((entry) => (
                      <EntryRow
                        entry={entry}
                        key={entry.entryId}
                        onOpen={(entryId) => onSelectSection({
                          kind: 'entry',
                          entryId,
                        })}
                      />
                    ))}
                  </ol>
                </section>
              );
            })}
          </div>
        )
      ) : null}
      {section.page ? (
        <ConsumerReleaseInventoryPager
          currentEnd={section.offset + items.length}
          nextOffset={section.page.nextOffset}
          onNext={section.onNext}
          onPrevious={section.onPrevious}
          pending={section.isLoading}
          previousAvailable={section.canPrevious}
          totalCount={section.page.total}
        />
      ) : null}
    </ReviewSection>
  );
}
