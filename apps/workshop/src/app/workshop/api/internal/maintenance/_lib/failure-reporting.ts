import 'server-only';

import {
  readWorkshopProviderRequestId,
} from '#workshop/provider/request-identity';

const MAX_ERROR_CAUSE_DEPTH = 4;
const MAX_ERROR_LABELS = 16;
const operationalLabelPattern = /^[A-Za-z0-9_.:-]{1,128}$/u;

const safeStringFields = Object.freeze([
  'name',
  'code',
  'reason',
  'boundary',
  'classification',
  'phase',
  'variableName',
  'environment',
  'trustDomain',
] as const);

const safeBooleanFields = Object.freeze([
  'retryable',
] as const);

export type WorkshopMaintenanceTarget =
  | 'assets'
  | 'publication-cleanup'
  | 'registry';

export type WorkshopMaintenanceFailureReporter = (
  request: Request,
  error: unknown,
) => void;

function operationalLabel(value: unknown): string | undefined {
  return typeof value === 'string' && operationalLabelPattern.test(value)
    ? value
    : undefined;
}

function projectError(
  error: unknown,
  depth: number,
  ancestors: ReadonlySet<object>,
): Readonly<Record<string, unknown>> {
  if (typeof error !== 'object' || error === null) {
    return Object.freeze({ name: 'UnknownFailure' });
  }
  if (ancestors.has(error)) {
    return Object.freeze({ name: 'CircularErrorCause' });
  }

  const candidate = error as Readonly<Record<string, unknown>>;
  const projection: Record<string, unknown> = {};
  for (const field of safeStringFields) {
    const value = operationalLabel(candidate[field]);
    if (value !== undefined) projection[field] = value;
  }
  for (const field of safeBooleanFields) {
    if (typeof candidate[field] === 'boolean') projection[field] = candidate[field];
  }

  if (Array.isArray(candidate.invalidVariables)) {
    const invalidVariables = candidate.invalidVariables
      .map(operationalLabel)
      .filter((value): value is string => value !== undefined)
      .slice(0, MAX_ERROR_LABELS);
    if (invalidVariables.length > 0) projection.invalidVariables = invalidVariables;
  }

  if (depth < MAX_ERROR_CAUSE_DEPTH && candidate.cause !== undefined) {
    projection.cause = projectError(
      candidate.cause,
      depth + 1,
      new Set([...ancestors, error]),
    );
  }

  if (projection.name === undefined) projection.name = 'OperationalFailure';
  return Object.freeze(projection);
}

export function projectWorkshopMaintenanceFailure(
  error: unknown,
): Readonly<Record<string, unknown>> {
  return projectError(error, 0, new Set());
}

export function createWorkshopMaintenanceFailureReporter(
  target: WorkshopMaintenanceTarget,
): WorkshopMaintenanceFailureReporter {
  return (request, error) => {
    const requestId = operationalLabel(readWorkshopProviderRequestId(request));
    console.error(JSON.stringify({
      level: 'error',
      event: 'workshop.maintenance.failed',
      target,
      ...(requestId === undefined ? {} : { requestId }),
      error: projectWorkshopMaintenanceFailure(error),
    }));
  };
}
