import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  generateKeyPairSync,
  sign as signEd25519,
  type JsonWebKey,
} from 'node:crypto';

import {
  DYMOD_MAX_RETAINED_PRIVATE_KEYS,
  dymodSigningKeyringConfigCodec,
  dymodSigningKeyringConfigDataSchemaV1,
  readDymodSigningKeyring,
  readDymodTrustedPublicKeyRegistry,
  readWorkshopDymodSigningConfiguration,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
} from './signing-config';
import { WorkshopDymodKeyConfigurationError } from '@daoyuan/domain/dymod/signing';

const rfc8032Seed = Buffer.from(
  '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60',
  'hex',
).toString('base64url');
const rfc8032PublicKey = Buffer.from(
  'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  'hex',
).toString('base64url');

function validEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> {
  return {
    DAOYUAN_ENVIRONMENT: 'preview',
    [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        active: {
          keyId: 'preview-rfc8032-v1',
          algorithm: 'Ed25519',
          format: 'raw-seed',
          encoding: 'base64url',
          value: rfc8032Seed,
        },
        retained: [],
      },
    }),
    [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: {
          'preview-rfc8032-v1': {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: rfc8032PublicKey,
          },
        },
      },
    }),
    ...overrides,
  };
}

function createRawEd25519KeyPair(): Readonly<{ privateSeed: string; publicKey: string }> {
  const pair = generateKeyPairSync('ed25519');
  const privateJwk: JsonWebKey = pair.privateKey.export({ format: 'jwk' });
  const publicJwk: JsonWebKey = pair.publicKey.export({ format: 'jwk' });
  if (typeof privateJwk.d !== 'string' || typeof publicJwk.x !== 'string') {
    throw new TypeError('Node did not export an Ed25519 JWK');
  }
  return { privateSeed: privateJwk.d, publicKey: publicJwk.x };
}

describe('Workshop .dymod signing configuration', () => {
  it('reads the shipped frozen v1 keyring bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 keyring env writer using the
    // RFC 8032 Ed25519 test seed; the codec is single-version, so the fixture
    // pins the current reader against those bytes.
    expect(decodeFrozenBytes(
      dymodSigningKeyringConfigCodec,
      '{"schemaVersion":1,"data":{"trustDomain":"preview","active":{"keyId":"preview-rfc8032-v1","algorithm":"Ed25519","format":"raw-seed","encoding":"base64url","value":"nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A"},"retained":[]}}',
    ).data.active).toMatchObject({
      keyId: 'preview-rfc8032-v1',
      value: rfc8032Seed,
    });
  });

  it('strips same-version root and data additions from the signing keyring envelope', () => {
    const serialized = JSON.parse(validEnvironment()[
      WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring
    ] ?? '') as { data: Record<string, unknown> };
    const decoded = dymodSigningKeyringConfigCodec.decode({
      ...serialized,
      rootAddition: true,
      data: { ...serialized.data, dataAddition: true },
    });

    expect(decoded).toEqual(serialized);
  });

  it('imports the RFC 8032 Ed25519 test key without retaining its serialized seed', () => {
    const config = readWorkshopDymodSigningConfiguration(validEnvironment());
    const activeSigningKey = config.signingKeys.getActiveSigningKey();
    const signature = signEd25519(null, Buffer.alloc(0), activeSigningKey.privateKey);

    expect(signature.toString('hex')).toBe(
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155'
      + '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
    );
    expect(activeSigningKey).toMatchObject({
      trustDomain: 'preview',
      keyId: 'preview-rfc8032-v1',
    });
    expect(activeSigningKey).not.toHaveProperty('value');
    expect(activeSigningKey.privateKey.type).toBe('private');
  });

  it('loads the public registry independently from private signing material', () => {
    const environment = {
      ...validEnvironment(),
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: undefined,
    };
    const registry = readDymodTrustedPublicKeyRegistry(environment);

    expect(registry.trustDomain).toBe('preview');
    expect(registry.keyIds).toEqual(['preview-rfc8032-v1']);
    expect(registry.getPublicKey('preview-rfc8032-v1')).toMatchObject({
      type: 'public',
      asymmetricKeyType: 'ed25519',
    });
  });

  it('supports retained historical public keys without making them active signers', () => {
    const historical = createRawEd25519KeyPair();
    const environment = validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          active: {
            keyId: 'preview-rfc8032-v1',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: rfc8032Seed,
          },
          retained: [{
            keyId: 'preview-historical-v0',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: historical.privateSeed,
          }],
        },
      }),
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          keys: {
            'preview-rfc8032-v1': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: rfc8032PublicKey,
            },
            'preview-historical-v0': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: historical.publicKey,
            },
          },
        },
      }),
    });
    const config = readWorkshopDymodSigningConfiguration(environment);

    expect(config.signingKeys.activeKeyId).toBe('preview-rfc8032-v1');
    expect(config.signingKeys.getActiveSigningKey().keyId).toBe('preview-rfc8032-v1');
    expect(config.signingKeys.getSigningKey('preview-historical-v0')).toMatchObject({
      keyId: 'preview-historical-v0',
      privateKey: expect.objectContaining({ type: 'private' }),
    });
    expect(config.trustedPublicKeys.keyIds).toEqual([
      'preview-historical-v0',
      'preview-rfc8032-v1',
    ]);

    const withoutRetainedPrivateKey = readWorkshopDymodSigningConfiguration({
      ...environment,
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: validEnvironment()[
        WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring
      ],
    });
    expect(() => withoutRetainedPrivateKey.signingKeys.requireSigningKey(
      'preview-historical-v0',
    )).toThrow(expect.objectContaining({ code: 'DYMOD_SIGNING_KEY_UNAVAILABLE' }));
  });

  it.each([
    ['future signing schema', {
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
        ...JSON.parse(validEnvironment()[
          WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring
        ] ?? '') as Record<string, unknown>,
        schemaVersion: 2,
      }),
    }, WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring],
    ['future registry schema', {
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: JSON.stringify({
        ...JSON.parse(validEnvironment()[
          WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry
        ] ?? '') as Record<string, unknown>,
        schemaVersion: 2,
      }),
    }, WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry],
    ['malformed private seed', {
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          active: {
            keyId: 'preview-rfc8032-v1',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: `${rfc8032Seed}=`,
          },
          retained: [],
        },
      }),
    }, WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring],
  ])('fails closed for %s', (_label, overrides, expectedVariable) => {
    expect(() => readWorkshopDymodSigningConfiguration(validEnvironment(overrides)))
      .toThrow(expect.objectContaining({
        code: 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID',
        variableName: expectedVariable,
      }));
  });

  it('rejects a production trust root in Preview and an invalid deployment value', () => {
    const productionRegistry = JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'production',
        keys: {
          'production-v1': {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: rfc8032PublicKey,
          },
        },
      },
    });
    expect(() => readDymodTrustedPublicKeyRegistry(validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: productionRegistry,
    }))).toThrow(WorkshopDymodKeyConfigurationError);
    expect(() => readDymodTrustedPublicKeyRegistry(validEnvironment({
      DAOYUAN_ENVIRONMENT: 'staging',
    }))).toThrow(expect.objectContaining({ variableName: 'DAOYUAN_ENVIRONMENT' }));
  });

  it('rejects a signing seed that does not match the trusted key ID', () => {
    const differentPair = createRawEd25519KeyPair();
    const registry = readDymodTrustedPublicKeyRegistry(validEnvironment());
    const environment = validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          active: {
            keyId: 'preview-rfc8032-v1',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: differentPair.privateSeed,
          },
          retained: [],
        },
      }),
    });

    expect(() => readDymodSigningKeyring(environment, registry)).toThrow(
      expect.objectContaining({
        variableName: WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring,
      }),
    );
  });

  it('rejects duplicate IDs, duplicate seed material, and an oversized retained set', () => {
    const other = createRawEd25519KeyPair();
    const privateKey = (keyId: string, value: string) => ({
      keyId,
      algorithm: 'Ed25519' as const,
      format: 'raw-seed' as const,
      encoding: 'base64url' as const,
      value,
    });
    const active = privateKey('preview-v2', rfc8032Seed);

    expect(dymodSigningKeyringConfigDataSchemaV1.safeParse({
      trustDomain: 'preview',
      active,
      retained: [privateKey('preview-v2', other.privateSeed)],
    }).success).toBe(false);
    expect(dymodSigningKeyringConfigDataSchemaV1.safeParse({
      trustDomain: 'preview',
      active,
      retained: [privateKey('preview-v1', rfc8032Seed)],
    }).success).toBe(false);
    expect(dymodSigningKeyringConfigDataSchemaV1.safeParse({
      trustDomain: 'preview',
      active,
      retained: Array.from(
        { length: DYMOD_MAX_RETAINED_PRIVATE_KEYS + 1 },
        (_unused, index) => {
          const generated = createRawEd25519KeyPair();
          return privateKey(`preview-retained-${index}`, generated.privateSeed);
        },
      ),
    }).success).toBe(false);
  });

  it('rejects a retained seed that does not match its historical public key', () => {
    const retainedPrivate = createRawEd25519KeyPair();
    const unrelatedPublic = createRawEd25519KeyPair();
    const environment = validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          active: {
            keyId: 'preview-rfc8032-v1',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: rfc8032Seed,
          },
          retained: [{
            keyId: 'preview-retained-v0',
            algorithm: 'Ed25519',
            format: 'raw-seed',
            encoding: 'base64url',
            value: retainedPrivate.privateSeed,
          }],
        },
      }),
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: JSON.stringify({
        schemaVersion: 1,
        data: {
          trustDomain: 'preview',
          keys: {
            'preview-rfc8032-v1': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: rfc8032PublicKey,
            },
            'preview-retained-v0': {
              algorithm: 'Ed25519',
              format: 'raw',
              encoding: 'base64url',
              value: unrelatedPublic.publicKey,
            },
          },
        },
      }),
    });

    expect(() => readWorkshopDymodSigningConfiguration(environment)).toThrow(
      expect.objectContaining({
        variableName: WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring,
      }),
    );
  });

  it('does not expose serialized key material in configuration errors', () => {
    const secretMarker = 'private-seed-must-not-leak';
    const environment = validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: secretMarker,
    });

    try {
      readWorkshopDymodSigningConfiguration(environment);
      throw new Error('Expected key configuration to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(WorkshopDymodKeyConfigurationError);
      expect(String(error)).not.toContain(secretMarker);
    }
  });

  it('rejects config members that a Zod object clone would silently drop', () => {
    const serialized = JSON.parse(validEnvironment()[
      WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring
    ] ?? '') as { data: Record<string, unknown> };
    Object.defineProperty(serialized.data, '__proto__', {
      enumerable: true,
      value: 'must-not-be-dropped',
    });
    const environment = validEnvironment({
      [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify(serialized),
    });

    expect(() => readWorkshopDymodSigningConfiguration(environment)).toThrow(
      expect.objectContaining({
        variableName: WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring,
      }),
    );
  });
});
