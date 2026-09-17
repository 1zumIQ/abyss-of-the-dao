import { describe, expect, it } from 'vitest';
import {
  decodeFrozenBytes,
  safeDecodeFrozenBytes,
} from '@daoyuan/schema/versioned-envelope-testing';

import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_HOST_SOURCE,
} from './external-embed-auth';
import { workshopAuthRecoveryCodec } from './workshop-auth-recovery';

const BRIDGE_ID = 'bbbbbbbbbbbbbbbbbbbbbb';

describe('workshop auth recovery capability', () => {
  it('pins the additive v1 recovery bytes for both message directions', () => {
    // This capability shipped after the first released baseline, so its v1
    // bytes are the lineage floor: freezing them keeps future additive
    // recovery fields from rejecting bridge messages already in flight.
    expect(decodeFrozenBytes(
      workshopAuthRecoveryCodec,
      '{"schemaVersion":1,"data":{"source":"daoyuan-auth-host","type":"workshop-recovery-capability","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb"}}',
    )).toEqual({
      schemaVersion: 1,
      data: {
        source: EXTERNAL_AUTH_HOST_SOURCE,
        type: 'workshop-recovery-capability',
        bridgeId: BRIDGE_ID,
      },
    });

    expect(decodeFrozenBytes(
      workshopAuthRecoveryCodec,
      '{"schemaVersion":1,"data":{"source":"daoyuan-auth-frame","type":"open-workshop","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb","returnTo":"/workshop?tab=assets"}}',
    )).toEqual({
      schemaVersion: 1,
      data: {
        source: EXTERNAL_AUTH_FRAME_SOURCE,
        type: 'open-workshop',
        bridgeId: BRIDGE_ID,
        returnTo: '/workshop?tab=assets',
      },
    });
  });

  it('rejects future versions, flat messages, and recovery-forbidden return paths', () => {
    expect(safeDecodeFrozenBytes(workshopAuthRecoveryCodec,
      '{"schemaVersion":2,"data":{"source":"daoyuan-auth-host","type":"workshop-recovery-capability","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb"}}',
    ).success).toBe(false);
    expect(safeDecodeFrozenBytes(workshopAuthRecoveryCodec,
      '{"source":"daoyuan-auth-frame","type":"open-workshop","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb","returnTo":"/workshop"}',
    ).success).toBe(false);
    expect(safeDecodeFrozenBytes(workshopAuthRecoveryCodec,
      '{"schemaVersion":1,"data":{"source":"daoyuan-auth-frame","type":"open-workshop","bridgeId":"bbbbbbbbbbbbbbbbbbbbbb","returnTo":"/workshop/api/registry"}}',
    ).success).toBe(false);
  });
});
