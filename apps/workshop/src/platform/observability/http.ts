import type { WorkshopFailureSubsystem } from './contract';

export type WorkshopHttpFailureOutcome = Readonly<{
  response: Response;
  status: number;
  code?: string;
}>;

export type WorkshopHttpFailureReporter = (
  error: unknown,
  context: Readonly<{
    boundary: 'http';
    subsystem: WorkshopFailureSubsystem;
    operation: string;
    httpStatus: number;
    httpCode?: string;
  }>,
) => unknown;

export function reportWorkshopHttpFailure(
  reporter: WorkshopHttpFailureReporter,
  error: unknown,
  subsystem: WorkshopFailureSubsystem,
  operation: string,
  outcome: WorkshopHttpFailureOutcome,
): Response {
  try {
    reporter(error, {
      boundary: 'http',
      subsystem,
      operation,
      httpStatus: outcome.status,
      ...(outcome.code === undefined ? {} : { httpCode: outcome.code }),
    });
  } catch {
    // Reporter dependencies are user-provided seams and remain best-effort.
  }
  return outcome.response;
}

