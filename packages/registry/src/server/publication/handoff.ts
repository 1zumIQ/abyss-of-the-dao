import 'server-only';

import { and, eq, ne, notExists, type SQLWrapper } from 'drizzle-orm';

import { workshopRegistryPublicationRequests } from '@daoyuan/database/workshop/schema';
import type { PublicationRegistryHandoff } from '@daoyuan/publication/server/registry-handoff';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** A release request Registry has not failed: Registry owns that publication's settlement. */
function heldReleaseRequest(releasePublicationId: string | SQLWrapper) {
  return and(
    eq(workshopRegistryPublicationRequests.releasePublicationId, releasePublicationId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
    ne(workshopRegistryPublicationRequests.status, 'failed'),
  );
}

/** Registry's side of Publication's handoff stage, read in Publication's transaction. */
export const registryPublicationHandoff: PublicationRegistryHandoff = Object.freeze({
  notHandedOff: (transaction, releasePublicationId) => notExists(
    transaction.select({ requestId: workshopRegistryPublicationRequests.requestId })
      .from(workshopRegistryPublicationRequests)
      .where(heldReleaseRequest(releasePublicationId)),
  ),
  readRequestId(transaction, releasePublicationId) {
    return runPromise(Effect.gen(function* () {
      const [request] = yield* awaitPort(transaction.select({
        requestId: workshopRegistryPublicationRequests.requestId,
      }).from(workshopRegistryPublicationRequests)
        .where(heldReleaseRequest(releasePublicationId)).limit(1));
      return request?.requestId ?? null;
    }));
  },
});
