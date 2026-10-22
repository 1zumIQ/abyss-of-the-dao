import { describe, expect, it } from 'vitest';
import { WorkshopValidationError } from '@/modules/validation/domain';
import { WorkshopValidationAdmissionError } from '@/modules/validation/server/admission-error';
import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopValidationHttpError,
  workshopValidationHttpError,
  workshopValidationHttpErrorSchemaV1,
} from './http';

describe('Workshop validation HTTP errors', () => {
  it('returns versioned errors with private no-store headers', async () => {
    const response = workshopValidationHttpError('VALIDATION_RUN_NOT_FOUND');

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-robots-tag')).toBe(
      WORKSHOP_API_NO_STORE_HEADERS['X-Robots-Tag'],
    );
    expect(workshopValidationHttpErrorSchemaV1.parse(
      await response.json(),
    )).toEqual({
      schemaVersion: 1,
      data: {
        code: 'VALIDATION_RUN_NOT_FOUND',
        message: expect.any(String),
      },
    });
  });

  it('strips same-version additions and rejects future error schemas', () => {
    expect(workshopValidationHttpErrorSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        internalDetail: 'private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    });
    expect(workshopValidationHttpErrorSchemaV1.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });

  it('uses fixed public messages instead of caller-provided details', async () => {
    const privateDetail = 'postgres connection failed at private/catalog/pathname';
    const { response, errorProjection } = projectWorkshopValidationHttpError(
      new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED', privateDetail),
    );
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(JSON.parse(text)).toMatchObject({ data: { code: 'CATALOG_SNAPSHOT_FAILED' } });
    expect(text).not.toContain(privateDetail);
    expect(errorProjection).toEqual({
      kind: 'WorkshopValidationError',
      code: 'CATALOG_SNAPSHOT_FAILED',
    });
  });

  it('does not project unrecognized codes from a known error class', () => {
    const error = Object.assign(
      new WorkshopValidationError('VALIDATION_INFRASTRUCTURE_FAILED', 'private message'),
      { code: 'private-provider-code' },
    );

    const outcome = projectWorkshopValidationHttpError(error);

    expect(outcome.code).toBe('SERVICE_UNAVAILABLE');
    expect(outcome.status).toBe(503);
    expect(outcome.errorProjection).toBeUndefined();
  });

  it('preserves the unpublished-content quota error during submission', async () => {
    const { code, response } = projectWorkshopValidationHttpError(
      new WorkshopValidationError(
        'MUTABLE_DRAFT_QUOTA_EXCEEDED',
        'internal detail must not escape',
      ),
    );

    expect(code).toBe('MUTABLE_DRAFT_QUOTA_EXCEEDED');
    expect(response.status).toBe(413);
    expect(workshopValidationHttpErrorSchemaV1.parse(
      await response.json(),
    )).toMatchObject({
      data: { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED' },
    });
  });
});

describe('Workshop validation admission failure projection', () => {
  it.each([
    ['VALIDATION_RATE_LIMITED', 59.2, 429, '60'],
    ['VALIDATION_CAPACITY_EXCEEDED', 0.2, 429, '1'],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', undefined, 409, null],
  ] as const)(
    'projects %s with the appropriate status and retry guidance',
    async (code, retryAfterSeconds, status, retryAfter) => {
      const error = code === 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED'
        ? new WorkshopValidationError(code, 'private server detail')
        : new WorkshopValidationAdmissionError(retryAfterSeconds, code);

      const outcome = projectWorkshopValidationHttpError(error);

      expect(outcome.code).toBe(code);
      expect(outcome.status).toBe(status);
      expect(outcome.response.status).toBe(status);
      expect(outcome.response.headers.get('Retry-After')).toBe(retryAfter);
      expect(outcome.response.headers.get('Cache-Control')).toContain('no-store');
      expect(outcome.errorProjection).toEqual({
        kind: error instanceof WorkshopValidationAdmissionError
          ? 'WorkshopValidationAdmissionError'
          : 'WorkshopValidationError',
        code,
      });
      await expect(outcome.response.json()).resolves.toMatchObject({
        schemaVersion: 1,
        data: { code, message: expect.any(String) },
      });
    },
  );
});
