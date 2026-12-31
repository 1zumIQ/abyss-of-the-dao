'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { CodeViewer } from '@daoyuan/ui/code-viewer';

import { formatStructuredValue } from './format';
import { messages } from './messages';

/** Entry content its kind's schema refuses, as JSON: a reviewer sees what was submitted instead of a blank preview. */
export function InvalidEntryContent({ content }: Readonly<{ content: unknown }>) {
  const translateCopy = useTranslations(messages);
  return (
    <>
      <p className="c-workshop-notice" data-tone="warning">
        {translateCopy('reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing')}</p>
      <CodeViewer name="JSON" source={formatStructuredValue(content)} language="json" />
    </>
  );
}
