'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Check, CircleAlert, Copy } from 'lucide-react';
import { useState } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

import { messages } from './messages';

export function WorkshopCopyErrorButton({ failure, label: idleLabel, failureHint }: Readonly<{
  failure: WorkshopFailureDetailsData | readonly WorkshopFailureDetailsData[];
  label?: string;
  failureHint?: string;
}>) {
  const translateCopy = useTranslations(messages);
  const failures = 'length' in failure ? failure : [failure];
  const details = failures.map(formatWorkshopFailureDetails).filter(Boolean).join('\n\n');
  const [copyResult, setCopyResult] = useState<Readonly<{
    details: string;
    status: 'copied' | 'failed';
  }> | null>(null);
  if (!details) return null;

  const status = copyResult?.details === details ? copyResult.status : null;
  const actionLabel = idleLabel ?? translateCopy('workshopcopyerrorbutton.copyError');
  const label = status === 'copied'
    ? translateCopy('workshopcopyerrorbutton.copied')
    : status === 'failed'
      ? translateCopy('workshopcopyerrorbutton.copyFailedTryAgain')
      : actionLabel;
  const hint = status === 'copied'
    ? translateCopy('workshopfailuredetails.copiedIncludeThisInformationWhenReportingTheIssue')
    : status === 'failed'
      ? failureHint ?? label
      : label;

  async function copy() {
    try {
      await navigator.clipboard.writeText(details);
      setCopyResult({ details, status: 'copied' });
    } catch {
      setCopyResult({ details, status: 'failed' });
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="c-workshop-copy-button"
        data-state={status ?? 'idle'}
        aria-label={status === 'copied' ? translateCopy('workshopcopyerrorbutton.copiedCopyAgain', { action: actionLabel }) : undefined}
        title={hint}
        onClick={() => { void copy(); }}
      >
        {status === 'copied' ? <Check aria-hidden="true" /> : status === 'failed' ? <CircleAlert aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {label}
      </Button>
      <span className={status === 'failed' && failureHint ? 'c-workshop-copy-failure' : 'sr-only'} role="status">
        {status ? hint : null}
      </span>
    </>
  );
}
