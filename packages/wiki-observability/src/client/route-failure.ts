'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import * as Effect from 'effect/Effect';
import { useMemo } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Reporting for the route error screen of one Wiki boundary. Its canonical
 * report appears once the failure is reported: reference, operation, time and
 * causes. A server-rendered failure's reference is its render digest: the
 * server record holds that digest, while a browser ID would match nothing.
 */
export function useWikiRouteFailureReporting(operation: string, reportingAvailable: boolean): RouteFailureReporting {
  return useMemo(() => {
    // Keep the reporter out of the error screen's initial render path.
    const loadReporter = portStep(() => import('./failure'));
    return {
      report: (error) => runPromise(loadReporter.pipe(Effect.map(({ formatWikiFailureReport, reportWikiClientFailure }) => {
        const failure = reportWikiClientFailure(error, operation);
        return formatWikiFailureReport({
          reference: failure.failureId, operation: failure.operation, time: Date.now(), error,
        });
      }))),
      ...(reportingAvailable ? {
        upload: (error: Error) => runPromise(loadReporter.pipe(
          Effect.andThen(({ sendWikiClientFailure }) => portStep(() => sendWikiClientFailure(error, operation))),
        )),
      } : {}),
    };
  }, [operation, reportingAvailable]);
}
