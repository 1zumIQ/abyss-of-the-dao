import { describe, expect, it } from 'vitest';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopReviewError } from '@/modules/review/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import {
  projectWorkshopReviewHttpError,
  workshopReviewHttpErrorSchemaV1,
} from './http';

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

  it.each([
    [
      'missing verified session',
      new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private session detail'),
      401,
      'AUTHENTICATION_REQUIRED',
    ],
    [
      'missing Workshop profile',
      new WorkshopIdentityError('FORBIDDEN', 'private profile detail'),
      403,
      'FORBIDDEN',
    ],
    [
      'missing review capability',
      new WorkshopReviewError('REVIEW_FORBIDDEN', 'private capability detail'),
      403,
      'REVIEW_FORBIDDEN',
    ],
    [
      'missing submission',
      new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'private resource detail'),
      404,
      'SUBMISSION_NOT_FOUND',
    ],
    [
      'ineligible MOD owner',
      new WorkshopReviewError('REVIEW_OWNER_INELIGIBLE', 'private owner detail'),
      409,
      'REVIEW_OWNER_INELIGIBLE',
    ],
  ] as const)('maps %s to the public HTTP status', async (_label, error, status, code) => {
    const response = projectWorkshopReviewHttpError(error).response;

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({
      data: { code, outcomeUnknown: false },
    });
  });

  it('marks only a post-commit presentation failure as outcome-unknown', async () => {
    const response = projectWorkshopReviewHttpError(
      new WorkshopMutationOutcomeUnknownError(new Error('private dispatch detail')),
    ).response;

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });
  });
});
