'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

export function WorkshopFailureDetails(props: WorkshopFailureDetailsData) {
  const translateCopy = useTranslations(messages);
  const details = formatWorkshopFailureDetails(props);
  const [copyResult, setCopyResult] = useState<Readonly<{ details: string; message: string }> | null>(null);
  if (!details) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setCopyResult({ details, message: translateCopy("workshopfailuredetails.copiedIncludeThisInformationWhenReportingTheIssue") });
    } catch {
      setCopyResult({ details, message: translateCopy("workshopfailuredetails.automaticCopyingFailedSelectTheInformationAboveToCopy") });
    }
  }

  return (
    <details className="c-workshop-failure-details">
      <summary>{translateCopy("workshoperrorreportingsettings.diagnostics")}</summary>
      <pre className="c-workshop-failure-details__text">{details}</pre>
      <Button type="button" size="sm" variant="outline" onClick={() => { void copy(); }}>
        {translateCopy("workshopfailuredetails.copyDiagnostics")}</Button>
      <span className="c-workshop-failure-details__result" role="status">
        {copyResult?.details === details ? copyResult.message : null}
      </span>
    </details>
  );
}
