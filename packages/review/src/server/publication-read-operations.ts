import 'server-only';

import {
  reviewableWorkshopPackageTypes,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  publicationStatusReadSchema,
  workshopPublicationStatusDataSchemaV1,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@daoyuan/publication/domain/browser-transport';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { listPublicationOperations, readPublicationStatus } from '@daoyuan/publication/server/administration-read';
import { publicationError } from '@daoyuan/publication/server/publication-error';
import {
  requirePublicationReviewAccess,
} from '@daoyuan/publication/server/publication-review-authorization';
import {
  reviewPublicationTasksSchemaV1,
  type ReviewPublicationTasksV1,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { readReviewPublicationApprovals } from './drizzle-read-persistence';

function projectPublicationStatus(rawStatus: unknown): WorkshopPublicationStatusDataV1 {
  const status = publicationStatusReadSchema.parse(rawStatus);
  // The public schema strips the durable attempt's initiator and publication ID.
  return workshopPublicationStatusDataSchemaV1.parse({
    ...status,
    attempts: status.attempts.map(attempt => ({ ...attempt, failure: attempt.failure?.data ?? null })),
  });
}

export const readWorkshopPublicationStatus = promiseFunction(Effect.fn('review.read-workshop-publication-status')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Effect.fn.Return<WorkshopPublicationStatusDataV1, unknown> {
  requireWorkshopCapability(actor, 'review_mod');
  const rawStatus = yield* readPublicationStatus(transaction, releasePublicationId);
  let status: WorkshopPublicationStatusDataV1;
  try {
    status = projectPublicationStatus(rawStatus);
  } catch (cause) {
    throw publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity', retryable: false,
    }, { cause, phase: 'project_status' });
  }
  requirePublicationReviewAccess(actor, status.packageId);
  return status;
}));

/**
 * Read operations and approvals from the same snapshot that authorized the reviewer.
 * Only approved work with a visible package belongs on the desk.
 */
export const listWorkshopPublicationOperations = promiseFunction(Effect.fn('review.list-workshop-publication-operations')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  query: WorkshopPublicationOperationsQuery,
): Effect.fn.Return<ReviewPublicationTasksV1, unknown> {
  requireWorkshopCapability(actor, 'review_mod');
  const operations = yield* listPublicationOperations(transaction, {
    allowedPackageTypes: reviewableWorkshopPackageTypes(actor),
    query,
  });
  const approvals = new Map((yield* awaitPort(readReviewPublicationApprovals(
    transaction,
    operations.items.map((operation) => operation.releasePublicationId),
  ))).map(({ releasePublicationId, ...approval }) => [releasePublicationId, approval]));
  try {
    return reviewPublicationTasksSchemaV1.parse({
      items: operations.items.flatMap((operation) => {
        const approval = approvals.get(operation.releasePublicationId);
        return approval ? [{ operation, approval }] : [];
      }),
      nextCursor: operations.nextCursor,
    });
  } catch (cause) {
    throw publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity', retryable: false,
    }, { cause });
  }
}));
