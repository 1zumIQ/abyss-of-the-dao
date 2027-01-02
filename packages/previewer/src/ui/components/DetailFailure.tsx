'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import { Button } from '@daoyuan/ui/button';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { useLayoutEffect, useRef } from 'react';

import type { FailedRead } from './detail-read';

/** A detail that could not be read: Retry in place, and the report to copy. */
export function DetailFailure({ className, message, failure: { report, retrying }, onRetry }: Readonly<{
  className?: string | undefined;
  message: string;
  failure: FailedRead;
  onRetry(): void;
}>) {
  const t = useTranslations(localPreviewExplorerMessages);
  const retryRef = useRef<HTMLButtonElement | null>(null);
  // The content that replaces this keeps the focus Retry had, on the panel around it.
  useLayoutEffect(() => {
    const button = retryRef.current;
    return () => {
      if (button && button === document.activeElement) button.closest<HTMLElement>('[tabindex="-1"]')?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <>
      {/* A retry that fails again is a new alert. */}
      <p className={className} key={retrying ? 'retrying' : 'failed'} role={retrying ? undefined : 'alert'}>{message}</p>
      <div className="flex flex-wrap gap-2">
        {/* Busy, not disabled: a disabled button would drop the focus. */}
        <Button
          aria-disabled={retrying || undefined}
          onClick={retrying ? undefined : onRetry}
          ref={retryRef}
          size="sm"
          type="button"
          variant="outline"
        >
          {t(retrying ? 'retrying' : 'retry')}
        </Button>
        <CopyDiagnosticsButton report={report} />
      </div>
    </>
  );
}
