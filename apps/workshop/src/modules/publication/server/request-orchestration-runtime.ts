import 'server-only';

import {
  publicationAttemptIdSchema,
  publicationFailureDataSchemaV1,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowDispatchPreparationSchema,
  publicationWorkflowRunAddressSchemaV1,
  type PublicationWorkflowDispatchPreparation,
  type PublicationWorkflowRunAddressV1,
  type WorkshopPublicationWorkflowDispatchService,
} from '@/modules/publication/domain';
import {
  withWorkshopDb,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  prepareWorkflowDispatch,
  readStatus,
  recordStartFailure,
  recordWorkflowStarted,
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

export function createWorkshopPublicationRequestDispatchService(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  now: () => string = () => new Date().toISOString(),
): WorkshopPublicationWorkflowDispatchService {
  const runTransaction = <Result>(
    operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  ) => withWorkshopDb(
    (database) => database.transaction(operation),
    environment,
  );
  return Object.freeze({
    async prepareWorkflowDispatch(releasePublicationId: string) {
      return workflowPreparation(unwrap(await runTransaction(
        (transaction) => prepareWorkflowDispatch(
          transaction,
          releasePublicationId,
        ),
      )));
    },
    async recordWorkflowStarted(record: PublicationWorkflowRunAddressV1) {
      const parsed = publicationWorkflowRunAddressSchemaV1.parse(record);
      unwrap<Readonly<{ changed: boolean }>>(await runTransaction(
        (transaction) => recordWorkflowStarted(
          transaction,
          { ...parsed, recordedAt: now() },
        ),
      ));
    },
    async recordWorkflowStartFailure(record: Readonly<{
      releasePublicationId: string;
      attemptId: string;
      error: unknown;
    }>) {
      const failure = publicationFailureDataSchemaV1.parse({
        code: 'PUBLICATION_WORKFLOW_START_FAILED',
        classification: 'workflow_start',
        retryable: true,
        safeMessage: 'Publication Workflow could not start',
      });
      unwrap<Readonly<{ changed: boolean }>>(await runTransaction(
        (transaction) => recordStartFailure(
          transaction,
          {
            releasePublicationId: record.releasePublicationId,
            attemptId: record.attemptId,
            failure,
            failedAt: now(),
          },
        ),
      ));
    },
  });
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

let dispatchService: WorkshopPublicationWorkflowDispatchService | undefined;
let administrationMutationService:
WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction> | undefined;

export function getWorkshopPublicationRequestDispatchService():
WorkshopPublicationWorkflowDispatchService {
  dispatchService ??= createWorkshopPublicationRequestDispatchService();
  return dispatchService;
}

export function getWorkshopPublicationAdministrationMutationService():
WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction> {
  administrationMutationService ??=
    createWorkshopPublicationAdministrationMutationService();
  return administrationMutationService;
}
