import 'server-only';

import {
  DymodArchiveError,
  DymodContentCompilerError,
  DymodSigningKeyUnavailableError,
  DymodSignatureVerificationError,
  WorkshopDymodKeyConfigurationError,
} from '@/modules/dymod/server';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProviderConfigurationError,
  WorkshopBlobRateLimitedError,
} from '@/platform/blob/server';
import { WorkshopDatabaseConfigurationError } from '@/platform/database/server';

import {
  PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS,
  publicationFailureDataSchemaV1,
  type PublicationFailureV1,
} from '@/modules/publication/domain';
import { PublicationAuthoringSnapshotError } from './authoring-snapshot';
import { PublicationArtifactInputError } from './artifact-input-error';
import { PublicationImageVerificationError } from './image-verifier-error';
import { PublicationObjectStorageError } from './object-storage';
import { PublicationPlanningError } from './planner';
import {
  WorkshopPublicationError,
} from './publication-error';
export {
  isFenceLost,
  publicationError,
  WorkshopPublicationError,
  type WorkshopPublicationErrorCode,
} from './publication-error';

export type PublicationExecutionPhase =
  | 'workflow_start'
  | 'claim'
  | 'asset_copy'
  | 'artifact_build'
  | 'artifact_write'
  | 'finalization'
  | 'cleanup';

export type ClassifiedPublicationFailure = Readonly<{
  failure: PublicationFailureV1;
  retryAfterMs?: number;
}>;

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
    case 'claim': return 'infrastructure';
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
    || error instanceof PublicationPlanningError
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
    || error instanceof WorkshopBlobProviderConfigurationError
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

  if (error instanceof WorkshopBlobRateLimitedError) {
    const retryAfterMs = error.retryAfterMs === undefined
      ? undefined
      : Math.min(
          error.retryAfterMs,
          PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS,
        );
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
