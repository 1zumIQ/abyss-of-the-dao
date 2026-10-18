'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { ChevronDown } from 'lucide-react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

import { messages } from './messages';
import { WorkshopCopyErrorButton } from './WorkshopCopyErrorButton';

export function WorkshopFailureDetails(props: WorkshopFailureDetailsData) {
  const translateCopy = useTranslations(messages);
  const details = formatWorkshopFailureDetails(props);
  if (!details) return null;

  return (
    <details className="c-workshop-failure-details">
      <summary>
        <ChevronDown className="c-workshop-failure-details__chevron" aria-hidden="true" />
        {translateCopy("workshoperrorreportingsettings.diagnostics")}
      </summary>
      <pre className="c-workshop-failure-details__text">{details}</pre>
      <WorkshopCopyErrorButton
        failure={props}
        label={translateCopy('workshopfailuredetails.copyDiagnostics')}
        failureHint={translateCopy('workshopfailuredetails.automaticCopyingFailedSelectTheInformationAboveToCopy')}
      />
    </details>
  );
}
