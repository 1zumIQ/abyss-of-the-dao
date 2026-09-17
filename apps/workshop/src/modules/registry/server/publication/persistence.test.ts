import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { registryPublicationFailureCodec } from './persistence';

describe('Registry publication failure envelope', () => {
  it('reads the shipped V1 failure bytes frozen at the release reader', () => {
    // Frozen bytes of the e693288 publication failure writer: readers reject
    // unknown future versions while allowing additive V1 fields.
    expect(decodeFrozenBytes(
      registryPublicationFailureCodec,
      '{"schemaVersion":1,"data":{"code":"OBJECT_CONFLICT","phase":"publish_objects","retryable":false}}',
    )).toEqual({
      schemaVersion: 1,
      data: { code: 'OBJECT_CONFLICT', phase: 'publish_objects', retryable: false },
    });

    expect(registryPublicationFailureCodec.safeDecode({
      schemaVersion: 2,
      data: { code: 'OBJECT_CONFLICT', phase: 'publish_objects', retryable: false },
    }).success).toBe(false);
  });
});
