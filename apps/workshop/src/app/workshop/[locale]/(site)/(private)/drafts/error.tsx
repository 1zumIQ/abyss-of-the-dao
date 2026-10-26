'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { RouteError } from '@daoyuan/workshop-client/shell/RouteError';

export default function DraftEditorError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <RouteError
      reportingAvailable={isWorkshopBrowserReportingAvailable()}
      title={translateCopy("drafteditorerror.theDraftCouldNotBeOpened")}
      description={translateCopy("drafteditorerror.unconfirmedLocalInputWillRemainOnThisPageCopy")}
      actionLabel={translateCopy("workshopadministrationerror.reload")}
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_draft_editor"
    />
  );
}
