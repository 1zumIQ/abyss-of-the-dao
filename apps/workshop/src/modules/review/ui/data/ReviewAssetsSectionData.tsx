'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { ReleaseImageGallery } from '@/modules/registry/ui/client/ReleaseImageGallery';
import { ConsumerReleaseInventoryPager } from '@/modules/registry/ui/client/release/ConsumerReleaseInventoryPager';

import {
  ReviewShowcaseEmptyNote,
  ReviewShowcaseErrorNote,
  ReviewShowcaseSection,
  ReviewShowcaseSkeleton,
} from '@/modules/review/ui/display/ReviewShowcaseSection';

import { useReviewSectionPage } from './use-review-section-page';

/** The image asset section uses a horizontal virtual gallery. review-asset-{id} thumbnail anchors support validation deep links; selection opens a lightbox. */
export function ReviewAssetsSectionData({
  submissionId,
}: Readonly<{ submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  const section = useReviewSectionPage(submissionId, 'assets');
  const items = section.page?.items ?? [];

  return (
    <ReviewShowcaseSection anchorId="review-section-assets" title={translateCopy("reviewassetssectiondata.imageAsset")}>
      {section.isLoading ? <ReviewShowcaseSkeleton /> : null}
      {section.error && !section.page ? (
        <ReviewShowcaseErrorNote onRetry={section.reload} />
      ) : null}
      {section.page ? (
        items.length === 0 ? (
          <ReviewShowcaseEmptyNote note={translateCopy("reviewassetssectiondata.thisSubmissionHasNoImageAssets")} />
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
