import 'server-only';

import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
  type WorkshopFailureContext,
  type WorkshopFailureSubsystem,
  type WorkshopHttpFailureOutcome,
} from '@/platform/observability';

export type WorkshopFailureReporter = (
  error: unknown,
  context: WorkshopFailureContext,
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
): unknown {
  try {
    return (globalThis as ReporterGlobal)[reporterSymbol]?.(error, context);
  } catch {
    return undefined;
  }
}

function materializeProjectedError(
  projected: SanitizedWorkshopError,
): Error {
  const error = new Error('Workshop terminal failure');
  error.name = projected.kind;
  const properties: Record<string, unknown> = {};
  for (const field of [
    'code',
    'reason',
    'classification',
    'phase',
    'variableName',
    'environment',
    'trustDomain',
    'retryable',
    'invalidVariables',
  ] as const) {
    const value = projected[field];
    if (value !== undefined) properties[field] = value;
  }
  if (projected.cause !== undefined) {
    properties.cause = materializeProjectedError(projected.cause);
  }
  return Object.assign(error, properties);
}

/**
 * Rehydrates only an already-sanitized projection at a runtime-capable step.
 * Workflow event logs therefore never persist the original Error or message.
 */
export function reportProjectedWorkshopFailure(
  projected: unknown,
  context: WorkshopFailureContext,
): boolean {
  try {
    const parsed = sanitizedWorkshopErrorSchema.safeParse(projected);
    if (!parsed.success) return false;
    const result = reportWorkshopFailure(
      materializeProjectedError(parsed.data),
      context,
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
  });
  return outcome.response;
}
