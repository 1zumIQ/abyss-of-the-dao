'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopRouteError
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
