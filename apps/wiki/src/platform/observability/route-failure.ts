'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import { useMemo } from 'react';

import { isWikiBrowserReportingAvailable } from './browser-reporting';

/**
 * Reporting for the route error screen of one Wiki boundary. Its diagnostics
 * appear once the failure is reported and list only its ID and operation.
 */
export function useWikiRouteFailureReporting(operation: string): RouteFailureReporting {
  return useMemo(() => {
    // Keep the reporter out of the error screen's initial render path.
    const loadReporter = () => import('./client-failure');
    return {
      report: (error) => loadReporter().then(({ reportWikiClientFailure }) => {
        const failure = reportWikiClientFailure(error, operation);
        return [
          ...(failure.failureId === null ? [] : [`Diagnostic ID: ${failure.failureId}`]),
          `Operation: ${failure.operation}`,
        ].join('\n');
      }),
      ...(isWikiBrowserReportingAvailable() ? {
        upload: (error: Error) => loadReporter()
          .then(({ sendWikiClientFailure }) => sendWikiClientFailure(error, operation)),
      } : {}),
    };
  }, [operation]);
}
