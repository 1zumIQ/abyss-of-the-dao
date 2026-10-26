'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function ConfigurationError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset(): void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      title={translateCopy("configurationerror.theLocalPreviewCouldNotBeDisplayed")}
      description={translateCopy("configurationerror.tryLoadingAgainYourSelectionsAndAdjustmentsWillBe")}
      actionLabel={translateCopy("workshopembedaccessgate.tryAgain")}
      retry={reset}
      error={error}
      subsystem="session"
      operation="render_configurations"
    />
  );
}
