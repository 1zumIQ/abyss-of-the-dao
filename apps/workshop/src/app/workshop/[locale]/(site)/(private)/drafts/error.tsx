'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { RouteError } from '@/modules/shell/ui/RouteError';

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
