import 'server-only';

import {
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  listOperations,
  readStatus,
} from './drizzle-persistence/attempt-lifecycle';
import {
  publicationError,
} from './publication-error';
import type {
  WorkshopPublicationAdministrationService,
} from './service';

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

export function createWorkshopPublicationAdministrationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopPublicationAdministrationService {
  return Object.freeze({
    async readPublicationStatus(releasePublicationId) {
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
    },
    async listPublicationOperations(query) {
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
    },
  });
}

let runtime: WorkshopPublicationAdministrationService | undefined;

export function getWorkshopPublicationAdministrationService():
WorkshopPublicationAdministrationService {
  runtime ??= createWorkshopPublicationAdministrationRuntime();
  return runtime;
}
