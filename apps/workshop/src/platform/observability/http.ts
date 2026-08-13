import type {
  SanitizedWorkshopError,
  WorkshopFailureSubsystem,
} from './contract';

export type WorkshopHttpFailureOutcome = Readonly<{
  response: Response;
  status: number;
  code?: string;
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
  try {
    reporter(error, {
      boundary: 'http',
      subsystem,
      operation,
      httpStatus: outcome.status,
      ...(outcome.code === undefined ? {} : { httpCode: outcome.code }),
      ...(outcome.errorProjection === undefined
        ? {}
        : { errorProjection: outcome.errorProjection }),
    }, request);
  } catch {
    // Reporter dependencies are user-provided seams and remain best-effort.
  }
  return outcome.response;
}
