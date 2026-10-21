'use client';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { CircleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { reportCaughtWorkshopBrowserFailure, type WorkshopFailureSubsystem } from '@/platform/observability';
import { FailureDetails } from './FailureDetails';

export interface RouteErrorProps {
  title: string;
  description: string;
  actionLabel: string;
  retry: () => void;
  error: Error;
  subsystem: WorkshopFailureSubsystem;
  operation: string;
}

/** Reports a route boundary's error once and returns the failure ID for its diagnostics. */
export function useRouteFailureId(
  error: Error,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
): string | null {
  const [report, setReport] = useState<Readonly<{ error: Error; failureId: string | null }> | null>(null);
  // A route error replaces the page, so a pending site preloader must not hide its retry action.
  useAppEntranceReadiness({ ready: false, failed: true });
  useEffect(() => {
    let active = true;
    // Keep the reporting SDK out of the error screen's initial render path.
    void import('@/platform/observability/browser-reporter')
      .then(({ reportWorkshopClientFailure }) => reportWorkshopClientFailure(error, { subsystem, operation }))
      .catch(() => reportCaughtWorkshopBrowserFailure(error, { subsystem, operation }))
      .then((failureId) => { if (active) setReport({ error, failureId }); });
    return () => { active = false; };
  }, [error, operation, subsystem]);
  return report?.error === error ? report.failureId : null;
}

export function RouteError({
  title,
  description,
  actionLabel,
  retry,
  error,
  subsystem,
  operation,
}: Readonly<RouteErrorProps>) {
  const failureId = useRouteFailureId(error, subsystem, operation);
  const reportingAvailable = readEnabledSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;
  const upload = useCallback(() => import('@/platform/observability/browser-reporter')
    .then(({ sendWorkshopClientFailure }) => sendWorkshopClientFailure(error, { subsystem, operation })),
  [error, operation, subsystem]);

  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <StatePanel
        icon={<CircleAlert strokeWidth={1.5} />}
        title={title}
        description={description}
        action={(
          <Button type="button" onClick={retry}>
            {actionLabel}
          </Button>
        )}
        details={(
          <FailureDetails failureId={failureId} operation={operation}>
            {reportingAvailable ? <DiagnosticsUploadSwitch upload={upload} /> : null}
          </FailureDetails>
        )}
      />
    </div>
  );
}
