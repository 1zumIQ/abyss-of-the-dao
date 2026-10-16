'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { ReviewPage } from '@/modules/review/ui/review-page';

export default function WorkshopReviewLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewPage
      busy
      lead={translateCopy("checkingTheCurrentSessionPermissionsAndSubmissionDataReading")}
      title={translateCopy("loadingReviewContent")}
    >
      <div aria-hidden="true" className="c-review-skeleton-stack">
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
      </div>
    </ReviewPage>
  );
}
