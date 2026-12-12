import { describe, expect, it } from 'vitest';
import { createPublicationAdministrationReads } from './administration-read';

import {
  publicationError,
  projectWorkshopPublicationError,
} from './publication-error';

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
    const failure = await createPublicationAdministrationReads(async () => {
      throw new Error('private SQL and credentials');
    }).readPublicationStatus('publication', { environment: {} })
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
