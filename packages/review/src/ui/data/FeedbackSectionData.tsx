'use client';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';
import { ReviewFeedbackItems } from '@daoyuan/review/ui/display/ReviewFeedbackItems';
import { ReviewErrorNote, ReviewSkeleton } from '@daoyuan/review/ui/display/ReviewSection';

import { useReviewSectionPage } from './use-review-section-page';

/** A rejection's precise feedback, a page at a time. Its first page arrives with the rejected submission. */
export function FeedbackSectionData({
  initialOffset,
  onContentNavigate,
  submissionId,
}: Readonly<{
  initialOffset: number;
  onContentNavigate(targetId: string): void;
  submissionId: string;
}>) {
  const section = useReviewSectionPage(submissionId, 'feedback', { initialOffset });

  return (
    <>
      {section.isLoading ? <ReviewSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        <>
          <ReviewFeedbackItems items={section.page.items} onContentNavigate={onContentNavigate} />
          <ConsumerReleaseInventoryPager
            currentEnd={section.offset + section.page.items.length}
            nextOffset={section.page.nextOffset}
            onNext={section.onNext}
            onPrevious={section.onPrevious}
            pending={section.isLoading}
            previousAvailable={section.canPrevious}
            totalCount={section.page.total}
          />
        </>
      ) : null}
    </>
  );
}
