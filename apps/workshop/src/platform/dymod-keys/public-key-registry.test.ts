import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { WorkshopDymodKeyConfigurationError } from '@daoyuan/domain/dymod/signing';

import { WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES } from './key-environment';
import {
  readDymodPublicKeyRegistry,
  readDymodPublicKeyRegistryDocument,
} from './public-key-registry';

const rfc8032PublicKey = Buffer.from(
  'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  'hex',
).toString('base64url');

function registryJson(
  data: Readonly<Record<string, unknown>> = {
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
): string {
  return JSON.stringify({ schemaVersion: 1, data });
}

function environment(
  registry: string | null = registryJson(),
  runtimeEnvironment = 'preview',
): Readonly<Record<string, string | undefined>> {
  return {
    DAOYUAN_ENVIRONMENT: runtimeEnvironment,
    [WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry]:
      registry ?? undefined,
  };
}

describe('Workshop public .dymod key registry reader', () => {
  it('normalizes through the current codec and emits RFC 8785 bytes with a strong SHA-256 ETag', () => {
    const document = readDymodPublicKeyRegistryDocument(environment(registryJson({
      keys: {
        'preview-z-key': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
      },
      trustDomain: 'preview',
    })));

    expect(document.envelope).toEqual({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: {
          'preview-z-key': {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: rfc8032PublicKey,
          },
        },
      },
    });
    expect(document.canonicalJson).toBe(canonicalizeJson(document.envelope));
    expect(Buffer.from(document.bytes).toString('utf8')).toBe(document.canonicalJson);
    expect(document.sha256).toBe(
      createHash('sha256').update(document.bytes).digest('hex'),
    );
    expect(document.etag).toBe(`"${document.sha256}"`);
  });

  it('reads only the deployment domain and public registry environment variables', () => {
    const accessed = new Set<PropertyKey>();
    const source = environment();
    const guardedEnvironment = new Proxy(source, {
      get(target, property, receiver) {
        accessed.add(property);
        if (property === WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring) {
          throw new Error('private signing keyring must not be read');
        }
        return Reflect.get(target, property, receiver) as string | undefined;
      },
      ownKeys() {
        throw new Error('the public reader must not enumerate the environment');
      },
    });

    expect(readDymodPublicKeyRegistry(guardedEnvironment).data.trustDomain)
      .toBe('preview');
    expect([...accessed]).toEqual([
      'DAOYUAN_ENVIRONMENT',
      WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry,
    ]);
  });

  it.each([
    ['missing registry', null],
    ['empty registry', registryJson({ trustDomain: 'preview', keys: {} })],
    ['trust-domain mismatch', registryJson({
      trustDomain: 'production',
      keys: {
        'production-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
      },
    })],
    ['duplicate public material', registryJson({
      trustDomain: 'preview',
      keys: {
        'preview-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
        'preview-v1-alias': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
        },
      },
    })],
    ['unknown cryptographic field', registryJson({
      trustDomain: 'preview',
      keys: {
        'preview-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rfc8032PublicKey,
          use: 'verify',
        },
      },
    })],
  ])('fails closed for %s', (_label, registry) => {
    expect(() => readDymodPublicKeyRegistry(environment(registry))).toThrow(
      expect.objectContaining({
        code: 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID',
        variableName: WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES
          .trustedPublicKeyRegistry,
      }),
    );
  });

  it('refuses a deployment without an environment instead of serving Preview\'s keys', () => {
    const { DAOYUAN_ENVIRONMENT: _environment, ...unconfigured } = environment(registryJson({
      trustDomain: 'preview',
      keys: {
        'preview-v1': { algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value: rfc8032PublicKey },
      },
    }));
    expect(() => readDymodPublicKeyRegistry(unconfigured)).toThrow(expect.objectContaining({
      code: 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID',
      variableName: 'DAOYUAN_ENVIRONMENT',
    }));
  });

  it('attributes an invalid deployment environment without exposing registry bytes', () => {
    const marker = 'public-registry-marker-that-must-not-leak';
    try {
      readDymodPublicKeyRegistry(environment(marker, 'staging'));
      throw new Error('Expected public registry configuration to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(WorkshopDymodKeyConfigurationError);
      expect(error).toMatchObject({ variableName: 'DAOYUAN_ENVIRONMENT' });
      expect(String(error)).not.toContain(marker);
    }
  });
});
