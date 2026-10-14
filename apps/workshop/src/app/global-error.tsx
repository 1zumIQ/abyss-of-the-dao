'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

import './globals.css';

export default function WorkshopGlobalError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <html lang="en">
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
