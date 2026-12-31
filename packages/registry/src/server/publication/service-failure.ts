import 'server-only';

import * as Effect from 'effect/Effect';

import type {
  ClassifiedPublicationWorkflowFailure,
} from '@daoyuan/publication/domain';
import {
  publicationFailureDataSchemaV1,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import { classifyPublicationFailure } from '@daoyuan/publication/server/errors';
import type { PublicationPersistenceResult } from '@daoyuan/publication/server/persistence';

import { RegistryIndexCompositionError } from './index-composer';
import { RegistryImmutableObjectPublicationError } from './object-publisher';
import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
  type RegistryPublicationFailureDataV1,
} from './persistence';
import { RegistryReleaseDocumentProjectionError } from './release-document-projector';

type RegistryFailureClassification = PublicationFailureV1['classification'];
class RegistryPublicationServiceError extends Error {
  readonly _tag = 'RegistryPublicationServiceError';

  constructor(
    readonly code: string,
    readonly classification: RegistryFailureClassification,
    readonly retryable: boolean,
    readonly safeMessage: string,
    options?: ErrorOptions,
  ) {
    super(safeMessage, options);
    this.name = 'RegistryPublicationServiceError';
  }
}

export function serviceError(
  code: string,
  classification: RegistryFailureClassification,
  retryable: boolean,
  safeMessage: string,
  options?: ErrorOptions,
): RegistryPublicationServiceError {
  return new RegistryPublicationServiceError(
    code,
    classification,
    retryable,
    safeMessage,
    options,
  );
}

export function pointerUncertain(options?: ErrorOptions) {
  return serviceError(
    'REGISTRY_CURRENT_POINTER_UNCERTAIN',
    'finalization',
    true,
    'Registry current pointer state requires reconciliation',
    options,
  );
}

export function releaseRequestInvalid() {
  return serviceError(
    'REGISTRY_RELEASE_REQUEST_INVALID',
    'source_integrity',
    false,
    'Registry release request lineage is incomplete',
  );
}

export function signingConfigurationInvalid(options?: ErrorOptions) {
  return serviceError(
    'REGISTRY_SIGNING_CONFIGURATION_INVALID',
    'configuration',
    false,
    'Registry signing configuration is invalid',
    options,
  );
}

export function durableHeadInvalid() {
  return serviceError(
    'REGISTRY_HEAD_INVALID',
    'source_integrity',
    false,
    'The Registry durable head is incomplete',
  );
}

export function snapshotNotReady() {
  return serviceError(
    'REGISTRY_SNAPSHOT_NOT_READY',
    'finalization',
    false,
    'Registry snapshot is not ready for publication',
  );
}

/**
 * The value of a Publication persistence result, or the Registry service error
 * its failure becomes, with the persistence diagnostic (a decode, hash or
 * canonicalization failure) kept as `cause`.
 */
export function unwrapPublicationResult<Value>(
  result: PublicationPersistenceResult<Value>,
): Effect.Effect<Value, RegistryPublicationServiceError> {
  if (result.ok) return Effect.succeed(result.value);
  const options = result.cause === undefined ? undefined : { cause: result.cause };
  switch (result.code) {
    case 'not_found':
    case 'fence_lost':
      return Effect.fail(serviceError(
        'REGISTRY_PUBLICATION_FENCE_LOST',
        'publication_terminated',
        false,
        'This publication attempt no longer owns execution',
        options,
      ));
    case 'state_conflict':
    case 'data_integrity':
    case 'object_conflict':
      return Effect.fail(serviceError(
        'REGISTRY_PUBLICATION_STATE_INVALID',
        'finalization',
        false,
        'Frozen publication facts cannot be finalized safely',
        options,
      ));
    case 'infrastructure':
      return Effect.fail(serviceError(
        'REGISTRY_PUBLICATION_INFRASTRUCTURE_FAILED',
        'infrastructure',
        true,
        'Registry publication infrastructure is temporarily unavailable',
        options,
      ));
  }
}

export type RegistryExecutionPhase = RegistryPublicationFailureDataV1['phase'];

export function registryFailureEnvelope(
  failure: PublicationFailureV1,
  phase: RegistryExecutionPhase,
) {
  return registryPublicationFailureCodec.encode({
    code: failure.code,
    phase,
    retryable: failure.retryable,
  });
}

export function classifyRegistryPublicationFailure(
  error: unknown,
): ClassifiedPublicationWorkflowFailure {
  if (error instanceof RegistryPublicationServiceError) {
    return Object.freeze({
      failure: publicationFailureDataSchemaV1.parse({
        code: error.code,
        classification: error.classification,
        retryable: error.retryable,
        safeMessage: error.safeMessage,
      }),
    });
  }
  if (error instanceof RegistryPublicationPersistenceError) {
    const retryable = error.code === 'infrastructure'
      || error.code === 'post_cas_reconciliation_required';
    return Object.freeze({
      failure: publicationFailureDataSchemaV1.parse({
        code: retryable
          ? 'REGISTRY_PERSISTENCE_UNAVAILABLE'
          : 'REGISTRY_PERSISTENCE_STATE_INVALID',
        classification: retryable ? 'infrastructure' : 'finalization',
        retryable,
        safeMessage: retryable
          ? 'Registry persistence is temporarily unavailable'
          : 'Registry persistence rejected inconsistent frozen facts',
      }),
    });
  }
  if (
    error instanceof RegistryIndexCompositionError
    || error instanceof RegistryReleaseDocumentProjectionError
  ) {
    return Object.freeze({
      failure: publicationFailureDataSchemaV1.parse({
        code: 'REGISTRY_CONTENT_PROJECTION_INVALID',
        classification: 'source_integrity',
        retryable: false,
        safeMessage: 'Frozen release facts cannot form a valid Registry snapshot',
      }),
    });
  }
  if (error instanceof RegistryImmutableObjectPublicationError) {
    return Object.freeze({
      failure: publicationFailureDataSchemaV1.parse({
        code: 'REGISTRY_OBJECT_VERIFICATION_FAILED',
        classification: 'object_verification',
        retryable: false,
        safeMessage: 'A Registry object failed immutable identity verification',
      }),
    });
  }
  return classifyPublicationFailure('finalization', error);
}
