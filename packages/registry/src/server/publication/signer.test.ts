import {
  createHash,
  generateKeyPairSync,
  verify as verifyEd25519,
  type KeyObject,
} from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DYMOD_SIGNATURE_CONTEXT } from '@daoyuan/domain/dymod/manifest-wire';
import type { DymodSigningKey } from '@daoyuan/domain/dymod/signing';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
} from '@daoyuan/domain/registry/authority';

import {
  createEd25519RegistrySnapshotDescriptorSignerV1,
  type RegistrySnapshotDescriptorSigningInputV1,
} from './signer';

const createdAtEpochMilliseconds = Date.parse('2026-07-20T03:04:05.006Z');
const indexSha256 = 'a'.repeat(64);

function createSigningInput(
  overrides: Partial<RegistrySnapshotDescriptorSigningInputV1> = {},
): RegistrySnapshotDescriptorSigningInputV1 {
  return {
    trustDomain: 'preview',
    generation: '9007199254740992',
    createdAtEpochMilliseconds,
    contentBaseUrl: 'https://workshop-content.example/',
    indexIdentity: {
      sha256: indexSha256,
      byteLength: 4_096,
    },
    ...overrides,
  };
}

function createKey(
  keyId: string,
  trustDomain: DymodSigningKey['trustDomain'] = 'preview',
): Readonly<{
  signingKey: DymodSigningKey;
  publicKey: KeyObject;
}> {
  const pair = generateKeyPairSync('ed25519');
  return Object.freeze({
    signingKey: Object.freeze({
      trustDomain,
      keyId,
      privateKey: pair.privateKey,
    }),
    publicKey: pair.publicKey,
  });
}

function exportRawPublicKey(publicKey: KeyObject): Uint8Array {
  const jwk = publicKey.export({ format: 'jwk' });
  if (typeof jwk.x !== 'string') throw new TypeError('Expected an Ed25519 JWK');
  return Uint8Array.from(Buffer.from(jwk.x, 'base64url'));
}

describe('RegistrySnapshot descriptor signer v1', () => {
  it('creates a strict canonical descriptor with a real Ed25519 signature', async () => {
    const key = createKey('preview-registry-v1');
    const signed = createEd25519RegistrySnapshotDescriptorSignerV1(
      key.signingKey,
    ).sign(createSigningInput());

    await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      signed.descriptor,
      {
        trustDomain: 'preview',
        keyId: key.signingKey.keyId,
        rawPublicKey: exportRawPublicKey(key.publicKey),
      },
    )).resolves.toEqual(signed.descriptor);
    expect(signed.descriptor.signature).toMatchObject({
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
    });
    expect(signed.descriptor.signature.value).toHaveLength(86);
    expect(signed.identity.byteLength).toBe(signed.identity.bytes.byteLength);
    expect(Buffer.from(signed.identity.bytes).toString('utf8')).toBe(
      signed.identity.canonicalJson,
    );
    expect(signed.identity.sha256).toBe(
      createHash('sha256').update(signed.identity.bytes).digest('hex'),
    );
    const expectedCanonicalBytes = signed.identity.bytes;
    const exposedCanonicalBytes = signed.identity.bytes;
    expect(exposedCanonicalBytes).not.toBe(expectedCanonicalBytes);
    exposedCanonicalBytes.fill(0);
    expect(signed.identity.bytes).toEqual(expectedCanonicalBytes);
    expect(Object.isFrozen(signed)).toBe(true);
    expect(Object.isFrozen(signed.descriptor)).toBe(true);
    expect(Object.isFrozen(signed.descriptor.signature)).toBe(true);
  });

  it('never accepts the same signature under the .dymod context', () => {
    const key = createKey('preview-registry-v1');
    const signed = createEd25519RegistrySnapshotDescriptorSignerV1(
      key.signingKey,
    ).sign(createSigningInput());
    const protectedSignature = createRegistrySnapshotProtectedSignatureBytesV1(
      signed.descriptor,
    );
    const protectedValue = JSON.parse(protectedSignature.canonicalJson) as Record<
      string,
      unknown
    >;
    const signature = Buffer.from(signed.descriptor.signature.value, 'base64url');

    expect(protectedValue.context).toBe(REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT);
    expect(protectedValue.context).not.toBe(DYMOD_SIGNATURE_CONTEXT);
    expect(verifyEd25519(
      null,
      protectedSignature.bytes,
      key.publicKey,
      signature,
    )).toBe(true);
    expect(verifyEd25519(
      null,
      Buffer.from(requireCanonicalJson({
        ...protectedValue,
        context: DYMOD_SIGNATURE_CONTEXT,
      }), 'utf8'),
      key.publicKey,
      signature,
    )).toBe(false);
  });

  it('rejects invalid key identity, key type, and trust-domain composition', () => {
    const ed25519 = createKey('preview-registry-v1');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2_048 });

    for (const [invalidKey, rejection] of [
      [{ ...ed25519.signingKey, keyId: 'INVALID KEY' }, z.ZodError],
      [{ ...ed25519.signingKey, trustDomain: 'development' }, z.ZodError],
      [{ ...ed25519.signingKey, privateKey: ed25519.publicKey }, TypeError],
      [{ ...ed25519.signingKey, privateKey: rsa.privateKey }, TypeError],
      [{ ...ed25519.signingKey, privateKey: {} }, TypeError],
    ] as const) {
      expect(() => createEd25519RegistrySnapshotDescriptorSignerV1(
        invalidKey as DymodSigningKey,
      )).toThrow(rejection);
    }

    const signer = createEd25519RegistrySnapshotDescriptorSignerV1(
      ed25519.signingKey,
    );
    // The trust-domain check is sign()'s only TypeError; input faults are Zod issues.
    expect(() => signer.sign(createSigningInput({
      trustDomain: 'production',
    }))).toThrow(TypeError);
  });

  it('is deterministic and rejects additions to the signing input', () => {
    const key = createKey('preview-registry-v1');
    const signer = createEd25519RegistrySnapshotDescriptorSignerV1(key.signingKey);
    const input = createSigningInput();

    expect(signer.sign(input)).toEqual(signer.sign(input));
    expect(() => signer.sign({
      ...input,
      addition: true,
    } as RegistrySnapshotDescriptorSigningInputV1)).toThrow(expect.objectContaining({
      issues: [expect.objectContaining({ code: 'unrecognized_keys', path: [], keys: ['addition'] })],
    }));
    expect(() => signer.sign({
      ...input,
      indexIdentity: {
        ...input.indexIdentity,
        addition: true,
      },
    } as RegistrySnapshotDescriptorSigningInputV1)).toThrow(expect.objectContaining({
      issues: [expect.objectContaining({ code: 'unrecognized_keys', path: ['indexIdentity'], keys: ['addition'] })],
    }));
  });

  it('retains the caller-selected frozen key across an active-key rotation', () => {
    const previous = createKey('preview-registry-v1');
    const next = createKey('preview-registry-v2');
    let activeSigningKey = previous.signingKey;
    const keyring = Object.freeze({
      getActiveSigningKey: () => activeSigningKey,
    });
    const selectedAtSnapshotStart = keyring.getActiveSigningKey();
    const signer = createEd25519RegistrySnapshotDescriptorSignerV1(
      selectedAtSnapshotStart,
    );
    activeSigningKey = next.signingKey;

    const firstAttempt = signer.sign(createSigningInput());
    const retry = signer.sign(createSigningInput());
    const signature = Buffer.from(firstAttempt.descriptor.signature.value, 'base64url');
    const protectedBytes = createRegistrySnapshotProtectedSignatureBytesV1(
      firstAttempt.descriptor,
    ).bytes;

    expect(Object.isFrozen(selectedAtSnapshotStart)).toBe(true);
    expect(retry).toEqual(firstAttempt);
    expect(firstAttempt.descriptor.signature.keyId).toBe('preview-registry-v1');
    expect(verifyEd25519(
      null,
      protectedBytes,
      previous.publicKey,
      signature,
    )).toBe(true);
    expect(verifyEd25519(
      null,
      protectedBytes,
      next.publicKey,
      signature,
    )).toBe(false);
  });

  it('derives the exact seven-day window and hash-addressed Index identity', () => {
    const key = createKey('preview-registry-v1');
    const signer = createEd25519RegistrySnapshotDescriptorSignerV1(key.signingKey);
    const signed = signer.sign(createSigningInput());

    expect(signed.descriptor).toMatchObject({
      schemaVersion: 1,
      generation: '9007199254740992',
      createdAt: '2026-07-20T03:04:05.006Z',
      expiresAt: '2026-07-27T03:04:05.006Z',
      indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
      indexSha256,
      indexByteLength: 4_096,
    });
    expect(
      Date.parse(signed.descriptor.expiresAt)
        - Date.parse(signed.descriptor.createdAt),
    ).toBe(REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS);

    expect(() => signer.sign(createSigningInput({
      createdAtEpochMilliseconds: Number.MAX_SAFE_INTEGER,
    }))).toThrow(RangeError);
    for (const [invalidInput, path] of [
      [createSigningInput({
        indexIdentity: { sha256: 'b'.repeat(63), byteLength: 4_096 },
      }), ['indexIdentity', 'sha256']],
      [createSigningInput({
        indexIdentity: { sha256: indexSha256, byteLength: 0 },
      }), ['indexIdentity', 'byteLength']],
    ] as const) {
      expect(() => signer.sign(invalidInput)).toThrow(expect.objectContaining({
        issues: [expect.objectContaining({ path })],
      }));
    }
  });
});
