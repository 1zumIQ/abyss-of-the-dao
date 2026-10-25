'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { ReviewPage } from '@/modules/review/ui/review-page';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

export default function WorkshopReviewLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewPage
      busy
      lead={translateCopy("checkingTheCurrentSessionPermissionsAndSubmissionDataReading")}
      title={translateCopy("loadingReviewContent")}
    >
      <AppEntranceHold />
      <div aria-hidden="true" className="c-review-skeleton-stack">
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
        <div className="c-skeleton c-review-skeleton--panel" />
      </div>
    </ReviewPage>
  );
}
