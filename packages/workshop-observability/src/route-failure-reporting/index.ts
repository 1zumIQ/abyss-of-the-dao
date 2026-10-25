'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import { useMemo } from 'react';

import {
  isWorkshopBrowserReportingAvailable,
  reportCaughtWorkshopBrowserFailure,
  type WorkshopFailureSubsystem,
} from '@daoyuan/workshop-observability/failure';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';

/**
 * Reporting for the route error screen of one Workshop boundary. Its
 * diagnostics list the operation, then the diagnostic ID once reported.
 */
export function useWorkshopRouteFailureReporting(
  subsystem: WorkshopFailureSubsystem,
  operation: string,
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
        .then((failureId) => formatWorkshopFailureDetails({ failureId, operation })),
      ...(isWorkshopBrowserReportingAvailable() ? {
        upload: (error: Error) => loadReporter()
          .then(({ sendWorkshopClientFailure }) => sendWorkshopClientFailure(error, context)),
      } : {}),
    };
  }, [operation, subsystem]);
}
