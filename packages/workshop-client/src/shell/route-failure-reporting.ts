'use client';

import type { RouteFailureReporting } from '@daoyuan/ui/route-error';
import * as Effect from 'effect/Effect';
import { useMemo } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
      report: (error) => runPromise(portStep(loadReporter).pipe(
        Effect.flatMap(({ reportWorkshopClientFailure }) => portStep(() => reportWorkshopClientFailure(error, context))),
        // The reporter that could not load or report is replaced by the caught-failure report, which still names a reference.
        Effect.catch(() => portStep(() => reportCaughtWorkshopBrowserFailure(error, context))),
        Effect.map((failureId) => formatWorkshopFailureDetails({ failureId, operation, occurredAt: Date.now(), error })),
      )),
      ...(reportingAvailable ? {
        upload: (error: Error) => runPromise(portStep(loadReporter).pipe(
          Effect.flatMap(({ sendWorkshopClientFailure }) => portStep(() => sendWorkshopClientFailure(error, context))),
        )),
      } : {}),
    };
  }, [operation, reportingAvailable, subsystem]);
}
