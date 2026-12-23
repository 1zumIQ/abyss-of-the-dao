'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function WorkshopReviewError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={false}
      title={translateCopy("workshopreviewerror.reviewDataIsTemporarilyUnavailable")}
      description={translateCopy("workshopreviewerror.noSubmissionOrPublicationTaskWasChangedTryAgain")}
      actionLabel={translateCopy("workshopadministrationerror.reload")}
      retry={reset}
      error={error}
      subsystem="review"
      operation="render_review"
    />
  );
}
