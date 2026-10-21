'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function ConfigurationError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset(): void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopRouteError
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
