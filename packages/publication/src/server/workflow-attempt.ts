import 'server-only';

import { and, eq, inArray, isNull } from 'drizzle-orm';

import {
  workshopPublicationAttempts,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import type { PublicationWorkflowStartTarget } from '@daoyuan/publication/domain/attempt';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export const pendingPublicationAttemptCondition = and(
  eq(workshopPublicationAttempts.status, 'pending'),
  inArray(workshopReleasePublications.status, ['pending', 'failed']),
  isNull(workshopReleasePublications.activeAttemptId),
);

/** Resolves only the pending attempt the caller is allowed to start. */
export function readPendingPublicationAttempt(
  database: WorkshopDatabase,
  { releasePublicationId, attemptId }: PublicationWorkflowStartTarget,
): Promise<Readonly<{ releasePublicationId: string; attemptId: string }> | null> {
  return runPromise(Effect.gen(function* () {
    const [attempt] = yield* awaitPort(database.select({
      releasePublicationId: workshopPublicationAttempts.releasePublicationId,
      attemptId: workshopPublicationAttempts.attemptId,
    }).from(workshopPublicationAttempts).innerJoin(
      workshopReleasePublications,
      eq(workshopReleasePublications.releasePublicationId, workshopPublicationAttempts.releasePublicationId),
    ).where(and(
      eq(workshopPublicationAttempts.releasePublicationId, releasePublicationId),
      attemptId === null
        ? eq(workshopPublicationAttempts.reason, 'initial')
        : eq(workshopPublicationAttempts.attemptId, attemptId),
      pendingPublicationAttemptCondition,
    )));
    return attempt ?? null;
  }));
}
