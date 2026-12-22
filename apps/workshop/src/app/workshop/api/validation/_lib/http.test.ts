import { describe, expect, it } from 'vitest';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import {
  projectWorkshopValidationHttpError,
  workshopValidationHttpErrorSchemaV1,
} from './http';

describe('Workshop validation HTTP errors', () => {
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
});

describe('Workshop validation quota failure projection', () => {
  it('answers a full snapshot quota as a conflict without retry guidance', async () => {
    const code = 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED';
    const outcome = projectWorkshopValidationHttpError(new WorkshopValidationError(code, 'private server detail'));

    expect(outcome).toMatchObject({ code, status: 409, errorProjection: { kind: 'WorkshopValidationError', code } });
    expect(outcome.response.headers.get('Retry-After')).toBeNull();
    expect(outcome.response.headers.get('Cache-Control')).toContain('no-store');
    await expect(outcome.response.json()).resolves.toMatchObject({ schemaVersion: 1, data: { code } });
  });
});
