'use client';

import { ConsumerReleaseEntryButton } from '@/modules/registry/ui/client/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/ConsumerReleaseInventoryPager';

import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';
import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';

import { useReviewSectionPage } from './use-review-section-page';

/**
 * 开局预设分区:清单直览,点击行打开预设模态。
 */
export function ReviewOpeningPresetsSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'opening-preset'; entryId: string }): void;
  submissionId: string;
}>) {
  const section = useReviewSectionPage(submissionId, 'opening-presets');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection
      anchorId="review-section-presets"
      title="开局预设"
    >
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note="本次提交没有开局预设。" />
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
                    {preset.scope === 'complete' ? '完整开局' : '局部组合'}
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
    </ReviewShowcaseSection>
  );
}
