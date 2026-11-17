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
  type CommittedPublicationWorkflowStarter,
} from '@daoyuan/publication/domain/attempt';
import {
  publicationAttemptIdSchema,
} from '@daoyuan/publication/domain/shared';
import {
  releasePublicationIdSchema,
} from '@daoyuan/publication/domain/release-publication';
import {
  workshopPublicationRetryReceiptSchemaV1,
} from '@daoyuan/publication/domain/browser-transport';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import { registerManualRetry } from './drizzle-persistence/attempt-lifecycle';
import type { RegisterManualPublicationRetryResult } from './persistence';
import { unwrapPublicationPersistenceResult } from './publication-error';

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
  return unwrapPublicationPersistenceResult(await registerManualRetry(transaction, actor, {
    releasePublicationId: input.releasePublicationId,
    attemptId: publicationAttemptIdSchema.parse(input.clientRequestId),
  }));
}

/**
 * Commits a manual retry, then starts that attempt if it is still pending.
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
  await startWorkflow({ releasePublicationId: input.releasePublicationId, attemptId: input.clientRequestId });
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
