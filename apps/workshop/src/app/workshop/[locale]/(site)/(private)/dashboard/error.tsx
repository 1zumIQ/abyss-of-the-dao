'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function AuthoringDashboardError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      title={translateCopy("authoringdashboarderror.theCreationCenterCouldNotBeOpened")}
      description={translateCopy("authoringdashboarderror.yourWorksHaveNotChangedThisReadFailedTry")}
      actionLabel={translateCopy("createpackageerror.retry")}
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_dashboard"
    />
  );
}
