import 'server-only';

import * as z from 'zod';
import { v7 as uuidV7 } from 'uuid';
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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  registerManualRetry,
  registerTerminalRecovery,
} from './drizzle-persistence/attempt-lifecycle';
import type { RegisterManualPublicationRetryResult } from './persistence';
import { unwrapPublicationPersistenceResult } from './publication-error';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export const workshopPublicationRetryRequestSchema = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  clientRequestId: z.uuidv7(),
  /**
   * Present only to recover from this terminal (non-retryable) failed attempt.
   * Without it, only a retryable failure admits a new attempt.
   */
  terminalAttemptId: publicationAttemptIdSchema.optional(),
});

type WorkshopPublicationRetryRequest = z.infer<
  typeof workshopPublicationRetryRequestSchema
>;

/**
 * Registers one reviewer-initiated retry attempt inside the caller's
 * transaction. The client request ID is the attempt ID, so replays are exact.
 * Naming a terminal attempt registers an audited recovery from that failure
 * instead: the same approved release runs again from its frozen plan.
 */
export function registerWorkshopPublicationManualRetry(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  input: WorkshopPublicationRetryRequest,
  generateId: () => string = uuidV7,
): Promise<RegisterManualPublicationRetryResult> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'review_mod');
    const fence = {
      releasePublicationId: input.releasePublicationId,
      attemptId: publicationAttemptIdSchema.parse(input.clientRequestId),
    };
    return unwrapPublicationPersistenceResult(input.terminalAttemptId === undefined
      ? (yield* registerManualRetry(transaction, actor, fence))
      : (yield* (registerTerminalRecovery(transaction, actor, {
          ...fence,
          terminalAttemptId: input.terminalAttemptId,
          auditEventId: generateId(),
        }))));
  }));
}

/**
 * Commits a manual retry, then starts that attempt if it is still pending.
 */
export function retryWorkshopPublication(
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  request: Request,
  input: WorkshopPublicationRetryRequest,
  environment: WorkshopEnvironment,
  startWorkflow: CommittedPublicationWorkflowStarter,
): Promise<z.input<typeof workshopPublicationRetryReceiptSchemaV1>> {
  return runPromise(Effect.gen(function* () {
    const registration = yield* awaitPort(runCommittedWorkshopMutation(
      identity,
      request,
      (actor, transaction) => registerWorkshopPublicationManualRetry(actor, transaction, input),
      environment,
    ));
    yield* awaitPort(startWorkflow({ releasePublicationId: input.releasePublicationId, attemptId: input.clientRequestId }));
    try {
      return workshopPublicationRetryReceiptSchemaV1.parse({
        releasePublicationId: input.releasePublicationId,
        attemptId: input.clientRequestId,
        changed: registration.changed,
      });
    } catch (error) {
      throw new WorkshopMutationOutcomeUnknownError(error);
    }
  }));
}
