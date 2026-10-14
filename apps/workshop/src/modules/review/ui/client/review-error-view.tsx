'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

export function ReviewErrorView({
  reset,
}: Readonly<{
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="l-container c-review-page">
      <div className="c-empty c-empty--full">
        <h1 className="c-empty__title">{translateCopy("reviewerrorview.reviewDataIsTemporarilyUnavailable")}</h1>
        <p className="c-empty__description">
          {translateCopy("reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf")}</p>
        <div className="c-empty__action">
          <RefreshActionButton
            label={translateCopy("reviewsubmissionmodal.reload")}
            onClick={reset}
            presentation="label"
          />
        </div>
      </div>
    </div>
  );
}
