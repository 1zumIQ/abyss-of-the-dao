import 'server-only';

import {
  WORKSHOP_READ_SNAPSHOT,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { inTransaction, onDatabase, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  listOperations,
  readStatus,
} from './drizzle-persistence/attempt-lifecycle';
import type {
  PublicationOperationsRead,
  PublicationOperationsReadQuery,
  PublicationStatusRead,
} from './persistence';
import {
  publicationError,
  publicationPersistenceError,
} from './publication-error';

/** Test seam for the database environment; production uses the request environment. */
type PublicationReadOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
}>;

/** Administration reads of publication state over the platform's database. */
export function createPublicationAdministrationReads(execute: WorkshopDatabaseExecutor) {
  const readPublicationStatus = Effect.fn('publication.read-publication-status')(function* (
    releasePublicationId: string,
    { environment = process.env }: PublicationReadOptions = {},
  ): Effect.fn.Return<PublicationStatusRead, unknown> {
    const result = yield* onDatabase(execute, (database) => inTransaction(
      database,
      (transaction: WorkshopDatabaseTransaction) => readStatus(transaction, releasePublicationId),
      WORKSHOP_READ_SNAPSHOT,
    ), environment).pipe(Effect.mapError((cause) => publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
      classification: 'infrastructure',
      retryable: true,
    }, { cause, phase: 'read_status' })));
    if (!result.ok) return yield* Effect.fail(publicationPersistenceError(result, 'decode_status'));
    return result.value;
  });

  const listPublicationOperations = Effect.fn('publication.list-publication-operations')(function* (
    query: PublicationOperationsReadQuery,
    { environment = process.env }: PublicationReadOptions = {},
  ): Effect.fn.Return<PublicationOperationsRead, unknown> {
    const result = yield* onDatabase(execute, (database) => inTransaction(
      database,
      (transaction: WorkshopDatabaseTransaction) => listOperations(transaction, query),
    ), environment);
    if (!result.ok) return yield* Effect.fail(publicationPersistenceError(result));
    return result.value;
  });

  return Object.freeze({
    readPublicationStatus: promiseFunction(readPublicationStatus),
    listPublicationOperations: promiseFunction(listPublicationOperations),
  });
}
