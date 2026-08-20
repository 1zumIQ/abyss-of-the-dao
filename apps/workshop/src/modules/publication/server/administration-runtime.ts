import 'server-only';

import {
  withWorkshopDb,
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

function readFailure(code: 'not_found' | 'data_integrity' | string): Error {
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
    });
  }
  return publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
    classification: 'infrastructure',
    retryable: true,
  });
}

export function createWorkshopPublicationAdministrationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationAdministrationService {
  return Object.freeze({
    async readPublicationStatus(releasePublicationId) {
      const result = await withWorkshopDb(
        (database) => database.transaction(
          (transaction: WorkshopDatabaseTransaction) => (
            readStatus(transaction, releasePublicationId)
          ),
        ),
        environment,
      );
      if (!result.ok) throw readFailure(result.code);
      return result.value;
    },
    async listPublicationOperations(query) {
      const result = await withWorkshopDb(
        (database) => database.transaction(
          (transaction: WorkshopDatabaseTransaction) => (
            listOperations(transaction, query)
          ),
        ),
        environment,
      );
      if (!result.ok) throw readFailure(result.code);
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
