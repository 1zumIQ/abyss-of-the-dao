import 'server-only';

import { z } from 'zod';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  publicationAttemptIdSchema,
  releasePublicationIdSchema,
  workshopPublicationRetryReceiptSchemaV1,
} from '@daoyuan/publication/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import {
  readStatus,
  registerManualRetry,
} from './drizzle-persistence/attempt-lifecycle';
import type { RegisterManualPublicationRetryResult } from './persistence';
import { unwrapPublicationPersistenceResult } from './publication-error';
import { requirePublicationReviewAccess } from './publication-review-authorization';
import type { CommittedPublicationWorkflowStarter } from './workflow-start';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export const workshopPublicationRetryRequestSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  clientRequestId: z.uuidv7(),
});

type WorkshopPublicationRetryRequest = z.infer<
  typeof workshopPublicationRetryRequestSchema
>;

/**
 * Registers one reviewer-initiated retry attempt inside the caller's
 * transaction. The client request ID is the attempt ID, so replays are exact.
 */
export async function registerWorkshopPublicationManualRetry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  input: WorkshopPublicationRetryRequest,
): Promise<RegisterManualPublicationRetryResult> {
  requireWorkshopCapability(actor, 'review_mod');
  const status = unwrapPublicationPersistenceResult(await readStatus(
    transaction,
    input.releasePublicationId,
  ));
  requirePublicationReviewAccess(actor, status.packageId);
  return unwrapPublicationPersistenceResult(await registerManualRetry(transaction, {
    releasePublicationId: input.releasePublicationId,
    initiatedByProfileId: actor.profileId,
    attemptId: publicationAttemptIdSchema.parse(input.clientRequestId),
  }));
}

/**
 * Commits a manual retry, then starts its Workflow when the publication still
 * has a ready attempt. Replays redrive the same attempt idempotently.
 */
export async function retryWorkshopPublication(
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  request: Request,
  input: WorkshopPublicationRetryRequest,
  environment: WorkshopEnvironment,
  startWorkflow: CommittedPublicationWorkflowStarter,
): Promise<z.input<typeof workshopPublicationRetryReceiptSchemaV1>> {
  const registration = await runCommittedWorkshopMutation(
    identity,
    request,
    (actor, transaction) => registerWorkshopPublicationManualRetry(actor, transaction, input),
    environment,
  );
  if (registration.preparation.status === 'ready') {
    await startWorkflow(input.releasePublicationId);
  }
  try {
    return workshopPublicationRetryReceiptSchemaV1.parse({
      releasePublicationId: input.releasePublicationId,
      attemptId: input.clientRequestId,
      changed: registration.changed,
    });
  } catch (error) {
    throw new WorkshopMutationOutcomeUnknownError(error);
  }
}
