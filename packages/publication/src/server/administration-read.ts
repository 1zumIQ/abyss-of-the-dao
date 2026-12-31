import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { listOperations, readStatus } from './drizzle-persistence/attempt-lifecycle';
import type {
  PublicationOperationsRead,
  PublicationOperationsReadQuery,
  PublicationStatusRead,
} from './persistence';
import { publicationError, publicationPersistenceError } from './publication-error';

/** The reviewer's read snapshot covers the publication and all of its attempts. */
export const readPublicationStatus = Effect.fn('publication.read-publication-status')(function* (
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Effect.fn.Return<PublicationStatusRead, unknown> {
  const result = yield* readStatus(transaction, releasePublicationId).pipe(
    Effect.mapError((cause) => publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
      classification: 'infrastructure',
      retryable: true,
    }, { cause, phase: 'read_status' })),
  );
  if (!result.ok) return yield* Effect.fail(publicationPersistenceError(result, 'decode_status'));
  return result.value;
});

export const listPublicationOperations = Effect.fn('publication.list-publication-operations')(function* (
  transaction: WorkshopDatabaseTransaction,
  query: PublicationOperationsReadQuery,
): Effect.fn.Return<PublicationOperationsRead, unknown> {
  const result = yield* listOperations(transaction, query);
  if (!result.ok) return yield* Effect.fail(publicationPersistenceError(result));
  return result.value;
});
