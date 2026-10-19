import 'server-only';

import { z } from 'zod';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import {
  publicationAttemptIdSchema,
  releasePublicationIdSchema,
  workshopPublicationRetryReceiptSchemaV1,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';

import {
  readStatus,
  registerManualRetry,
} from './drizzle-persistence/attempt-lifecycle';
import type { RegisterManualPublicationRetryResult } from './persistence';
import { unwrapPublicationPersistenceResult } from './publication-error';
import { requirePublicationReviewAccess } from './publication-review-authorization';
import { startCommittedPublicationWorkflow } from './workflow-start';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export const workshopPublicationRetryRequestSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  clientRequestId: z.uuidv7(),
});

export type WorkshopPublicationRetryRequest = z.infer<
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
): Promise<z.input<typeof workshopPublicationRetryReceiptSchemaV1>> {
  const { result: registration } = await identity.withMutationActor(
    request,
    async (actor, transaction) => commitWorkshopProfileMutation(
      await registerWorkshopPublicationManualRetry(actor, transaction, input),
    ),
    environment,
  );
  if (registration.preparation.status === 'ready') {
    await startCommittedPublicationWorkflow(input.releasePublicationId);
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
