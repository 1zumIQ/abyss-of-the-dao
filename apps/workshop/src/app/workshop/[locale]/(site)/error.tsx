'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { RouteError } from '@/modules/shell/ui/RouteError';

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
