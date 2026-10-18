'use client';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

import { StatePanel } from '@/modules/shell/static-ui';
import { reportCaughtWorkshopBrowserFailure, type WorkshopFailureSubsystem } from '@/platform/observability';
import { WorkshopFailureDetails } from './WorkshopFailureDetails';

export interface WorkshopRouteErrorProps {
  title: string;
  description: string;
  actionLabel: string;
  retry: () => void;
  error: Error;
  subsystem: WorkshopFailureSubsystem;
  operation: string;
}

export function WorkshopRouteError({
  title,
  description,
  actionLabel,
  retry,
  error,
  subsystem,
  operation,
}: Readonly<WorkshopRouteErrorProps>) {
  const [report, setReport] = useState<Readonly<{ error: Error; failureId: string | null }> | null>(null);
  // A route error replaces the page, so a pending site preloader must not hide its retry action.
  useAppEntranceReadiness({ ready: false, failed: true });
  useEffect(() => {
    let active = true;
    // Keep the reporting SDK out of the error screen's initial render path.
    void import('@/platform/observability/client')
      .then(({ reportWorkshopClientFailure }) => reportWorkshopClientFailure(error, { subsystem, operation }))
      .catch(() => reportCaughtWorkshopBrowserFailure(error, { subsystem, operation }))
      .then((failureId) => { if (active) setReport({ error, failureId }); });
    return () => { active = false; };
  }, [error, operation, subsystem]);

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
        details={<WorkshopFailureDetails failureId={report?.error === error ? report.failureId : null} operation={operation} />}
      />
    </div>
  );
}
