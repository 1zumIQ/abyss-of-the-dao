'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopReviewError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopRouteError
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
