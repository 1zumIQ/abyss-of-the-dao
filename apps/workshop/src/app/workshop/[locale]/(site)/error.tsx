'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function WorkshopError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      title={translateCopy("workshoperror.workshopCouldNotBeOpened")}
      description={translateCopy("workshoperror.publicContentHasBeenPreservedTryAgainLaterOr")}
      actionLabel={translateCopy("workshoperror.reload")}
      retry={unstable_retry}
      error={error}
      subsystem="session"
      operation="render_workshop"
    />
  );
}
