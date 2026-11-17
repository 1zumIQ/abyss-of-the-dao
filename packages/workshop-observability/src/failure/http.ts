import type {
  SanitizedWorkshopError,
  WorkshopFailureOutcome,
  WorkshopFailureSubsystem,
} from './contract';
import { sanitizedWorkshopFailureSchema } from './contract';
import { readWorkshopFailureId, WORKSHOP_FAILURE_ID_HEADER } from './support';

/** A completed HTTP rejection crossing a use-case boundary before any work begins. */
export class WorkshopHttpRejection extends Error {
  constructor(readonly response: Response, options?: ErrorOptions) {
    super('Workshop request was rejected before the operation', options);
    this.name = 'WorkshopHttpRejection';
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

export function reportWorkshopHttpFailure(
  reporter: WorkshopHttpFailureReporter,
  error: unknown,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  outcome: WorkshopHttpFailureOutcome,
  request?: Request,
): Response {
  if (error instanceof WorkshopHttpRejection) return error.response;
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
    if (reported.success) {
      const headers = new Headers(outcome.response.headers);
      headers.set(WORKSHOP_FAILURE_ID_HEADER, reported.data.failureId);
      if (readWorkshopFailureId(headers) !== null) {
        return new Response(outcome.response.body, {
          status: outcome.response.status,
          statusText: outcome.response.statusText,
          headers,
        });
      }
    }
  } catch {
    // Reporter dependencies are user-provided seams and remain best-effort.
  }
  return outcome.response;
}
