'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { LocaleProvider, useLocale, useTranslations } from '@daoyuan/i18n/react';

import { messages } from '@/app/workshop/_lib/application-messages';
import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

import './document.css';

type WorkshopGlobalErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>;

export default function WorkshopGlobalError(props: WorkshopGlobalErrorProps) {
  return (
    <LocaleProvider>
      <GlobalErrorDocument {...props} />
    </LocaleProvider>
  );
}

function GlobalErrorDocument({ error, reset }: WorkshopGlobalErrorProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <html lang={locale}>
      <body>
        <RouteError
          reportingAvailable={isWorkshopBrowserReportingAvailable()}
          title={translateCopy("workshopglobalerror.workshopIsTemporarilyUnavailable")}
          description={translateCopy("workshopglobalerror.thePageDidNotFinishLoadingTryAgainLater")}
          actionLabel={translateCopy("workshopembedaccessgate.tryAgain")}
          retry={reset}
          error={error}
          subsystem="observability"
          operation="render_root"
        />
      </body>
    </html>
  );
}
