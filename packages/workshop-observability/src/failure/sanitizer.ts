import { v4 as uuidV4 } from 'uuid';

import {
  sanitizedWorkshopErrorSchema,
  sanitizedWorkshopFailureSchema,
  type SanitizedWorkshopError,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
  type WorkshopFailureEnvironment,
  type WorkshopFailureRuntime,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
} from './contract';

// Workshop failure record v1 bounds: causes nested in an owner-built label
// projection and the record's JSON length. A record past them is rejected, not
// truncated, so they are not Monitoring's reported-failure limits.
const MAX_PROJECTION_CAUSE_DEPTH = 4;
const MAX_FAILURE_RECORD_LENGTH = 16_384;
const ERROR_PROJECTION_KEYS = new Set<PropertyKey>([
  'kind',
  'code',
  'reason',
  'classification',
  'phase',
  'field',
  'variableName',
  'environment',
  'trustDomain',
  'providerStatus',
  'durationMs',
  'budgetMs',
  'origin',
  'checkpoint',
  'hostOperation',
  'hostRelease',
  'writes',
  'retryable',
  'invalidVariables',
  'counters',
  'cause',
]);
const reportedErrorLevelsSymbol = Symbol.for(
  'daoyuan.workshop.observability.reported-error-levels',
);
type ReportedErrorGlobal = typeof globalThis & {
  [reportedErrorLevelsSymbol]?: WeakMap<object, number>;
};

const PROJECTED_LABEL = /^[A-Za-z0-9_.:-]{1,128}$/u;

function ownLabel(error: object, key: string): string | undefined {
  try {
    const value: unknown = Object.getOwnPropertyDescriptor(error, key)?.value;
    return typeof value === 'string' && PROJECTED_LABEL.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The projection of a failure its owner did not project. A tagged error (an
 * Effect `Data.TaggedError` with a `_tag`) is specific by construction, so
 * its tag, `reason` and `code` are the projection; any other value stays the
 * generic `UnknownFailure`, whose events group by their exception.
 */
export function projectWorkshopError(
  error: unknown,
): SanitizedWorkshopError {
  if (typeof error === 'object' && error !== null) {
    const kind = ownLabel(error, '_tag');
    if (kind !== undefined) {
      const reason = ownLabel(error, 'reason');
      const code = ownLabel(error, 'code');
      return Object.freeze({
        kind,
        ...(reason === undefined ? {} : { reason }),
        ...(code === undefined ? {} : { code }),
      });
    }
  }
  return Object.freeze({ kind: 'UnknownFailure' });
}

function normalizeErrorProjection(
  value: unknown,
  depth: number,
  ancestors: ReadonlySet<object>,
): SanitizedWorkshopError | null {
  if (typeof value !== 'object' || value === null || ancestors.has(value)) {
    return null;
  }
  try {
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => !ERROR_PROJECTION_KEYS.has(key))) return null;
    const candidate: Record<string, unknown> = {};
    let cause: unknown;
    let hasCause = false;
    for (const key of keys) {
      if (typeof key !== 'string') return null;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor)) return null;
      if (key === 'cause') {
        cause = descriptor.value;
        hasCause = true;
      } else {
        candidate[key] = descriptor.value;
      }
    }
    const parsed = sanitizedWorkshopErrorSchema.safeParse(candidate);
    if (!parsed.success) return null;
    if (!hasCause) return Object.freeze(parsed.data);
    if (depth >= MAX_PROJECTION_CAUSE_DEPTH) return null;
    const normalizedCause = normalizeErrorProjection(
      cause,
      depth + 1,
      new Set([...ancestors, value]),
    );
    if (normalizedCause === null) return null;
    return Object.freeze({ ...parsed.data, cause: normalizedCause });
  } catch {
    return null;
  }
}

export function normalizeSanitizedWorkshopError(
  value: unknown,
): SanitizedWorkshopError | null {
  return normalizeErrorProjection(value, 0, new Set());
}

export function createWorkshopFailureId(): string {
  try {
    return uuidV4();
  } catch {
    return '00000000-0000-4000-8000-000000000000';
  }
}

function correlationField<Key extends 'executionId' | 'workItemId' | 'attempt' | 'endpoint' | 'renderDigest' | 'stage'>(
  key: Key,
  value: unknown,
): Partial<Record<Key, SanitizedWorkshopFailure[Key]>> {
  const parsed = sanitizedWorkshopFailureSchema.shape[key].safeParse(value);
  return parsed.success && parsed.data !== undefined
    ? { [key]: parsed.data } as Partial<Record<Key, SanitizedWorkshopFailure[Key]>>
    : {};
}

export function createSanitizedWorkshopFailure(
  error: unknown,
  runtime: WorkshopFailureRuntime,
  context: WorkshopFailureContext,
  environment: WorkshopFailureEnvironment = 'unknown',
): SanitizedWorkshopFailure | null {
  try {
    const candidate = {
      schemaVersion: WORKSHOP_FAILURE_SCHEMA_VERSION,
      event: 'workshop.failure',
      failureId: context.failureId ?? createWorkshopFailureId(),
      level: context.level ?? (
        context.httpStatus !== undefined && context.httpStatus < 500
          ? 'warning'
          : 'error'
      ),
      runtime,
      environment,
      boundary: context.boundary,
      subsystem: context.subsystem,
      operation: context.operation,
      ...(context.actionId === undefined ? {} : { actionId: context.actionId }),
      ...(context.httpStatus === undefined ? {} : { httpStatus: context.httpStatus }),
      ...(context.httpCode === undefined ? {} : { httpCode: context.httpCode }),
      ...(context.routeType === undefined ? {} : { routeType: context.routeType }),
      ...(context.method === undefined ? {} : { method: context.method }),
      ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
      // Provider identities are correlation hints: an invalid one is omitted
      // rather than discarding the failure it belongs to.
      ...correlationField('executionId', context.executionId),
      ...correlationField('workItemId', context.workItemId),
      ...correlationField('attempt', context.attempt),
      ...correlationField('endpoint', context.endpoint?.split('?', 1)[0]),
      ...correlationField('renderDigest', context.renderDigest),
      ...correlationField('stage', context.stage),
      ...(context.retryable === undefined ? {} : { retryable: context.retryable }),
      ...(context.outcome === undefined ? {} : { outcome: context.outcome }),
      error: context.errorProjection === undefined
        ? projectWorkshopError(error)
        : normalizeSanitizedWorkshopError(context.errorProjection),
    };
    if (candidate.error === null) return null;
    const parsed = sanitizedWorkshopFailureSchema.safeParse(candidate);
    if (!parsed.success) return null;
    const serialized = JSON.stringify(parsed.data);
    return serialized.length <= MAX_FAILURE_RECORD_LENGTH
      ? Object.freeze(parsed.data)
      : null;
  } catch {
    return null;
  }
}

function levelWeight(level: 'warning' | 'error' | 'fatal'): number {
  return level === 'warning' ? 1 : level === 'error' ? 2 : 3;
}

function reportedErrorLevels(): WeakMap<object, number> {
  const scope = globalThis as ReportedErrorGlobal;
  return scope[reportedErrorLevelsSymbol] ??= new WeakMap<object, number>();
}

export function markWorkshopErrorReported(
  error: unknown,
  level: 'warning' | 'error' | 'fatal',
): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    const next = levelWeight(level);
    const levels = reportedErrorLevels();
    const previous = levels.get(error) ?? 0;
    if (previous >= next) return true;
    levels.set(error, next);
    return false;
  } catch {
    return false;
  }
}

const reportedFailureIdsSymbol = Symbol.for('daoyuan.workshop.reported-failure-ids');

type ReportedFailureIdGlobal = typeof globalThis & {
  [reportedFailureIdsSymbol]?: WeakMap<object, string>;
};

function reportedFailureIds(): WeakMap<object, string> {
  const scope = globalThis as ReportedFailureIdGlobal;
  return scope[reportedFailureIdsSymbol] ??= new WeakMap<object, string>();
}

/** Remembers the record an error was logged under, for responses mapped from it later. */
export function rememberWorkshopFailureId(error: unknown, failureId: string): void {
  if (typeof error !== 'object' || error === null) return;
  try {
    reportedFailureIds().set(error, failureId);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Remembering the record ID only lets a later mapped response reuse it; when the WeakMap refuses the key, that response gets its own record instead.
  } catch {}
}

/**
 * The failure ID an error was already logged under in this isolate. A response
 * mapped from an error an inner owner reported carries that record's ID instead
 * of none, so the ID a user sees always resolves to a record.
 */
export function recordedWorkshopFailureId(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  try {
    return reportedFailureIds().get(error) ?? null;
  } catch {
    return null;
  }
}

export function wasWorkshopErrorReported(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    return reportedErrorLevels().has(error);
  } catch {
    return false;
  }
}

/** Keep local capture and the final privacy filter on the same grouping policy. */
export function workshopFailureFingerprint(
  failure: SanitizedWorkshopFailure,
): string[] {
  const projected = failure.error;
  // Fallback labels describe the reporting boundary, not the underlying cause.
  // Retain SDK exception grouping for these failures in every runtime.
  if (projected.reason === undefined && (
    projected.kind === 'UnknownFailure'
    || projected.code === 'PUBLICATION_WORKFLOW_RUNTIME_FAILED'
  )) {
    return [
      '{{ default }}', 'workshop', failure.runtime, failure.subsystem, failure.operation,
      ...(projected.phase === undefined ? [] : [projected.phase]),
      ...(projected.code === undefined ? [] : [projected.code]),
    ];
  }
  return [
    'workshop', failure.subsystem, failure.operation,
    projected.reason ?? projected.code ?? projected.kind,
    ...(projected.phase === undefined ? [] : [projected.phase]),
    ...(projected.field === undefined ? [] : [projected.field]),
    ...(projected.providerStatus === undefined ? [] : [String(projected.providerStatus)]),
  ];
}
