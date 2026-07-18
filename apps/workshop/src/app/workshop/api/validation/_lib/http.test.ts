import { describe, expect, it } from '@jest/globals';

import {
  WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  workshopValidationHttpError,
  workshopValidationHttpErrorSchemaV1,
} from './http';

describe('Workshop validation HTTP errors', () => {
  it('returns strict versioned errors with private no-store headers', async () => {
    const response = workshopValidationHttpError('VALIDATION_RUN_NOT_FOUND');

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-robots-tag')).toBe(
      WORKSHOP_VALIDATION_NO_STORE_HEADERS['X-Robots-Tag'],
    );
    expect(workshopValidationHttpErrorSchemaV1.parse(
      await response.json(),
    )).toEqual({
      schemaVersion: 1,
      data: {
        code: 'VALIDATION_RUN_NOT_FOUND',
        message: 'The requested Workshop validation run does not exist',
      },
    });
  });

  it('uses fixed public messages instead of caller-provided details', async () => {
    const response = workshopValidationHttpError('CATALOG_SNAPSHOT_FAILED');
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(text).toContain('trusted Workshop catalog');
    expect(text).not.toContain('postgres');
    expect(text).not.toContain('pathname');
  });
});
