import 'server-only';

import {
  isWorkshopHttpRejection,
  reportWorkshopHttpFailure,
  type WorkshopHttpFailureOutcome,
} from '@daoyuan/workshop-observability/failure';
import {
  sanitizedWorkshopFailureSchema,
  type WorkshopFailureContext,
  type WorkshopFailureSubsystem,
} from '@daoyuan/workshop-observability/failure/contract';
import { setFailureIdHeaders } from '@daoyuan/monitoring/failure-reference';
import { isFailureRecorded, recordedFailureId } from '@daoyuan/monitoring/recorded-failures';
import type { WorkshopFailureReporter } from '@daoyuan/workshop-observability/failure/contract';

import { reportUnregisteredWorkshopFailure, writeInternalFailure } from './logtape';
import { readWorkshopReporterSlot, writeWorkshopReporterSlot } from './reporter-slot';

export function installWorkshopFailureReporter(
  reporter: WorkshopFailureReporter,
): void {
  writeWorkshopReporterSlot(reporter);
}

/**
 * Reports a failure through the installed Workshop reporter. Without one, or
 * when it throws, the failure is written as a structured console record with
 * its own ID instead of vanishing, so a response mapped from it still carries an ID that
 * resolves to a record.
 */
export function reportWorkshopFailure(
  error: unknown,
  context: WorkshopFailureContext,
  request?: Request,
): unknown {
  const reporter = readWorkshopReporterSlot();
  if (reporter === undefined) return reportUnregisteredWorkshopFailure(error, context);
  try {
    return reporter(error, context, request);
  } catch (reportingError) {
    writeInternalFailure(console, { exception: error, context, reportingError });
    return reportUnregisteredWorkshopFailure(error, context, 'failed');
  }
}

/**
 * Reports a failure an entry point saw no owner report: a Cron pass, a Queue
 * batch or an alarm that threw. A failure whose cause chain an owner already
 * reported is not reported again.
 */
export function reportWorkshopEntryFailure(
  error: unknown,
  context: Omit<WorkshopFailureContext, 'errorProjection'>,
): void {
  try {
    if (isFailureRecorded(error, context.level ?? 'error')) return;
    reportWorkshopFailure(error, context);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Reporting never replaces the failure the runtime receives.
  } catch {}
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
  return reported.success ? reported.data.failureId : recordedFailureId(error) ?? undefined;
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
  if (isWorkshopHttpRejection(error)) return error.response;
  const mapped = mapError(error);
  const outcome = mapped instanceof Response
    ? { response: mapped, status: mapped.status }
    : mapped;
  return reportWorkshopHttpFailure(
    reportWorkshopFailure, error, subsystem, operation, outcome, request,
  );
}
