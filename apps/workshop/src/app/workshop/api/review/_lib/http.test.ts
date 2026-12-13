import { describe, expect, it } from 'vitest';

import { workshopReviewHttpErrorSchemaV1 } from './http';

describe('Workshop review HTTP errors', () => {
  it('strips same-version additions and rejects future schemas', () => {
    expect(workshopReviewHttpErrorSchemaV1.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        outcomeUnknown: false,
        internalDetail: 'private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid', outcomeUnknown: false },
    });
    expect(workshopReviewHttpErrorSchemaV1.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });
});
