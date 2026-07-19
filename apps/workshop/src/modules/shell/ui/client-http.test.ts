import { describe, expect, it } from '@jest/globals';

import { workshopMutationErrorSchema } from './client-http';

describe('Workshop shell mutation HTTP errors', () => {
  it('strips same-version additions and fails closed on future schemas', () => {
    expect(workshopMutationErrorSchema.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        internalDetail: 'private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    });
    expect(workshopMutationErrorSchema.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });
});
