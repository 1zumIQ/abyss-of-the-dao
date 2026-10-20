'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { ConsumerReleaseEntryButton } from '@/modules/registry/ui/client/release/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/release/ConsumerReleaseInventoryPager';

import type { ReviewEntrySummaryTransportV1 } from '@/modules/review/domain';
import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';
import { reviewEntryTypeLabels } from '@/modules/review/ui/display/ReviewEntryView';
import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSectionPage } from './use-review-section-page';

const ENTRY_GROUP_ORDER = ['worldbook', 'character', 'regex'] as const;

function EntryRow({
  entry,
  onOpen,
}: Readonly<{
  entry: ReviewEntrySummaryTransportV1;
  onOpen(entryId: string): void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <li className="c-pub-entry" id={`review-entry-${entry.entryId}`}>
      <ConsumerReleaseEntryButton
        label={entry.label}
        onShow={() => onOpen(entry.entryId)}
        pending={false}
      >
        {entry.enabled ? null : <Badge variant="secondary">{translateCopy("entryrow.disable")}</Badge>}
        {entry.recursionWarning ? (
          <Badge variant="destructive">{translateCopy("entryrow.enableRecursiveActivation")}</Badge>
        ) : entry.excludeRecursion === true ? (
          <Badge variant="outline">{translateCopy("entryrow.recursionDisabled")}</Badge>
        ) : null}
        <code className="c-mono c-review-entry-badges__id">
          {entry.entryId}
        </code>
      </ConsumerReleaseEntryButton>
    </li>
  );
}

/** Entries are grouped by type and open a detail modal. review-entry-{id} anchors support validation deep links. */
export function ReviewEntriesSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'entry'; entryId: string }): void;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'entries');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection anchorId="review-section-entries" title={translateCopy("reviewentriessectiondata.entry")}>
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note={translateCopy("reviewentriessectiondata.thisSubmissionHasNoEntries")} />
        ) : (
          <div className="c-pub-entry-groups">
            {ENTRY_GROUP_ORDER.map((type) => {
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
                      {reviewEntryTypeLabels[type]}
                    </h3>
                    <span className="c-pub-entry-group__count">
                      {groupItems.length} {translateCopy("reviewentriessectiondata.items")}</span>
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
    </ReviewShowcaseSection>
  );
}
