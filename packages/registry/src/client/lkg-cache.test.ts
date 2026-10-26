import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { workshopRegistryLkgPointerCodec } from './lkg-cache';

describe('Workshop Registry LKG cache pointer', () => {
  it('reads the shipped V1 pointer bytes and rejects future versions', () => {
    // Frozen bytes of the e693288 LKG writer: the dedicated Cache Storage
    // `current.json` pointer object.
    const decoded = decodeFrozenBytes(
      workshopRegistryLkgPointerCodec,
      '{"schemaVersion":1,"data":{"trustDomain":"production","descriptorSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","indexSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}',
    );
    expect(decoded).toEqual({
      schemaVersion: 1,
      data: {
        trustDomain: 'production',
        descriptorSha256: 'a'.repeat(64),
        indexSha256: 'b'.repeat(64),
      },
    });

    expect(workshopRegistryLkgPointerCodec.safeDecode({
      schemaVersion: 2,
      data: {
        trustDomain: 'production',
        descriptorSha256: 'a'.repeat(64),
        indexSha256: 'b'.repeat(64),
      },
    }).success).toBe(false);
  });
});
