'use client';

import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import { useMemo } from 'react';

/**
 * Reporting for the route error screen of one Wiki boundary. Its diagnostics
 * appear once the failure is reported and list only its ID and operation. A
 * server-rendered failure shows its render digest instead: the server record
 * holds that digest, while a browser ID would match nothing.
 */
export function useWikiRouteFailureReporting(operation: string, reportingAvailable: boolean): RouteFailureReporting {
  return useMemo(() => {
    // Keep the reporter out of the error screen's initial render path.
    const loadReporter = () => import('./failure');
    return {
      report: (error) => loadReporter().then(({ reportWikiClientFailure }) => {
        const failure = reportWikiClientFailure(error, operation);
        const renderDigest = readRenderDigest(error);
        return [
          ...(renderDigest !== null ? [`Render digest: ${renderDigest}`]
            : failure.failureId === null ? [] : [`Diagnostic ID: ${failure.failureId}`]),
          `Operation: ${failure.operation}`,
        ].join('\n');
      }),
      ...(reportingAvailable ? {
        upload: (error: Error) => loadReporter()
          .then(({ sendWikiClientFailure }) => sendWikiClientFailure(error, operation)),
      } : {}),
    };
  }, [operation, reportingAvailable]);
}
