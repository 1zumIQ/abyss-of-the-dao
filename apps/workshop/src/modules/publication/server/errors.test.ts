import { describe, expect, it } from 'vitest';

import { WorkshopBlobRateLimitedError } from '@/platform/blob/server';
import {
  classifyPublicationFailure,
  publicationError,
} from './errors';
import { PublicationObjectStorageError } from './object-storage';
import { PublicationPlanningError } from './planner';

describe('publication failure boundary', () => {
  it('persists only a stable safe publication error', () => {
    const error = publicationError('PUBLICATION_FENCE_LOST', {
      classification: 'publication_terminated',
      retryable: false,
    });

    expect(classifyPublicationFailure('claim', error)).toEqual({
      failure: {
        code: 'PUBLICATION_FENCE_LOST',
        classification: 'publication_terminated',
        retryable: false,
        safeMessage: 'This publication attempt no longer owns execution',
      },
    });
  });

  it('does not copy a raw provider message into the durable failure', () => {
    const classified = classifyPublicationFailure(
      'artifact_write',
      new Error('token=secret pathname=private/object'),
    );

    expect(classified.failure).toEqual({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'object_write',
      retryable: true,
      safeMessage: 'Publication infrastructure is temporarily unavailable',
    });
    expect(JSON.stringify(classified)).not.toContain('secret');
    expect(JSON.stringify(classified)).not.toContain('private/object');
  });

  it('preserves only a bounded rate-limit retry hint', () => {
    expect(classifyPublicationFailure(
      'asset_copy',
      new WorkshopBlobRateLimitedError(7_000),
    )).toEqual({
      failure: {
        code: 'PUBLICATION_STORAGE_RATE_LIMITED',
        classification: 'object_write',
        retryable: true,
        safeMessage: 'Publication storage is temporarily rate limited',
      },
      retryAfterMs: 7_000,
    });

    const withoutProviderHint = classifyPublicationFailure(
      'asset_copy',
      new WorkshopBlobRateLimitedError(),
    );
    expect(withoutProviderHint).not.toHaveProperty('retryAfterMs');

    expect(classifyPublicationFailure(
      'asset_copy',
      new WorkshopBlobRateLimitedError(3_600_000),
    )).toHaveProperty('retryAfterMs', 15 * 60 * 1_000);

    const invalidProviderHint = classifyPublicationFailure(
      'asset_copy',
      new WorkshopBlobRateLimitedError(),
    );
    expect(invalidProviderHint).not.toHaveProperty('retryAfterMs');
  });

  it('classifies immutable object conflicts as non-retryable', () => {
    expect(classifyPublicationFailure(
      'artifact_write',
      new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT'),
    ).failure).toEqual({
      code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
      classification: 'object_verification',
      retryable: false,
      safeMessage: 'A publication object failed immutable identity verification',
    });
  });

  it('classifies deterministic planning failures as non-retryable content failures', () => {
    expect(classifyPublicationFailure(
      'artifact_build',
      new PublicationPlanningError(),
    ).failure).toEqual({
      code: 'PUBLICATION_CONTENT_BUILD_FAILED',
      classification: 'content_build',
      retryable: false,
      safeMessage: 'Publication content could not be compiled safely',
    });
  });
});
