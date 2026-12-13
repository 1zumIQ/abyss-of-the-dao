import 'server-only';

import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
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
} from './publication-error';

/** Test seam for the database environment; production uses the request environment. */
type PublicationReadOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
}>;

function readFailure(code: string, phase?: 'decode_status', cause?: unknown): Error {
  if (code === 'not_found') {
    return publicationError('PUBLICATION_NOT_FOUND', {
      classification: 'publication_terminated',
      retryable: false,
    });
  }
  if (code === 'data_integrity') {
    return publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity',
      retryable: false,
    }, { phase, cause });
  }
  return publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
    classification: 'infrastructure',
    retryable: true,
  }, { phase, cause });
}

/** Administration reads of publication state over the platform's database. */
export function createPublicationAdministrationReads(execute: WorkshopDatabaseExecutor) {
  const readPublicationStatus = Effect.fn('publication.read-publication-status')(function* (
    releasePublicationId: string,
    { environment = process.env }: PublicationReadOptions = {},
  ): Effect.fn.Return<PublicationStatusRead, unknown> {
    const result = yield* onDatabase(execute, (database) => inTransaction(
      database,
      (transaction: WorkshopDatabaseTransaction) => readStatus(transaction, releasePublicationId),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    ), environment).pipe(Effect.mapError((cause) => publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
      classification: 'infrastructure',
      retryable: true,
    }, { cause, phase: 'read_status' })));
    if (!result.ok) return yield* Effect.fail(readFailure(result.code, 'decode_status', result.cause));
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
    if (!result.ok) return yield* Effect.fail(readFailure(result.code, undefined, result.cause));
    return result.value;
  });

  return Object.freeze({
    readPublicationStatus: promiseFunction(readPublicationStatus),
    listPublicationOperations: promiseFunction(listPublicationOperations),
  });
}
