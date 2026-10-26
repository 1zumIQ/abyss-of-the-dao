import 'server-only';

import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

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
  async function readPublicationStatus(
    releasePublicationId: string,
    { environment = process.env }: PublicationReadOptions = {},
  ): Promise<PublicationStatusRead> {
    const result = await execute(
      (database) => database.transaction(
        (transaction: WorkshopDatabaseTransaction) => (
          readStatus(transaction, releasePublicationId)
        ),
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      ),
      environment,
    ).catch((cause: unknown) => {
      throw publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
        classification: 'infrastructure',
        retryable: true,
      }, { cause, phase: 'read_status' });
    });
    if (!result.ok) throw readFailure(result.code, 'decode_status', result.cause);
    return result.value;
  }

  async function listPublicationOperations(
    query: PublicationOperationsReadQuery,
    { environment = process.env }: PublicationReadOptions = {},
  ): Promise<PublicationOperationsRead> {
    const result = await execute(
      (database) => database.transaction(
        (transaction: WorkshopDatabaseTransaction) => (
          listOperations(transaction, query)
        ),
      ),
      environment,
    );
    if (!result.ok) throw readFailure(result.code, undefined, result.cause);
    return result.value;
  }

  return Object.freeze({ readPublicationStatus, listPublicationOperations });
}
