import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  dymodRawPublicKeyValueSchema,
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
} from './contracts';
import {
  dymodPublicKeyRegistryCodec,
  dymodPublicKeyRegistryDataSchemaV1,
  type DymodPublicKeyRegistryDataV1,
} from './key-registry';

function createRegistry(): DymodPublicKeyRegistryDataV1 {
  return {
    trustDomain: 'preview',
    keys: {
      'workshop-preview-v1': {
        algorithm: 'Ed25519',
        format: 'raw',
        encoding: 'base64url',
        value: 'A'.repeat(43),
      },
    },
  };
}

describe('dymod public key registry contract', () => {
  it('round-trips a versioned trust registry', () => {
    const registry = createRegistry();
    const encoded = dymodPublicKeyRegistryCodec.encode(registry);
    expect(encoded).toEqual({ schemaVersion: 1, data: registry });
    expect(dymodPublicKeyRegistryCodec.decode(encoded)).toEqual(encoded);
  });

  it('strips same-version additions and rejects future versions and empty registries', () => {
    const registry = createRegistry();
    expect(dymodPublicKeyRegistryCodec.safeDecode({
      schemaVersion: 2,
      data: registry,
    }).success).toBe(false);
    expect(dymodPublicKeyRegistryCodec.decode({
      schemaVersion: 1,
      data: { ...registry, arbitrary: true },
      arbitraryRoot: true,
    })).toEqual({ schemaVersion: 1, data: registry });
    // The strict envelope of builds and transport verification refuses the same additions.
    expect(workshopDymodPublicKeyRegistryEnvelopeSchemaV1.safeParse({ schemaVersion: 1, data: registry }).success).toBe(true);
    expect(workshopDymodPublicKeyRegistryEnvelopeSchemaV1.safeParse({
      schemaVersion: 1,
      data: { ...registry, arbitrary: true },
    }).success).toBe(false);
    expect(dymodPublicKeyRegistryDataSchemaV1.safeParse({
      trustDomain: 'preview',
      keys: {},
    }).success).toBe(false);
  });

  it('bounds key rotation history and requires canonical raw public keys', () => {
    expect(dymodRawPublicKeyValueSchema.safeParse('A'.repeat(43)).success).toBe(true);
    expect(dymodRawPublicKeyValueSchema.safeParse(`${'A'.repeat(42)}E`).success).toBe(true);
    expect(dymodRawPublicKeyValueSchema.safeParse(`${'A'.repeat(42)}B`).success).toBe(false);
    expect(Buffer.from('A'.repeat(43), 'base64url')).toEqual(
      Buffer.from(`${'A'.repeat(42)}B`, 'base64url'),
    );
    expect(Buffer.from(`${'A'.repeat(42)}E`, 'base64url').toString('base64url'))
      .toBe(`${'A'.repeat(42)}E`);
    expect(dymodPublicKeyRegistryDataSchemaV1.safeParse({
      trustDomain: 'production',
      keys: Object.fromEntries(Array.from(
        { length: WORKSHOP_DYMOD_LIMITS.trustedPublicKeys + 1 },
        (_, index) => [`key-${index}`, createRegistry().keys['workshop-preview-v1']],
      )),
    }).success).toBe(false);
  });

  it('does not allow aliases for the same public key material', () => {
    const registry = createRegistry();
    const data = {
      ...registry,
      keys: {
        ...registry.keys,
        'workshop-preview-alias': registry.keys['workshop-preview-v1'],
      },
    };
    expect(dymodPublicKeyRegistryDataSchemaV1.safeParse(data).success).toBe(false);
    expect(workshopDymodPublicKeyRegistryEnvelopeSchemaV1.safeParse({ schemaVersion: 1, data }).success).toBe(false);
  });

  it('reads the shipped frozen v1 registry bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 registry writer; the codec is
    // single-version, so the fixture pins the current reader against them.
    expect(decodeFrozenBytes(
      dymodPublicKeyRegistryCodec,
      '{"schemaVersion":1,"data":{"trustDomain":"preview","keys":{"workshop-preview-v1":{"algorithm":"Ed25519","format":"raw","encoding":"base64url","value":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}}}',
    ).data).toEqual(createRegistry());
  });

  it('rejects prototype mutation key IDs before Zod record cloning', () => {
    const registry = createRegistry();
    const keys = JSON.parse(JSON.stringify(registry.keys)) as Record<string, unknown>;
    Object.defineProperty(keys, '__proto__', {
      configurable: true,
      enumerable: true,
      value: registry.keys['workshop-preview-v1'],
    });
    const result = dymodPublicKeyRegistryDataSchemaV1.safeParse({ ...registry, keys });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: ['keys', '__proto__'] }),
      ]));
    }
  });
});
