'use client';

import { ReleaseImageGallery } from '@/modules/registry/ui/client/ReleaseImageGallery';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/ConsumerReleaseInventoryPager';

import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSectionPage } from './use-review-section-page';

/**
 * 图片资源分区:横向虚拟画廊直览;缩略图锚点 review-asset-{id}
 * 供校验定位深链使用,点开进入灯箱。
 */
export function ReviewAssetsSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const section = useReviewSectionPage(submissionId, 'assets');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection anchorId="review-section-assets" title="图片资源">
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note="本次提交没有图片资源。" />
        ) : (
          <ReleaseImageGallery
            images={items.map(({ asset, assetId }) => ({
              anchorId: `review-asset-${assetId}`,
              height: asset.preview.height,
              label: asset.label,
              url: `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`,
              width: asset.preview.width,
            }))}
          />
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
