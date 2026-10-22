import 'server-only';

import {
  reportWorkshopHttpFailure,
  type WorkshopFailureContext,
  type WorkshopFailureSubsystem,
  type WorkshopHttpFailureOutcome,
} from '@/platform/observability';

export type WorkshopFailureReporter = (
  error: unknown,
  context: WorkshopFailureContext,
  request?: Request,
) => unknown;

const reporterSymbol = Symbol.for('daoyuan.workshop.failure-reporter');

type ReporterGlobal = typeof globalThis & {
  [reporterSymbol]?: WorkshopFailureReporter;
};

export function installWorkshopFailureReporter(
  reporter: WorkshopFailureReporter,
): void {
  (globalThis as ReporterGlobal)[reporterSymbol] = reporter;
}

export function reportWorkshopFailure(
  error: unknown,
  context: WorkshopFailureContext,
  request?: Request,
): unknown {
  try {
    return (globalThis as ReporterGlobal)[reporterSymbol]?.(error, context, request);
  } catch {
    return undefined;
  }
}

export function mapAndReportWorkshopHttpFailure(
  error: unknown,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  mapError: (error: unknown) => Response | WorkshopHttpFailureOutcome,
  request: Request,
): Response {
  const mapped = mapError(error);
  const outcome = mapped instanceof Response
    ? { response: mapped, status: mapped.status }
    : mapped;
  return reportWorkshopHttpFailure(
    reportWorkshopFailure, error, subsystem, operation, outcome, request,
  );
}
