import { describe, expect, it } from 'vitest';
import { createWorkshopPublicationAdministrationRuntime } from './administration-runtime';

import {
  publicationError,
  projectWorkshopPublicationError,
  WorkshopPublicationError,
} from './publication-error';

describe('publication failure privacy', () => {
  it('retains constructor-owned diagnostics without raw causes or mutable fields', () => {
    const error = publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity', retryable: false,
    }, { phase: 'decode_status', cause: new Error('private content and database URL') });
    Object.assign(error, { code: 'private_changed_code', failure: { classification: 'private' } });
    expect(projectWorkshopPublicationError(error)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INPUT_INVALID',
      classification: 'source_integrity', retryable: false, phase: 'decode_status',
    });
  });

  it('classifies a failed database read without publishing the driver error', async () => {
    const runtime = createWorkshopPublicationAdministrationRuntime({}, async () => {
      throw new Error('private SQL and credentials');
    });
    const failure = await runtime.readPublicationStatus('publication').catch((error: unknown) => error);
    expect(projectWorkshopPublicationError(failure)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'infrastructure', phase: 'read_status', retryable: true,
    });
  });

  it('does not inspect forged errors or hostile properties', () => {
    const forged = Object.create(WorkshopPublicationError.prototype, {
      code: { get() { throw new Error('must not inspect private properties'); } },
    });
    const hostile = new Proxy({}, { get() { throw new Error('must not inspect proxy'); } });
    for (const error of [forged, hostile, null, new Error('private')]) {
      expect(projectWorkshopPublicationError(error)).toEqual({ kind: 'UnknownFailure' });
    }
  });
});
