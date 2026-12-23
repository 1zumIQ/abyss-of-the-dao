import { readFailureFacts, readFailureFault } from '@daoyuan/monitoring/failure-facts';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';
import { createFailureId } from '@daoyuan/monitoring/failure-reference';

import {
  sanitizedErrorFields,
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
const ERROR_PROJECTION_KEYS: ReadonlySet<PropertyKey> = new Set([...Object.keys(sanitizedErrorFields.shape), 'cause']);

/**
 * The projection of a failure its owner did not project: what a tagged error
 * states about itself. Any other value is an unknown defect, whose events
 * group by their exception. An owner that adds a phase or counters to an
 * error it does not know spreads this projection instead of naming a kind.
 */
export function projectWorkshopError(
  error: unknown,
): SanitizedWorkshopError {
  const facts = readFailureFacts(error);
  if (facts === undefined) return Object.freeze({ kind: 'UnknownFailure' });
  const { kind, reason, code } = facts;
  return Object.freeze({
    kind,
    ...(reason === undefined ? {} : { reason }),
    ...(code === undefined ? {} : { code }),
  });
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
    // Null is the refusal: the reporter then writes the original exception as an internal failure.
    return null;
  }
}

export function normalizeSanitizedWorkshopError(
  value: unknown,
): SanitizedWorkshopError | null {
  return normalizeErrorProjection(value, 0, new Set());
}

function correlationField<Key extends 'executionId' | 'workItemId' | 'attempt' | 'endpoint' | 'route' | 'renderDigest' | 'stage'>(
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
    const fault = readFailureFault(error);
    const candidate = {
      schemaVersion: WORKSHOP_FAILURE_SCHEMA_VERSION,
      event: 'workshop.failure',
      failureId: context.failureId ?? createFailureId(),
      level: context.level ?? (
        context.httpStatus !== undefined && context.httpStatus >= 400 && context.httpStatus < 500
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
      ...correlationField('route', context.route),
      ...correlationField('stage', context.stage ?? readFailureFacts(error)?.stage),
      ...(context.terminal === undefined ? {} : { terminal: context.terminal }),
      ...(context.retryable === undefined ? {} : { retryable: context.retryable }),
      ...(context.outcome === undefined ? {} : { outcome: context.outcome }),
      ...(fault === undefined ? {} : { fault }),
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
    // Null is the refusal: the reporter then writes the original exception as an internal failure.
    return null;
  }
}

/**
 * The one reading of a record's stage and reason. The Sentry tags and the
 * report a user copies both take it, so they name a failure alike.
 */
export function describeWorkshopFailure(failure: SanitizedWorkshopFailure): Readonly<{
  stage: string | undefined;
  reason: string | undefined;
}> {
  const { phase, reason, code, classification } = failure.error;
  return {
    stage: phase ?? failure.stage ?? failure.fault?.stage,
    // Never the HTTP code: a public `SERVICE_UNAVAILABLE` answers for unrelated causes.
    reason: reason ?? code ?? failure.fault?.reason ?? (classification === 'unknown' ? undefined : classification),
  };
}

/** Keep local capture and the final privacy filter on the same grouping policy. */
export function workshopFailureFingerprint(
  failure: SanitizedWorkshopFailure,
): string[] {
  const { kind, reason, code, phase, field, providerStatus } = failure.error;
  // Fallback labels describe the reporting boundary, not the underlying cause.
  const unclassified = reason === undefined
    && (kind === 'UnknownFailure' || code === 'PUBLICATION_WORKFLOW_RUNTIME_FAILED');
  return failureFingerprint({
    app: 'workshop',
    runtime: failure.runtime,
    owner: [failure.subsystem, failure.operation],
    fault: failure.fault,
    classification: unclassified ? undefined : reason ?? code ?? kind,
    detail: unclassified
      ? [phase, code]
      : [phase, field, providerStatus === undefined ? undefined : String(providerStatus)],
    httpStatus: failure.httpStatus,
  });
}
