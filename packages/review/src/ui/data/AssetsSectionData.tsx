'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { ReleaseImageGallery } from '@daoyuan/release-presentation/ui/client/ReleaseImageGallery';
import { ConsumerReleaseInventoryPager } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseInventoryPager';

import {
  ReviewEmptyNote,
  ReviewErrorNote,
  ReviewSection,
  ReviewSkeleton,
} from '@daoyuan/review/ui/display/ReviewSection';

import { reviewSubmissionAssetPreviewApiPath } from '@daoyuan/review/ui/routes';

import { useReviewSectionPage } from './use-review-section-page';

/** The image asset section uses a horizontal virtual gallery. review-asset-{id} thumbnail anchors support validation deep links; selection opens a lightbox. */
export function AssetsSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'assets');
  const items = section.page?.items ?? [];

  return (
    <ReviewSection anchorId="review-section-assets" title={translateCopy("reviewassetssectiondata.imageAsset")}>
      {section.isLoading ? <ReviewSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewEmptyNote note={translateCopy("reviewassetssectiondata.thisSubmissionHasNoImageAssets")} />
        ) : (
          <ReleaseImageGallery
            images={items.map(({ asset, assetId }) => ({
              anchorId: `review-asset-${assetId}`,
              height: asset.preview.height,
              label: asset.label,
              url: reviewSubmissionAssetPreviewApiPath(submissionId, assetId),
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
    </ReviewSection>
  );
}
