import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes, safeDecodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION,
  internalRoutePathStorageCodec,
} from './route-path';

describe('modal route path storage codec', () => {
  it('decodes the shipped legacy scalar and v1 Envelope bytes as frozen literals', () => {
    // Frozen bytes of the pre-envelope sessionStorage writer and the v1 envelope writer.
    const frozenRoutePathLegacyBytes = '"/characters/林若悠"';
    const frozenRoutePathEnvelopeV1Json = '{"schemaVersion":1,"data":"/characters/林若悠"}';

    expect(decodeFrozenBytes(internalRoutePathStorageCodec, frozenRoutePathLegacyBytes)).toEqual({
      schemaVersion: INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION,
      data: '/characters/林若悠',
    });
    expect(decodeFrozenBytes(internalRoutePathStorageCodec, frozenRoutePathEnvelopeV1Json)).toEqual({
      schemaVersion: INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION,
      data: '/characters/林若悠',
    });
  });

  it('rejects unsupported future envelopes and non-internal paths', () => {
    expect(safeDecodeFrozenBytes(
      internalRoutePathStorageCodec,
      '{"schemaVersion":2,"data":"/characters/林若悠"}',
    ).success).toBe(false);
    expect(safeDecodeFrozenBytes(
      internalRoutePathStorageCodec,
      '"https://elsewhere.example/characters"',
    ).success).toBe(false);
  });
});
