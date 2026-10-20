'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { ConsumerReleaseEntryButton } from '@/modules/registry/ui/client/release/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/release/ConsumerReleaseInventoryPager';

import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSectionPage } from './use-review-section-page';

/** The style section lists files and opens source modals. review-file-{path} row anchors support validation deep links. */
export function ReviewStylesSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'style'; path: string }): void;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'styles');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection anchorId="review-section-styles" title={translateCopy("reviewstylessectiondata.style")}>
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note={translateCopy("reviewstylessectiondata.thisSubmissionHasNoStyleFiles")} />
        ) : (
          <ol className="c-pub-entry-list">
            {items.map(({ path }) => (
              <li className="c-pub-entry" id={`review-file-${path}`} key={path}>
                <ConsumerReleaseEntryButton
                  label={path}
                  onShow={() => onSelectSection({ kind: 'style', path })}
                  pending={false}
                />
              </li>
            ))}
          </ol>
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
