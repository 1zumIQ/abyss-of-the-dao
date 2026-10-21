'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function AuthoringDashboardError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopRouteError
      title={translateCopy("authoringdashboarderror.theCreationCenterCouldNotBeOpened")}
      description={translateCopy("authoringdashboarderror.yourWorksHaveNotChangedThisReadFailedTry")}
      actionLabel={translateCopy("createpackageerror.retry")}
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_dashboard"
    />
  );
}
