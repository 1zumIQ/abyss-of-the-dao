import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { workshopWorkflowDispatchFailureCodec } from './contract';

/**
 * Frozen bytes of the shipped v1 dispatcher failure writer
 * (schema-evolution.md §7): hand-authored from the release-revision
 * (e69328810b) shape and never regenerated from the live schema.
 */
const frozenDispatchFailureV1 = `{"schemaVersion":1,"data":{"code":"provider_temporarily_unavailable","classification":"transient_provider","retryable":true}}`;

describe('workshop workflow dispatch failure persistence codec', () => {
  it('reads shipped frozen v1 dispatch failure bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(
      workshopWorkflowDispatchFailureCodec,
      frozenDispatchFailureV1,
    );
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data).toEqual({
      code: 'provider_temporarily_unavailable',
      classification: 'transient_provider',
      retryable: true,
    });
  });

  it('fails closed on a future dispatch failure envelope version', () => {
    expect(workshopWorkflowDispatchFailureCodec.safeDecode({
      schemaVersion: 2,
      data: {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    }).success).toBe(false);
  });
});
