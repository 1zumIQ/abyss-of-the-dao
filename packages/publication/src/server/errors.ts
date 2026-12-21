import 'server-only';

import { DymodArchiveError } from '@daoyuan/domain/dymod/archive-profile';
import { DymodContentCompilerError } from '@daoyuan/domain/dymod/payload-limits';
import {
  DymodSignatureVerificationError,
  DymodSigningKeyUnavailableError,
  WorkshopDymodKeyConfigurationError,
} from '@daoyuan/domain/dymod/signing';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProviderConfigurationError,
  WorkshopBlobRateLimitedError,
} from '@daoyuan/blob/workshop/server/errors';
import { WorkshopDatabaseConfigurationError } from '@daoyuan/database/workshop/contract';
import { readFailureKind } from '@daoyuan/monitoring/failure-phase';
import { isUpstreamWorkshopFailure } from '@daoyuan/workshop-observability/server/failure-phase';

import {
  PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS,
} from '@daoyuan/publication/domain';
import {
  publicationFailureDataSchemaV1,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import { PublicationAuthoringSnapshotError } from './authoring-snapshot';
import { PublicationArtifactInputError } from './artifact-input-error';
import {
  PublicationImageProviderError,
  PublicationImageVerificationError,
} from './image-verifier-error';
import { PublicationObjectStorageError } from './object-storage';
import { PublicationPlanningError } from './planner';
import {
  WorkshopPublicationError,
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

function imageProviderFailure(error: PublicationImageProviderError): PublicationFailureV1 {
  switch (error.reason) {
    case 'provider_invalid_input':
    case 'provider_input_area_limit':
    case 'provider_decode_mismatch':
    case 'provider_output_mismatch':
      return safeFailure(
        'PUBLICATION_IMAGE_PROVIDER_REJECTED',
        'object_verification',
        false,
        'Image verification could not confirm the frozen image',
      );
    case 'provider_output_limit':
      return safeFailure(
        'PUBLICATION_IMAGE_PROVIDER_OUTPUT_LIMIT',
        'object_verification',
        false,
        'Image verification output exceeded its safety limit',
      );
    case 'provider_usage_limit':
      return safeFailure(
        'PUBLICATION_IMAGE_PROVIDER_USAGE_LIMIT',
        'configuration',
        false,
        'Image verification service usage limit was reached',
      );
    case 'provider_binding_unavailable':
      return safeFailure(
        'PUBLICATION_IMAGE_PROVIDER_CONFIGURATION_INVALID',
        'configuration',
        false,
        'Image verification service is unavailable for this account',
      );
    default:
      return safeFailure(
        'PUBLICATION_IMAGE_PROVIDER_UNAVAILABLE',
        'infrastructure',
        true,
        'Image verification service is temporarily unavailable',
      );
  }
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

  if (error instanceof PublicationImageProviderError) {
    const failure = imageProviderFailure(error);
    return Object.freeze({ failure });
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

  // A defect no classifier recognized is a fault in the step itself: running
  // the step again repeats its work and fails the same way. A known upstream
  // outage keeps its retry however it was raised, and so does any other
  // undeclared failure, since a storage binding's transient error carries no
  // flag that tells it apart.
  if (readFailureKind(error) === 'defect' && !isUpstreamWorkshopFailure(error)) {
    return Object.freeze({
      failure: safeFailure(
        'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
        classificationForPhase(phase),
        false,
        'Publication stopped on an unclassified internal failure',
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
