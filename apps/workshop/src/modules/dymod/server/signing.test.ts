import { describe, expect, it } from 'vitest';
import {
  generateKeyPairSync,
  verify as verifyEd25519,
  type KeyObject,
} from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  DYMOD_SIGNATURE_CONTEXT,
  type DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';

import type {
  DymodActiveSigningKey,
  DymodTrustedPublicKeyRegistry,
} from './signing-config';
import {
  createDymodProtectedSignatureBytesV1,
  createEd25519DymodManifestSigner,
  createEd25519DymodManifestVerifier,
  type DymodManifestSigningInputV2,
} from './signing';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function createSigningInput(displayName = 'Snow'): DymodManifestSigningInputV2 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    schemaVersion: 2,
    payload: {
      package: {
        type: 'mod',
        id: `mod:${name}`,
        name,
        version: '1.0.0',
        displayName,
        publisherId,
      },
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      openingPresets: {},
      entries: {
        [entryId]: {
          type: 'worldbook',
          path: `worldbooks/${entryId}.json`,
          defaultEnabled: true,
        },
      },
      ordering: {
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: [],
        openingPresetOrder: [],
      },
      files: [{
        path: `worldbooks/${entryId}.json`,
        sha256: 'b'.repeat(64),
        byteLength: 12,
      }],
      assets: {},
      blobs: [],
    },
  };
}

function createKey(keyId: string): Readonly<{
  signingKey: DymodActiveSigningKey;
  publicKey: KeyObject;
}> {
  const pair = generateKeyPairSync('ed25519');
  return {
    signingKey: Object.freeze({
      trustDomain: 'preview',
      keyId,
      privateKey: pair.privateKey,
    }),
    publicKey: pair.publicKey,
  };
}

function createRegistry(
  keys: Readonly<Record<string, KeyObject>>,
): DymodTrustedPublicKeyRegistry {
  const keyIds = Object.freeze(Object.keys(keys).sort());
  return Object.freeze({
    trustDomain: 'preview',
    keyIds,
    getPublicKey(keyId: string): KeyObject | undefined {
      return keys[keyId];
    },
  });
}

describe('.dymod Ed25519 signatures', () => {
  it('protects the exact domain, schema, algorithm, key ID, and payload JCS value', () => {
    const input = createSigningInput();
    const bytes = createDymodProtectedSignatureBytesV1(input, 'preview-v1');
    const json = Buffer.from(bytes).toString('utf8');
    const protectedValue = JSON.parse(json) as Record<string, unknown>;

    expect(Object.keys(protectedValue)).toEqual([
      'algorithm',
      'context',
      'keyId',
      'payload',
      'schemaVersion',
    ]);
    expect(protectedValue).toMatchObject({
      context: DYMOD_SIGNATURE_CONTEXT,
      schemaVersion: 2,
      algorithm: 'Ed25519',
      keyId: 'preview-v1',
      payload: input.payload,
    });
    expect(json).toBe(requireCanonicalJson(protectedValue));
  });

  it('creates deterministic signatures and verifies the original wire manifest', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry({
      'preview-v1': key.publicKey,
    }));
    const input = createSigningInput();

    const first = signer.sign(input);
    const second = signer.sign(input);
    expect(second).toEqual(first);
    expect(() => verifier.verify(first)).not.toThrow();
    expect(first.signature).toMatchObject({
      algorithm: 'Ed25519',
      keyId: 'preview-v1',
    });
    expect(Buffer.from(first.signature.value, 'base64url')).toHaveLength(64);
  });

  it('is independent of JavaScript object insertion order', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const input = createSigningInput();
    const reversedPayload = Object.fromEntries(
      Object.entries(input.payload).reverse(),
    ) as DymodManifestSigningInputV2['payload'];

    expect(signer.sign({ ...input, payload: reversedPayload }).signature.value).toBe(
      signer.sign(input).signature.value,
    );
  });

  it('snapshots injected key objects when composing signer and verifier', () => {
    const original = createKey('preview-v1');
    const replacement = createKey('preview-v1');
    const mutableSigningKey = { ...original.signingKey };
    const mutablePublicKeys: Record<string, KeyObject> = {
      'preview-v1': original.publicKey,
    };
    const signer = createEd25519DymodManifestSigner(mutableSigningKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry(mutablePublicKeys));

    mutableSigningKey.privateKey = replacement.signingKey.privateKey;
    mutablePublicKeys['preview-v1'] = replacement.publicKey;
    const manifest = signer.sign(createSigningInput());

    expect(() => verifier.verify(manifest)).not.toThrow();
    expect(verifyEd25519(
      null,
      createDymodProtectedSignatureBytesV1(createSigningInput(), 'preview-v1'),
      replacement.publicKey,
      Buffer.from(manifest.signature.value, 'base64url'),
    )).toBe(false);
  });

  it('rejects JavaScript structures that cannot survive cryptographic parsing losslessly', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);

    const ownPrototypeKey = createSigningInput();
    Object.defineProperty(ownPrototypeKey.payload.dependencies, '__proto__', {
      enumerable: true,
      value: '^1.0.0',
    });

    const symbolData = createSigningInput();
    Object.defineProperty(symbolData.payload, Symbol('hidden'), {
      enumerable: true,
      value: true,
    });

    const nonEnumerableData = createSigningInput();
    Object.defineProperty(nonEnumerableData.payload, 'hidden', {
      enumerable: false,
      value: true,
    });

    const customArrayData = createSigningInput();
    Object.assign(customArrayData.payload.ordering.worldbookOrder, { metadata: true });

    let getterCalled = false;
    const accessorData = createSigningInput();
    Object.defineProperty(accessorData.payload, 'hidden', {
      enumerable: true,
      get() {
        getterCalled = true;
        return true;
      },
    });

    for (const input of [
      ownPrototypeKey,
      symbolData,
      nonEnumerableData,
      customArrayData,
      accessorData,
    ]) {
      expect(() => signer.sign(input)).toThrow();
      expect(() => createDymodProtectedSignatureBytesV1(input, 'preview-v1')).toThrow();
    }
    expect(getterCalled).toBe(false);
  });

  it('rejects a hostile raw wire manifest before signature verification', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry({
      'preview-v1': key.publicKey,
    }));
    const hostile = structuredClone(signer.sign(createSigningInput()));
    Object.defineProperty(hostile.payload.dependencies, '__proto__', {
      enumerable: true,
      value: '^1.0.0',
    });

    expect(() => verifier.verify(hostile)).toThrow();
  });

  it('rejects payload, protected key ID, and unknown-key tampering', () => {
    const firstKey = createKey('preview-v1');
    const secondKey = createKey('preview-v2');
    const signer = createEd25519DymodManifestSigner(firstKey.signingKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry({
      'preview-v1': firstKey.publicKey,
      'preview-v2': secondKey.publicKey,
    }));
    const manifest = signer.sign(createSigningInput());
    const tamperedPayload: DymodManifestWire = {
      ...manifest,
      payload: {
        ...manifest.payload,
        package: { ...manifest.payload.package, displayName: 'Rain' },
      },
    };
    const tamperedKnownKeyId: DymodManifestWire = {
      ...manifest,
      signature: { ...manifest.signature, keyId: 'preview-v2' },
    };
    const tamperedUnknownKeyId: DymodManifestWire = {
      ...manifest,
      signature: { ...manifest.signature, keyId: 'preview-unknown' },
    };

    expect(() => verifier.verify(tamperedPayload)).toThrow(
      expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }),
    );
    expect(() => verifier.verify(tamperedKnownKeyId)).toThrow(
      expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }),
    );
    expect(() => verifier.verify(tamperedUnknownKeyId)).toThrow(
      expect.objectContaining({ code: 'DYMOD_SIGNING_KEY_UNKNOWN' }),
    );
  });

  it('rejects schema, algorithm, signature bytes, and trailing-bit aliases', () => {
    const key = createKey('preview-v1');
    const verifier = createEd25519DymodManifestVerifier(createRegistry({
      'preview-v1': key.publicKey,
    }));
    const manifest = createEd25519DymodManifestSigner(key.signingKey)
      .sign(createSigningInput());
    const changedFirstCharacter = manifest.signature.value[0] === 'A' ? 'B' : 'A';
    const changedSignature: DymodManifestWire = {
      ...manifest,
      signature: {
        ...manifest.signature,
        value: `${changedFirstCharacter}${manifest.signature.value.slice(1)}`,
      },
    };
    const aliasByCanonicalLastCharacter: Readonly<Record<string, string>> = {
      A: 'B',
      Q: 'R',
      g: 'h',
      w: 'x',
    };
    const canonicalLastCharacter = manifest.signature.value.at(-1);
    const aliasLastCharacter = canonicalLastCharacter
      ? aliasByCanonicalLastCharacter[canonicalLastCharacter]
      : undefined;
    if (!aliasLastCharacter) throw new TypeError('Unexpected Ed25519 signature encoding');
    const aliasedSignatureValue = `${manifest.signature.value.slice(0, -1)}${aliasLastCharacter}`;
    expect(Buffer.from(aliasedSignatureValue, 'base64url')).toEqual(
      Buffer.from(manifest.signature.value, 'base64url'),
    );

    expect(() => verifier.verify(changedSignature)).toThrow(
      expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }),
    );
    expect(() => verifier.verify({
      ...manifest,
      schemaVersion: 3,
    } as unknown as DymodManifestWire)).toThrow();
    expect(() => verifier.verify({
      ...manifest,
      signature: { ...manifest.signature, algorithm: 'Ed448' },
    } as unknown as DymodManifestWire)).toThrow();
    expect(() => verifier.verify({
      ...manifest,
      signature: { ...manifest.signature, value: aliasedSignatureValue },
    } as DymodManifestWire)).toThrow();
  });

  it('cannot replay a signature under another domain or schema version', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const manifest = signer.sign(createSigningInput());
    const signature = Buffer.from(manifest.signature.value, 'base64url');
    const protectedValue = JSON.parse(Buffer.from(
      createDymodProtectedSignatureBytesV1(createSigningInput(), 'preview-v1'),
    ).toString('utf8')) as Record<string, unknown>;

    for (const changed of [
      { ...protectedValue, context: 'daoyuan.workshop.other-format' },
      { ...protectedValue, schemaVersion: 3 },
      { ...protectedValue, algorithm: 'Ed448' },
    ]) {
      expect(verifyEd25519(
        null,
        Buffer.from(requireCanonicalJson(changed), 'utf8'),
        key.publicKey,
        signature,
      )).toBe(false);
    }
  });

  it('supports active-key rotation and frozen-key retry through explicit signer injection', () => {
    const retained = createKey('preview-v1');
    const active = createKey('preview-v2');
    const registry = createRegistry({
      'preview-v1': retained.publicKey,
      'preview-v2': active.publicKey,
    });
    const verifier = createEd25519DymodManifestVerifier(registry);
    const input = createSigningInput();
    const newRelease = createEd25519DymodManifestSigner(active.signingKey).sign(input);
    const retriedRelease = createEd25519DymodManifestSigner(retained.signingKey).sign(input);

    expect(newRelease.signature.keyId).toBe('preview-v2');
    expect(retriedRelease.signature.keyId).toBe('preview-v1');
    expect(() => verifier.verify(newRelease)).not.toThrow();
    expect(() => verifier.verify(retriedRelease)).not.toThrow();
    expect(
      createEd25519DymodManifestSigner(retained.signingKey).sign(input),
    ).toEqual(retriedRelease);
  });

  it('does not trust a Preview signature in the Production key registry', () => {
    const preview = createKey('preview-v1');
    const production = createKey('production-v1');
    const previewManifest = createEd25519DymodManifestSigner(preview.signingKey)
      .sign(createSigningInput());
    const productionVerifier = createEd25519DymodManifestVerifier(Object.freeze({
      trustDomain: 'production',
      keyIds: Object.freeze(['production-v1']),
      getPublicKey(keyId: string): KeyObject | undefined {
        return keyId === 'production-v1' ? production.publicKey : undefined;
      },
    }));

    expect(() => productionVerifier.verify(previewManifest)).toThrow(
      expect.objectContaining({ code: 'DYMOD_SIGNING_KEY_UNKNOWN' }),
    );
  });

  it('rejects non-Ed25519 key injection', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2_048 });
    expect(() => createEd25519DymodManifestSigner({
      trustDomain: 'preview',
      keyId: 'preview-rsa',
      privateKey: rsa.privateKey,
    })).toThrow('Expected an Ed25519 private key');
  });
});
