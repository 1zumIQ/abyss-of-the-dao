import 'server-only';

import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

import type {
  PublicationPersistenceFailureCode,
  PublicationPersistenceResult,
} from './persistence';

import {
  publicationFailureDataSchemaV1,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';

export type WorkshopPublicationErrorCode =
  | 'PUBLICATION_NOT_FOUND'
  | 'PUBLICATION_FENCE_LOST'
  | 'PUBLICATION_STATE_CONFLICT'
  | 'PUBLICATION_INPUT_INVALID'
  | 'PUBLICATION_SOURCE_UNAVAILABLE'
  | 'PUBLICATION_SOURCE_INTEGRITY_FAILED'
  | 'PUBLICATION_OBJECT_IDENTITY_CONFLICT'
  | 'PUBLICATION_OBJECT_IDENTITY_INCOMPLETE'
  | 'PUBLICATION_BUILD_FAILED'
  | 'PUBLICATION_CONFIGURATION_INVALID'
  | 'PUBLICATION_FINALIZATION_FAILED'
  | 'PUBLICATION_CLEANUP_NOT_READY'
  | 'PUBLICATION_CLEANUP_IDENTITY_CONFLICT'
  | 'PUBLICATION_INFRASTRUCTURE_FAILED';

const SAFE_MESSAGES = Object.freeze({
  PUBLICATION_NOT_FOUND: 'The requested publication no longer exists',
  PUBLICATION_FENCE_LOST: 'This publication attempt no longer owns execution',
  PUBLICATION_STATE_CONFLICT: 'The publication is not in the required state',
  PUBLICATION_INPUT_INVALID: 'Frozen publication data is inconsistent',
  PUBLICATION_SOURCE_UNAVAILABLE: 'A frozen publication source is temporarily unavailable',
  PUBLICATION_SOURCE_INTEGRITY_FAILED: 'A frozen publication source failed integrity checks',
  PUBLICATION_OBJECT_IDENTITY_CONFLICT: 'An immutable publication object has conflicting content',
  PUBLICATION_OBJECT_IDENTITY_INCOMPLETE: 'Publication object identity is incomplete',
  PUBLICATION_BUILD_FAILED: 'The publication artifact could not be built safely',
  PUBLICATION_CONFIGURATION_INVALID: 'Publication runtime configuration is invalid',
  PUBLICATION_FINALIZATION_FAILED: 'The publication could not be finalized',
  PUBLICATION_CLEANUP_NOT_READY: 'Publication cleanup is waiting for the workflow to stop',
  PUBLICATION_CLEANUP_IDENTITY_CONFLICT: 'Publication cleanup found an unexpected object',
  PUBLICATION_INFRASTRUCTURE_FAILED: 'Publication infrastructure is temporarily unavailable',
} as const satisfies Record<WorkshopPublicationErrorCode, string>);

type PublicationErrorOptions = ErrorOptions & Readonly<{
  retryAfterMs?: number;
  phase?: 'read_status' | 'decode_status' | 'project_status';
}>;

const publicationErrorProjections = new WeakMap<object, SanitizedWorkshopError>();

export class WorkshopPublicationError extends Error {
  constructor(
    readonly code: WorkshopPublicationErrorCode,
    readonly failure: PublicationFailureV1,
    options?: PublicationErrorOptions,
  ) {
    super(failure.safeMessage, options);
    this.name = 'WorkshopPublicationError';
    this.retryAfterMs = options?.retryAfterMs;
    publicationErrorProjections.set(this, Object.freeze({
      kind: 'WorkshopPublicationError',
      code,
      classification: failure.classification,
      retryable: failure.retryable,
      ...(options?.phase === undefined ? {} : { phase: options.phase }),
    }));
  }

  readonly retryAfterMs: number | undefined;
}

/** Only constructor-owned labels are logged; causes and source data stay private. */
export function projectWorkshopPublicationError(error: unknown): SanitizedWorkshopError {
  return typeof error === 'object' && error !== null
    ? publicationErrorProjections.get(error) ?? { kind: 'UnknownFailure' }
    : { kind: 'UnknownFailure' };
}

export function publicationError(
  code: WorkshopPublicationErrorCode,
  failure: Omit<PublicationFailureV1, 'code' | 'safeMessage'>
    & Readonly<{ safeMessage?: string }>,
  options?: PublicationErrorOptions,
): WorkshopPublicationError {
  return new WorkshopPublicationError(code, publicationFailureDataSchemaV1.parse({
    code,
    classification: failure.classification,
    retryable: failure.retryable,
    safeMessage: failure.safeMessage ?? SAFE_MESSAGES[code],
  }), options);
}

export function isFenceLost(error: unknown): boolean {
  return error instanceof WorkshopPublicationError
    && error.code === 'PUBLICATION_FENCE_LOST';
}

function failureForPersistenceCode(
  code: PublicationPersistenceFailureCode,
  options?: ErrorOptions,
): ReturnType<typeof publicationError> {
  switch (code) {
    case 'not_found':
      return publicationError('PUBLICATION_NOT_FOUND', {
        classification: 'publication_terminated',
        retryable: false,
      }, options);
    case 'fence_lost':
      return publicationError('PUBLICATION_FENCE_LOST', {
        classification: 'publication_terminated',
        retryable: false,
      }, options);
    case 'state_conflict':
      return publicationError('PUBLICATION_STATE_CONFLICT', {
        classification: 'publication_terminated',
        retryable: false,
      }, options);
    case 'data_integrity':
      return publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity',
        retryable: false,
      }, options);
    case 'object_conflict':
      return publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
        classification: 'object_verification',
        retryable: false,
      }, options);
    case 'infrastructure':
      return publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
        classification: 'infrastructure',
        retryable: true,
      }, options);
  }
}

export function unwrapPublicationPersistenceResult<Value>(result: PublicationPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw failureForPersistenceCode(result.code, { cause: result.cause });
}
