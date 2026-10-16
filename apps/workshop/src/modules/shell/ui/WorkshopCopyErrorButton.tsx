'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

import { formatWorkshopFailureDetails, type WorkshopFailureDetailsData } from '@/platform/observability/support';

import { messages } from './messages';

export function WorkshopCopyErrorButton({ failure }: Readonly<{
  failure: WorkshopFailureDetailsData | readonly WorkshopFailureDetailsData[];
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
  const label = status === 'copied'
    ? translateCopy('workshopcopyerrorbutton.copied')
    : status === 'failed'
      ? translateCopy('workshopcopyerrorbutton.copyFailedTryAgain')
      : translateCopy('workshopcopyerrorbutton.copyError');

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
      <Button type="button" size="sm" variant="outline" onClick={() => { void copy(); }}>
        {status === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {label}
      </Button>
      <span className="sr-only" role="status">{status ? label : null}</span>
    </>
  );
}
