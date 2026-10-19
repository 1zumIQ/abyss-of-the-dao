'use client';
import { LocaleProvider, useLocale, useTranslations } from '@daoyuan/i18n/react';

import { messages } from '@/modules/shell/application-messages';
import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

import './globals.css';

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
        <WorkshopRouteError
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
