'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { RouteError } from '@/modules/shell/ui/RouteError';

export default function CreatePackageError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      title={translateCopy("createpackageerror.theCreationFormCouldNotBeOpened")}
      description={translateCopy("createpackageerror.noContentHasBeenCreatedTryAgainOrReturn")}
      actionLabel={translateCopy("createpackageerror.retry")}
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_create_package"
    />
  );
}
