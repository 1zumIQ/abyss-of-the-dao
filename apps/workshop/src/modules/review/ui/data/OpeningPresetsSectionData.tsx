'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { ConsumerReleaseEntryButton } from '@/modules/registry/ui/client/release/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/release/ConsumerReleaseInventoryPager';

import {
  ReviewEmptyNote,
  ReviewErrorNote,
  ReviewSection,
  ReviewSkeleton,
} from '@/modules/review/ui/display/ReviewSection';
import { Badge } from '@daoyuan/ui/badge';

import { useReviewSectionPage } from './use-review-section-page';

/** Opening presets appear in a list; selecting a row opens the preset modal. */
export function OpeningPresetsSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'opening-preset'; entryId: string }): void;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'opening-presets');
  const items = section.page?.items ?? [];

  return (
    <ReviewSection
      anchorId="review-section-presets"
      title={translateCopy("reviewopeningpresetssectiondata.openingPresets")}
    >
      {section.isLoading ? <ReviewSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewEmptyNote note={translateCopy("reviewopeningpresetssectiondata.thisSubmissionHasNoOpeningPresets")} />
        ) : (
          <ol className="c-pub-entry-list">
            {items.map((preset) => (
              <li className="c-pub-entry" key={preset.entryId}>
                <ConsumerReleaseEntryButton
                  label={preset.displayName}
                  onShow={() => onSelectSection({
                    kind: 'opening-preset',
                    entryId: preset.entryId,
                  })}
                  pending={false}
                >
                  <Badge variant="outline">
                    {preset.scope === 'complete' ? translateCopy("reviewopeningpresetssectiondata.completeOpening") : translateCopy("reviewopeningpresetssectiondata.partialCombination")}
                  </Badge>
                </ConsumerReleaseEntryButton>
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
    </ReviewSection>
  );
}
