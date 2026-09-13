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
} from './persistence';
import {
  unwrapPublicationPersistenceResult,
} from './publication-error';
import {
  requirePublicationReviewAccess,
} from './publication-review-authorization';
import type {
  WorkshopPublicationAdministrationMutationService,
} from './service';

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
      const status = unwrapPublicationPersistenceResult(await readStatus(
        record.transaction,
        record.releasePublicationId,
      ));
      requirePublicationReviewAccess(record.actor, status.packageId);
      const registration = unwrapPublicationPersistenceResult(await registerManualRetry(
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
