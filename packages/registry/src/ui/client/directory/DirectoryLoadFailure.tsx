'use client';

import { Button } from '@daoyuan/ui/button';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

/** A part of the directory that could not be read, beside the parts that could. */
export function DirectoryLoadFailure({ failure, message, onRetry, retryLabel }: Readonly<{
  /** Absent when the Registry status already shows the failure. */
  failure: WorkshopFailureDetailsData | null;
  message: string;
  onRetry: () => void;
  retryLabel: string;
}>) {
  return (
    <div role="alert" className="c-directory-load-status">
      {message}
      <Button type="button" variant="outline" onClick={onRetry}>{retryLabel}</Button>
      {failure === null ? null : <FailureDetails {...failure} line />}
    </div>
  );
}
