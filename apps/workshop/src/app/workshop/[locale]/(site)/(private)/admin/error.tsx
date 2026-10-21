'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopAdministrationError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopRouteError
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
