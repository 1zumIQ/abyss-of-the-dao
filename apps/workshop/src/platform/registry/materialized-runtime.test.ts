import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { resolveWorkshopMaterializedRegistryConfiguration } from './materialized-runtime';

const publicBlobOrigin = 'https://workshop-content.example';
const keyId = 'preview-registry-v1';

function rawPublicKey(): string {
  return generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x!;
}

function environment(trustDomain: 'preview' | 'production', value = rawPublicKey()) {
  return {
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: publicBlobOrigin,
    DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain,
        keys: {
          [keyId]: { algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value },
        },
      },
    }),
    DAOYUAN_ENVIRONMENT: 'development',
  } as const;
}

describe('Workshop materialized Registry configuration', () => {
  it('reads content from the public Blob origin, never PUBLIC_SITE_ORIGIN', () => {
    const value = rawPublicKey();

    expect(resolveWorkshopMaterializedRegistryConfiguration({
      ...environment('preview', value),
      PUBLIC_SITE_ORIGIN: 'https://deployment-protected.example',
    })).toEqual({
      trustDomain: 'preview',
      publicOrigin: publicBlobOrigin,
      keys: [{ keyId, rawPublicKey: Uint8Array.from(Buffer.from(value, 'base64url')) }],
    });
  });

  it('rejects Registry keys from another trust domain', () => {
    expect(() => resolveWorkshopMaterializedRegistryConfiguration(environment('production')))
      .toThrow(expect.objectContaining({
        variableName: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
      }));
  });

  it('rejects a missing public Blob origin', () => {
    expect(() => resolveWorkshopMaterializedRegistryConfiguration({
      ...environment('preview'),
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: undefined,
    })).toThrow(expect.objectContaining({
      variableName: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
    }));
  });
});
