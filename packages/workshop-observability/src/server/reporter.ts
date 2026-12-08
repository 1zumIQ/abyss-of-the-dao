import 'server-only';

import {
  recordedWorkshopFailureId,
  reportWorkshopHttpFailure,
  WorkshopHttpRejection,
  type WorkshopHttpFailureOutcome,
} from '@daoyuan/workshop-observability/failure';
import {
  sanitizedWorkshopFailureSchema,
  type WorkshopFailureContext,
  type WorkshopFailureSubsystem,
} from '@daoyuan/workshop-observability/failure/contract';
import { setFailureIdHeaders } from '@daoyuan/monitoring/failure-reference';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';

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

/** Reports a failure whose response is built later and returns its identity, if any. */
export function reportWorkshopFailureId(
  error: unknown,
  context: WorkshopFailureContext,
  request?: Request,
): string | undefined {
  const reported = sanitizedWorkshopFailureSchema.safeParse(
    reportWorkshopFailure(error, context, request),
  );
  return reported.success ? reported.data.failureId : recordedWorkshopFailureId(error) ?? undefined;
}

/** Correlates a response with a failure reported earlier in the same request. */
export function withWorkshopFailureId(response: Response, failureId: string | undefined): Response {
  if (failureId !== undefined) setFailureIdHeaders(response.headers, failureId, { legacyWorkshop: true });
  return response;
}

export function mapAndReportWorkshopHttpFailure(
  error: unknown,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  mapError: (error: unknown) => Response | WorkshopHttpFailureOutcome,
  request: Request,
): Response {
  if (error instanceof WorkshopHttpRejection) return error.response;
  const mapped = mapError(error);
  const outcome = mapped instanceof Response
    ? { response: mapped, status: mapped.status }
    : mapped;
  return reportWorkshopHttpFailure(
    reportWorkshopFailure, error, subsystem, operation, outcome, request,
  );
}
