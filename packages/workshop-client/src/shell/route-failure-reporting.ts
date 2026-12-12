'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import { useMemo } from 'react';

import { reportCaughtWorkshopBrowserFailure } from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';

/**
 * Reporting for the route error screen of one Workshop boundary. Its
 * diagnostics list the operation, then the canonical report with the
 * reference, time and cause chain once reported. A server-rendered failure's
 * reference is its render digest: the server record holds that digest, while
 * a browser ID would match nothing.
 */
export function useWorkshopRouteFailureReporting(
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  reportingAvailable: boolean,
): RouteFailureReporting {
  return useMemo(() => {
    const context = { subsystem, operation };
    // Keep the reporting SDK out of the error screen's initial render path.
    const loadReporter = () => import('@daoyuan/workshop-observability/browser-reporter');
    return {
      initialDiagnostics: formatWorkshopFailureDetails({ operation }),
      report: (error) => loadReporter()
        .then(({ reportWorkshopClientFailure }) => reportWorkshopClientFailure(error, context))
        .catch(() => reportCaughtWorkshopBrowserFailure(error, context))
        .then((failureId) => formatWorkshopFailureDetails({ failureId, operation, occurredAt: Date.now(), error })),
      ...(reportingAvailable ? {
        upload: (error: Error) => loadReporter()
          .then(({ sendWorkshopClientFailure }) => sendWorkshopClientFailure(error, context)),
      } : {}),
    };
  }, [operation, reportingAvailable, subsystem]);
}
