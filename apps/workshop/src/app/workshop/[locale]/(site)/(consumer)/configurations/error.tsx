'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { RouteError } from '@/modules/shell/ui/RouteError';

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
