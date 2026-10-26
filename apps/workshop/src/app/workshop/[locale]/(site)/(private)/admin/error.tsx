'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function WorkshopAdministrationError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      title={translateCopy("workshopadministrationerror.theAdministrationAreaIsTemporarilyUnavailable")}
      description={translateCopy("workshopadministrationerror.administrationDataIsTemporarilyUnavailableDatabaseIdentityAndConfiguration")}
      actionLabel={translateCopy("workshopadministrationerror.reload")}
      retry={reset}
      error={error}
      subsystem="administration"
      operation="render_administration"
    />
  );
}
