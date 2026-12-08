'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import { useMemo } from 'react';

/**
 * Reporting for the route error screen of one Wiki boundary. Its canonical
 * report appears once the failure is reported: ID, operation, time and causes.
 */
export function useWikiRouteFailureReporting(operation: string, reportingAvailable: boolean): RouteFailureReporting {
  return useMemo(() => {
    // Keep the reporter out of the error screen's initial render path.
    const loadReporter = () => import('./failure');
    return {
      report: (error) => loadReporter().then(({ formatWikiFailureReport, reportWikiClientFailure }) => {
        const failure = reportWikiClientFailure(error, operation);
        return formatWikiFailureReport({
          reference: failure.failureId, operation: failure.operation, time: Date.now(), error,
        });
      }),
      ...(reportingAvailable ? {
        upload: (error: Error) => loadReporter()
          .then(({ sendWikiClientFailure }) => sendWikiClientFailure(error, operation)),
      } : {}),
    };
  }, [operation, reportingAvailable]);
}
