import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import { WorkshopBlobRateLimitedError } from '@daoyuan/blob/workshop/server/errors';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { PublicationImageProviderError } from './image-verifier-error';
import { classifyPublicationFailure } from './errors';
import { PublicationObjectStorageError } from './object-storage';
import { PublicationPlanningError } from './planner';
import { publicationError, unwrapPublicationPersistenceResult } from './publication-error';

const privateProviderToken = 'publication-provider-token-test-sentinel';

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
      new Error(`token=${privateProviderToken} pathname=private/object`),
    );

    expect(classified.failure).toEqual({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'object_write',
      retryable: true,
      safeMessage: 'Publication infrastructure is temporarily unavailable',
    });
    expect(JSON.stringify(classified)).not.toContain(privateProviderToken);
    expect(JSON.stringify(classified)).not.toContain('private/object');
  });

  it('stops on a defect no classifier recognizes instead of retrying it', async () => {
    const defect = new TypeError(`Cannot read properties of undefined token=${privateProviderToken}`);
    await runServerEffect(Effect.die(defect)).catch(() => undefined);

    const classified = classifyPublicationFailure('artifact_build', defect);

    expect(classified).toEqual({
      failure: {
        code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
        classification: 'artifact_build',
        retryable: false,
        safeMessage: 'Publication stopped on an unclassified internal failure',
      },
    });
    expect(JSON.stringify(classified)).not.toContain(privateProviderToken);
  });

  it('keeps retrying an upstream outage and a declared provider failure', async () => {
    const reset = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    const provider = new Error('R2 put failed: InternalError (10001)');
    await runServerEffect(Effect.die(reset)).catch(() => undefined);
    await runServerEffect(Effect.fail(provider)).catch(() => undefined);

    expect(classifyPublicationFailure('asset_copy', reset).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    expect(classifyPublicationFailure('asset_copy', provider).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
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

  it.each([
    ['provider_internal_error', 'PUBLICATION_IMAGE_PROVIDER_UNAVAILABLE', 'infrastructure', true],
    ['provider_exception', 'PUBLICATION_IMAGE_PROVIDER_UNAVAILABLE', 'infrastructure', true],
    ['provider_rejected', 'PUBLICATION_IMAGE_PROVIDER_UNAVAILABLE', 'infrastructure', true],
    ['provider_invalid_input', 'PUBLICATION_IMAGE_PROVIDER_REJECTED', 'object_verification', false],
    ['provider_decode_mismatch', 'PUBLICATION_IMAGE_PROVIDER_REJECTED', 'object_verification', false],
    ['provider_output_limit', 'PUBLICATION_IMAGE_PROVIDER_OUTPUT_LIMIT', 'object_verification', false],
    ['provider_usage_limit', 'PUBLICATION_IMAGE_PROVIDER_USAGE_LIMIT', 'configuration', false],
    ['provider_binding_unavailable', 'PUBLICATION_IMAGE_PROVIDER_CONFIGURATION_INVALID', 'configuration', false],
  ] as const)('classifies image provider %s without persisting its raw cause', (
    reason,
    code,
    classification,
    retryable,
  ) => {
    const classified = classifyPublicationFailure(
      'asset_copy',
      new PublicationImageProviderError(
        'main_output',
        reason,
        { cause: new Error(`token=${privateProviderToken} pathname=private/object`) },
      ),
    );

    expect(classified.failure).toMatchObject({ code, classification, retryable });
    expect(JSON.stringify(classified)).not.toContain(privateProviderToken);
    expect(JSON.stringify(classified)).not.toContain('private/object');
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

describe('publication persistence failures', () => {
  it.each([
    ['not_found', 'PUBLICATION_NOT_FOUND', 'publication_terminated', false],
    ['fence_lost', 'PUBLICATION_FENCE_LOST', 'publication_terminated', false],
    ['state_conflict', 'PUBLICATION_STATE_CONFLICT', 'publication_terminated', false],
    ['data_integrity', 'PUBLICATION_INPUT_INVALID', 'source_integrity', false],
    ['object_conflict', 'PUBLICATION_OBJECT_IDENTITY_CONFLICT', 'object_verification', false],
    ['infrastructure', 'PUBLICATION_INFRASTRUCTURE_FAILED', 'infrastructure', true],
  ] as const)('preserves retry and durable classification for %s', (input, code, classification, retryable) => {
    expect(() => unwrapPublicationPersistenceResult({ ok: false, code: input })).toThrowError(
      expect.objectContaining({
        code,
        failure: expect.objectContaining({ code, classification, retryable }),
      }),
    );
  });
});
