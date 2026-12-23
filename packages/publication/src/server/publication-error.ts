import 'server-only';

import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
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
  | 'PUBLICATION_OBJECT_IDENTITY_CONFLICT'
  | 'PUBLICATION_CONFIGURATION_INVALID'
  | 'PUBLICATION_INFRASTRUCTURE_FAILED';

const SAFE_MESSAGES = Object.freeze({
  PUBLICATION_NOT_FOUND: 'The requested publication no longer exists',
  PUBLICATION_FENCE_LOST: 'This publication attempt no longer owns execution',
  PUBLICATION_STATE_CONFLICT: 'The publication is not in the required state',
  PUBLICATION_INPUT_INVALID: 'Frozen publication data is inconsistent',
  PUBLICATION_OBJECT_IDENTITY_CONFLICT: 'An immutable publication object has conflicting content',
  PUBLICATION_CONFIGURATION_INVALID: 'Publication runtime configuration is invalid',
  PUBLICATION_INFRASTRUCTURE_FAILED: 'Publication infrastructure is temporarily unavailable',
} as const satisfies Record<WorkshopPublicationErrorCode, string>);

type PublicationErrorOptions = ErrorOptions & Readonly<{
  retryAfterMs?: number;
  phase?: 'read_status' | 'decode_status' | 'project_status';
}>;

export class WorkshopPublicationError extends Error {
  readonly _tag = 'WorkshopPublicationError';
  readonly retryAfterMs: number | undefined;
  readonly phase: PublicationErrorOptions['phase'];

  constructor(
    readonly code: WorkshopPublicationErrorCode,
    readonly failure: PublicationFailureV1,
    options?: PublicationErrorOptions,
  ) {
    super(failure.safeMessage, options);
    this.name = 'WorkshopPublicationError';
    this.retryAfterMs = options?.retryAfterMs;
    this.phase = options?.phase;
  }
}

/** The error's own facts, with the classification its owner persists beside the code. */
export function projectWorkshopPublicationError(error: unknown): SanitizedWorkshopError {
  const projection = projectWorkshopError(error);
  if (!(error instanceof WorkshopPublicationError)) return projection;
  const { failure: { classification, retryable }, phase } = error;
  return { ...projection, classification, retryable, ...(phase === undefined ? {} : { phase }) };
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

function failureForPersistenceCode(
  code: PublicationPersistenceFailureCode,
  options?: PublicationErrorOptions,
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

type PublicationPersistenceFailure = Extract<PublicationPersistenceResult<never>, { ok: false }>;

/** `phase` names the read that found stored data it could not decode. */
export function publicationPersistenceError(
  { code, cause }: PublicationPersistenceFailure,
  phase?: PublicationErrorOptions['phase'],
): WorkshopPublicationError {
  return failureForPersistenceCode(code, code === 'not_found' ? { cause } : { cause, phase });
}

export function unwrapPublicationPersistenceResult<Value>(result: PublicationPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw publicationPersistenceError(result);
}
