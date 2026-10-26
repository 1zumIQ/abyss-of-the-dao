import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, type JsonWebKey } from 'node:crypto';

import {
  readDymodSigningKeyring,
  readDymodTrustedPublicKeyRegistry,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
} from './signing-config';
import {
  assertDymodSigningKeysAreIndependent,
  DymodSigningKeyIndependenceError,
} from './key-invariants';

function createKey(): Readonly<{ privateSeed: string; publicKey: string }> {
  const pair = generateKeyPairSync('ed25519');
  const privateJwk: JsonWebKey = pair.privateKey.export({ format: 'jwk' });
  const publicJwk: JsonWebKey = pair.publicKey.export({ format: 'jwk' });
  if (typeof privateJwk.d !== 'string' || typeof publicJwk.x !== 'string') {
    throw new TypeError('Node did not export an Ed25519 JWK');
  }
  return { privateSeed: privateJwk.d, publicKey: publicJwk.x };
}

const active = createKey();
const retained = createKey();
const environment = {
  DAOYUAN_ENVIRONMENT: 'preview',
  [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring]: JSON.stringify({
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      active: {
        keyId: 'preview-v2',
        algorithm: 'Ed25519',
        format: 'raw-seed',
        encoding: 'base64url',
        value: active.privateSeed,
      },
      retained: [{
        keyId: 'preview-v1',
        algorithm: 'Ed25519',
        format: 'raw-seed',
        encoding: 'base64url',
        value: retained.privateSeed,
      }],
    },
  }),
  [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]: JSON.stringify({
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      keys: {
        'preview-v2': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: active.publicKey,
        },
        'preview-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: retained.publicKey,
        },
      },
    },
  }),
};

const registry = readDymodTrustedPublicKeyRegistry(environment);
const signingKeys = readDymodSigningKeyring(environment, registry);

describe('.dymod signing key independence', () => {
  it('accepts signing seeds independent from session and HMAC secrets', () => {
    expect(() => assertDymodSigningKeysAreIndependent(signingKeys, {
      authSession: Buffer.alloc(32, 1),
      discordSubjectLookup: [Buffer.alloc(32, 2)],
      publisher: Buffer.alloc(32, 3),
    })).not.toThrow();
  });

  it.each([
    ['active', active.privateSeed],
    ['retained', retained.privateSeed],
  ])('rejects reuse of the %s signing seed as another platform secret', (_label, seed) => {
    expect(() => assertDymodSigningKeysAreIndependent(
      signingKeys,
      {
        authSession: Buffer.alloc(32, 1),
        discordSubjectLookup: [Buffer.alloc(32, 2)],
        publisher: Buffer.from(seed, 'base64url'),
      },
    )).toThrow(DymodSigningKeyIndependenceError);
  });

  it('fails closed for malformed comparison material without exposing it', () => {
    const secretMarker = Buffer.from('secret-marker');
    try {
      assertDymodSigningKeysAreIndependent(signingKeys, {
        authSession: secretMarker,
        discordSubjectLookup: [Buffer.alloc(32, 2)],
        publisher: Buffer.alloc(32, 3),
      });
      throw new Error('Expected signing-key independence to fail');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'DYMOD_SIGNING_KEY_INDEPENDENCE_VIOLATION',
      });
      expect(String(error)).not.toContain(secretMarker.toString());
    }
  });

  it('requires at least the active Discord subject lookup key', () => {
    expect(() => assertDymodSigningKeysAreIndependent(signingKeys, {
      authSession: Buffer.alloc(32, 1),
      discordSubjectLookup: [],
      publisher: Buffer.alloc(32, 3),
    })).toThrow(DymodSigningKeyIndependenceError);
  });
});
