'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { AdministrationPage } from '@daoyuan/workshop-governance/administration/ui/admin-page';
import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

/** A render failure replaces only the page's content; the rail and page head stay, so the other pages remain one click away. */
export default function WorkshopAdministrationError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  const translateCopy = useTranslations(messages);
  return (
    <AdministrationPage
      lead={translateCopy("workshopadministrationerror.theOtherAdministrationPagesStayOpenFromTheNavigation")}
      title={translateCopy("workshopadministrationerror.administration")}
    >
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
    </AdministrationPage>
  );
}
