import 'server-only';

import {
  BlobServiceRateLimited,
} from '@vercel/blob';

import {
  DymodArchiveError,
  DymodContentCompilerError,
  DymodSigningKeyUnavailableError,
  DymodSignatureVerificationError,
  WorkshopDymodKeyConfigurationError,
} from '@/modules/dymod/server';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobConfigurationError,
  WorkshopBlobOperationTimeoutError,
} from '@/platform/blob/server';
import { WorkshopDatabaseConfigurationError } from '@/platform/database/server';

import {
  PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS,
  publicationFailureDataSchemaV1,
  type PublicationFailureV1,
} from '@/modules/publication/domain';
import { PublicationAuthoringSnapshotError } from './authoring-snapshot';
import { PublicationArtifactInputError } from './artifact-builder';
import { PublicationImageVerificationError } from './image-verifier';
import { PublicationObjectStorageError } from './object-storage';

export type PublicationExecutionPhase =
  | 'workflow_start'
  | 'claim'
  | 'planning'
  | 'asset_copy'
  | 'artifact_build'
  | 'artifact_write'
  | 'finalization'
  | 'cleanup';

export type ClassifiedPublicationFailure = Readonly<{
  failure: PublicationFailureV1;
  retryAfterMs?: number;
}>;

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

export class WorkshopPublicationError extends Error {
  constructor(
    readonly code: WorkshopPublicationErrorCode,
    readonly failure: PublicationFailureV1,
    options?: ErrorOptions & Readonly<{ retryAfterMs?: number }>,
  ) {
    super(failure.safeMessage, options);
    this.name = 'WorkshopPublicationError';
    this.retryAfterMs = options?.retryAfterMs;
  }

  readonly retryAfterMs: number | undefined;
}

export function publicationError(
  code: WorkshopPublicationErrorCode,
  failure: Omit<PublicationFailureV1, 'code' | 'safeMessage'>
    & Readonly<{ safeMessage?: string }>,
  options?: ErrorOptions & Readonly<{ retryAfterMs?: number }>,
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

function classificationForPhase(
  phase: PublicationExecutionPhase,
): PublicationFailureV1['classification'] {
  switch (phase) {
    case 'workflow_start': return 'workflow_start';
    case 'asset_copy': return 'object_write';
    case 'artifact_build': return 'artifact_build';
    case 'artifact_write': return 'object_write';
    case 'finalization': return 'finalization';
    case 'cleanup': return 'cleanup';
    case 'claim':
    case 'planning':
      return 'infrastructure';
  }
}

function safeFailure(
  code: string,
  classification: PublicationFailureV1['classification'],
  retryable: boolean,
  safeMessage: string,
): PublicationFailureV1 {
  return publicationFailureDataSchemaV1.parse({
    code,
    classification,
    retryable,
    safeMessage,
  });
}

/**
 * Converts a raw provider/runtime exception into the only value allowed to
 * cross a Workflow step boundary. Causes, credentials, and pathnames stay in
 * the throwing step and never enter Workflow history or Neon JSON.
 */
export function classifyPublicationFailure(
  phase: PublicationExecutionPhase,
  error: unknown,
): ClassifiedPublicationFailure {
  if (error instanceof WorkshopPublicationError) {
    return Object.freeze({
      failure: publicationFailureDataSchemaV1.parse(error.failure),
      ...(error.retryAfterMs === undefined ? {} : { retryAfterMs: error.retryAfterMs }),
    });
  }

  if (error instanceof PublicationObjectStorageError) {
    const identityConflict = error.code === 'OBJECT_IDENTITY_CONFLICT'
      || error.code === 'OBJECT_DELETE_RACE';
    return Object.freeze({
      failure: safeFailure(
        identityConflict
          ? 'PUBLICATION_OBJECT_IDENTITY_CONFLICT'
          : error.code === 'OBJECT_DELETE_UNCONFIRMED'
            ? 'PUBLICATION_DELETE_UNCONFIRMED'
            : 'PUBLICATION_OBJECT_NOT_FOUND',
        phase === 'cleanup' ? 'cleanup' : 'object_verification',
        error.code === 'OBJECT_DELETE_UNCONFIRMED',
        phase === 'cleanup'
          ? 'Publication cleanup could not safely confirm the object state'
          : 'A publication object failed immutable identity verification',
      ),
    });
  }

  if (error instanceof PublicationImageVerificationError) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_IMAGE_INTEGRITY_FAILED',
        'source_integrity',
        false,
        'A frozen publication image failed integrity verification',
      ),
    });
  }

  if (
    error instanceof DymodContentCompilerError
    || error instanceof PublicationAuthoringSnapshotError
    || error instanceof PublicationArtifactInputError
  ) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_CONTENT_BUILD_FAILED',
        'content_build',
        false,
        'Publication content could not be compiled safely',
      ),
    });
  }

  if (
    error instanceof DymodArchiveError
    || error instanceof DymodSignatureVerificationError
  ) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_ARTIFACT_BUILD_FAILED',
        'artifact_build',
        false,
        'The signed publication artifact failed deterministic verification',
      ),
    });
  }

  if (
    error instanceof WorkshopDymodKeyConfigurationError
    || error instanceof DymodSigningKeyUnavailableError
    || error instanceof WorkshopBlobConfigurationError
    || error instanceof WorkshopDatabaseConfigurationError
  ) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_CONFIGURATION_INVALID',
        'configuration',
        false,
        'Publication runtime configuration is invalid',
      ),
    });
  }

  if (error instanceof BlobServiceRateLimited) {
    const retryAfterMs = Number.isFinite(error.retryAfter) && error.retryAfter > 0
      ? Math.min(
          Math.ceil(error.retryAfter * 1_000),
          PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS,
        )
      : undefined;
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_STORAGE_RATE_LIMITED',
        classificationForPhase(phase),
        true,
        'Publication storage is temporarily rate limited',
      ),
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }

  if (
    error instanceof WorkshopBlobOperationTimeoutError
    || error instanceof WorkshopBlobBodyTimeoutError
  ) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_STORAGE_TIMEOUT',
        classificationForPhase(phase),
        true,
        'Publication storage is temporarily unavailable',
      ),
    });
  }

  return Object.freeze({
    failure: safeFailure(
      phase === 'workflow_start'
        ? 'PUBLICATION_WORKFLOW_START_FAILED'
        : 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classificationForPhase(phase),
      true,
      phase === 'workflow_start'
        ? 'The publication workflow could not be started'
        : 'Publication infrastructure is temporarily unavailable',
    ),
  });
}
