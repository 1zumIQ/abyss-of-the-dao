'use client';

import { ConsumerReleaseEntryButton } from '@/modules/registry/ui/client/ConsumerReleaseEntryButton';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/ConsumerReleaseInventoryPager';

import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSectionPage } from './use-review-section-page';

/**
 * 样式分区:文件清单直览,点击行打开样式原文模态;行锚点
 * review-file-{path} 供校验定位深链使用。
 */
export function ReviewStylesSectionData({
  onSelectSection,
  submissionId,
}: Readonly<{
  onSelectSection(query: { kind: 'style'; path: string }): void;
  submissionId: string;
}>) {
  const section = useReviewSectionPage(submissionId, 'styles');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection anchorId="review-section-styles" title="样式">
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note="本次提交没有样式文件。" />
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
