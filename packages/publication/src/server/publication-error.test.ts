import { describe, expect, it, vi } from 'vitest';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readPublicationStatus } from './administration-read';

import {
  publicationError,
  projectWorkshopPublicationError,
} from './publication-error';

vi.mock('./drizzle-persistence/attempt-lifecycle', () => ({
  readStatus: () => Effect.fail(new Error('private SQL and credentials')),
}));

describe('publication failure privacy', () => {
  it('projects constructor-owned diagnostics without the raw cause', () => {
    const error = publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity', retryable: false,
    }, { phase: 'decode_status', cause: new Error('private content and database URL') });
    expect(projectWorkshopPublicationError(error)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INPUT_INVALID',
      classification: 'source_integrity', retryable: false, phase: 'decode_status',
    });
  });

  it('classifies a failed database read without publishing the driver error', async () => {
    const failure = await runPromise(readPublicationStatus({} as WorkshopDatabaseTransaction, 'publication'))
      .catch((error: unknown) => error);
    expect(projectWorkshopPublicationError(failure)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'infrastructure', phase: 'read_status', retryable: true,
    });
  });

  it.each([
    ['null', null],
    ['a plain error', new Error('private')],
  ])('projects %s as an unknown failure', (_label, error) => {
    expect(projectWorkshopPublicationError(error)).toEqual({ kind: 'UnknownFailure' });
  });
});
