'use client';

import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import { DiagnosticsUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { CircleAlert } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

import type { WikiClientFailure } from '@/platform/observability/client-failure';

/** Reports a route boundary's error once and returns the failure for its diagnostics. */
export function useWikiRouteFailure(error: Error, operation: string): WikiClientFailure | null {
  const [report, setReport] = useState<Readonly<{ error: Error; failure: WikiClientFailure }> | null>(null);
  // A route error replaces the page, so a pending site preloader must not hide its actions.
  useAppEntranceReadiness({ ready: false, failed: true });
  useEffect(() => {
    let active = true;
    // Keep the reporter out of the error screen's initial render path.
    void import('@/platform/observability/client-failure')
      .then(({ reportWikiClientFailure }) => {
        const failure = reportWikiClientFailure(error, operation);
        if (active) setReport({ error, failure });
      })
      .catch(() => {
        // Error UI must remain usable when observability is unavailable.
      });
    return () => { active = false; };
  }, [error, operation]);
  return report?.error === error ? report.failure : null;
}

export function WikiFailureDetails({ failure, children }: Readonly<{
  failure: WikiClientFailure | null;
  children?: ReactNode;
}>) {
  if (failure === null) return null;
  const report = [
    ...(failure.failureId === null ? [] : [`Diagnostic ID: ${failure.failureId}`]),
    `Operation: ${failure.operation}`,
  ].join('\n');
  return <DiagnosticsDisclosure report={report}>{children}</DiagnosticsDisclosure>;
}

export function WikiRouteError({
  title,
  description,
  actionLabel,
  retry,
  error,
  operation,
}: Readonly<{
  title: ReactNode;
  description: ReactNode;
  actionLabel: ReactNode;
  retry(): void;
  error: Error;
  operation: string;
}>) {
  const failure = useWikiRouteFailure(error, operation);
  const reportingAvailable = readEnabledSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;
  const upload = useCallback(() => import('@/platform/observability/client-failure')
    .then(({ sendWikiClientFailure }) => sendWikiClientFailure(error, operation)), [error, operation]);
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <StatePanel
        icon={<CircleAlert strokeWidth={1.5} />}
        title={title}
        description={description}
        action={<Button type="button" onClick={retry}>{actionLabel}</Button>}
        details={(
          <WikiFailureDetails failure={failure}>
            {reportingAvailable ? <DiagnosticsUploadSwitch upload={upload} /> : null}
          </WikiFailureDetails>
        )}
      />
    </div>
  );
}
