import 'server-only';

import {
  normalizeSanitizedWorkshopError,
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

/**
 * Reports only an already-sanitized projection at a runtime-capable step.
 * Workflow event logs therefore never persist the original Error or message.
 */
export function reportProjectedWorkshopFailure(
  projected: unknown,
  context: WorkshopFailureContext,
): boolean {
  try {
    const projection = normalizeSanitizedWorkshopError(projected);
    if (projection === null) return false;
    const result = reportWorkshopFailure(
      new Error('Workshop terminal failure'),
      { ...context, errorProjection: projection },
    );
    return result !== null && result !== undefined;
  } catch {
    return false;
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
  reportWorkshopFailure(error, {
    boundary: 'http',
    subsystem,
    operation,
    httpStatus: outcome.status,
    ...(outcome.code === undefined ? {} : { httpCode: outcome.code }),
    ...(outcome.errorProjection === undefined
      ? {}
      : { errorProjection: outcome.errorProjection }),
  }, request);
  return outcome.response;
}
