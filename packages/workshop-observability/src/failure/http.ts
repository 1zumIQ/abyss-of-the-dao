import type {
  SanitizedWorkshopError,
  WorkshopFailureOutcome,
  WorkshopFailureSubsystem,
} from './contract';
import { sanitizedWorkshopFailureSchema } from './contract';
import { setFailureIdHeaders } from '@daoyuan/monitoring/failure-reference';
import { recordedFailureId } from '@daoyuan/monitoring/recorded-failures';

import { readWorkshopFailureId } from './support';

/** A completed HTTP rejection crossing a use-case boundary before any work begins. */
export class WorkshopHttpRejection extends Error {
  constructor(readonly response: Response, options?: ErrorOptions) {
    super('Workshop request was rejected before the operation', options);
    this.name = 'WorkshopHttpRejection';
  }
}

/** Whether a thrown value is a completed rejection; a value whose prototype lookup throws is not. */
export function isWorkshopHttpRejection(error: unknown): error is WorkshopHttpRejection {
  try {
    return error instanceof WorkshopHttpRejection;
  } catch {
    return false;
  }
}

export type WorkshopHttpFailureOutcome = Readonly<{
  response: Response;
  status: number;
  code?: string;
  workItemId?: string;
  outcome?: WorkshopFailureOutcome;
  errorProjection?: SanitizedWorkshopError;
}>;

export type WorkshopHttpFailureReporter = (
  error: unknown,
  context: Readonly<{
    boundary: 'http';
    subsystem: WorkshopFailureSubsystem;
    operation: string;
    httpStatus: number;
    httpCode?: string;
    workItemId?: string;
    method?: string;
    outcome?: WorkshopFailureOutcome;
    errorProjection?: SanitizedWorkshopError;
  }>,
  request?: Request,
) => unknown;

/**
 * Whether a failure is the request's own cancellation: the client left, and
 * the work ended with the reason of the request's aborted signal. Nobody reads
 * the answer, and no service failed, so it is not reported. Any other failure
 * of a cancelled request still is.
 */
function isRequestCancellation(error: unknown, request: Request | undefined): boolean {
  return request?.signal.aborted === true && error === request.signal.reason;
}

export function reportWorkshopHttpFailure(
  reporter: WorkshopHttpFailureReporter,
  error: unknown,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  outcome: WorkshopHttpFailureOutcome,
  request?: Request,
): Response {
  if (isWorkshopHttpRejection(error)) return error.response;
  if (isRequestCancellation(error, request)) return outcome.response;
  try {
    const method = sanitizedWorkshopFailureSchema.shape.method.safeParse(request?.method);
    const result = reporter(error, {
      boundary: 'http',
      subsystem,
      operation,
      httpStatus: outcome.status,
      ...(method.success && method.data !== undefined ? { method: method.data } : {}),
      ...(outcome.code === undefined ? {} : { httpCode: outcome.code }),
      ...(outcome.workItemId === undefined ? {} : { workItemId: outcome.workItemId }),
      ...(outcome.outcome === undefined ? {} : { outcome: outcome.outcome }),
      ...(outcome.errorProjection === undefined
        ? {}
        : { errorProjection: outcome.errorProjection }),
    }, request);
    const reported = sanitizedWorkshopFailureSchema.safeParse(result);
    // An error an inner owner already logged keeps that record's ID.
    const failureId = reported.success ? reported.data.failureId : recordedFailureId(error);
    if (failureId !== null) {
      const headers = new Headers(outcome.response.headers);
      setFailureIdHeaders(headers, failureId, { legacyWorkshop: true });
      if (readWorkshopFailureId(headers) !== null) {
        return new Response(outcome.response.body, {
          status: outcome.response.status,
          statusText: outcome.response.statusText,
          headers,
        });
      }
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The reporter callback is the channel this failure would go through; when it throws, the mapped response still goes out, only without a failure ID header.
  } catch {}
  return outcome.response;
}
