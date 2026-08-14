'use client';

import { Button } from '@daoyuan/ui/button';
import { useEffect } from 'react';

import { StatePanel } from '@/modules/shell/static-ui';
import { captureWorkshopClientFailure } from '@/platform/observability/client';
import type { WorkshopFailureSubsystem } from '@/platform/observability';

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
  useEffect(() => {
    captureWorkshopClientFailure(error, { subsystem, operation });
  }, [error, operation, subsystem]);

  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <StatePanel
        title={title}
        description={description}
        action={(
          <Button type="button" onClick={retry}>
            {actionLabel}
          </Button>
        )}
      />
    </div>
  );
}
