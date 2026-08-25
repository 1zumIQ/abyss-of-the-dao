import 'server-only';

import {
  publicationAttemptIdSchema,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowDispatchPreparationSchema,
  type PublicationWorkflowDispatchPreparation,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';

import {
  readStatus,
  registerManualRetry,
} from './drizzle-persistence/attempt-lifecycle';
import type {
  PublicationDispatchPreparation,
  PublicationPersistenceFailureCode,
  PublicationPersistenceResult,
} from './persistence';
import {
  publicationError,
} from './publication-error';
import {
  requirePublicationReviewAccess,
} from './publication-review-authorization';
import type {
  WorkshopPublicationAdministrationMutationService,
} from './service';

function failureForPersistenceCode(
  code: PublicationPersistenceFailureCode,
): Error {
  switch (code) {
    case 'not_found':
      return publicationError('PUBLICATION_NOT_FOUND', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'fence_lost':
      return publicationError('PUBLICATION_FENCE_LOST', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'state_conflict':
      return publicationError('PUBLICATION_STATE_CONFLICT', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'data_integrity':
      return publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity',
        retryable: false,
      });
    case 'object_conflict':
      return publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
        classification: 'object_verification',
        retryable: false,
      });
    case 'infrastructure':
      return publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
        classification: 'infrastructure',
        retryable: true,
      });
  }
}

function unwrap<Value>(result: PublicationPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw failureForPersistenceCode(result.code);
}

function workflowPreparation(
  result: PublicationDispatchPreparation,
): PublicationWorkflowDispatchPreparation {
  return publicationWorkflowDispatchPreparationSchema.parse(
    result.status === 'terminal'
      ? { status: 'terminal' }
      : {
          status: 'ready',
          input: publicationWorkflowInputDataSchemaV1.parse({
            releasePublicationId: result.releasePublicationId,
            attemptId: result.attemptId,
          }),
        },
  );
}

export function createWorkshopPublicationAdministrationMutationService():
WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async registerManualRetry(record) {
      const status = unwrap(await readStatus(
        record.transaction,
        record.releasePublicationId,
      ));
      requirePublicationReviewAccess(record.actor, status.packageId);
      const registration = unwrap(await registerManualRetry(
        record.transaction,
        {
          releasePublicationId: record.releasePublicationId,
          initiatedByProfileId: record.actor.profileId,
          attemptId: publicationAttemptIdSchema.parse(record.clientRequestId),
        },
      ));
      return Object.freeze({
        changed: registration.changed,
        preparation: workflowPreparation(registration.preparation),
      });
    },
  });
}

let administrationMutationService:
WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction> | undefined;

export function getWorkshopPublicationAdministrationMutationService():
WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction> {
  administrationMutationService ??=
    createWorkshopPublicationAdministrationMutationService();
  return administrationMutationService;
}
