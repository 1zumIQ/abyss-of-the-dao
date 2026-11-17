import { describe, expect, it } from 'vitest';
import {
  createPublicKey,
  generateKeyPairSync,
  verify as verifyEd25519,
  type KeyObject,
} from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  DYMOD_SIGNATURE_CONTEXT,
  type DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';
import { dymodManifestCodec } from '@daoyuan/domain/dymod/manifest-codec';

import {
  createDymodProtectedSignatureBytesV1,
  createEd25519DymodManifestSigner,
  createEd25519DymodManifestVerifier,
  type DymodActiveSigningKey,
  type DymodManifestSigningInputV2,
  type DymodManifestSigningInputV3,
  type DymodManifestSigningInputV4,
  type DymodTrustedPublicKeyRegistry,
} from './index';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

type ZodIssueLeaf = z.core.$ZodIssue & { path: PropertyKey[] };

/** Leaf issues of the ZodError `run` throws, with union branches flattened to absolute paths. */
function zodIssuesThrownBy(run: () => unknown): ZodIssueLeaf[] {
  try {
    run();
  } catch (error) {
    if (error instanceof z.ZodError) return flattenZodIssues(error.issues);
    throw error;
  }
  throw new Error('Expected a ZodError');
}

function flattenZodIssues(issues: readonly z.core.$ZodIssue[], base: readonly PropertyKey[] = []): ZodIssueLeaf[] {
  return issues.flatMap((issue) => {
    const path = [...base, ...issue.path];
    if (issue.code === 'invalid_union' && issue.errors.some((branch) => branch.length > 0)) {
      return issue.errors.flatMap((branch) => flattenZodIssues(branch, path));
    }
    return [{ ...issue, path }];
  });
}

const zodIssue = (path: readonly PropertyKey[], code: z.core.$ZodIssue['code'], fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ path, code, ...fields });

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

    // An own __proto__ key is a JSON member the schema refuses; the rest are not JSON at all.
    expect(zodIssuesThrownBy(() => signer.sign(ownPrototypeKey)))
      .toContainEqual(zodIssue(['payload', 'dependencies', '__proto__'], 'custom'));
    expect(zodIssuesThrownBy(() => createDymodProtectedSignatureBytesV1(ownPrototypeKey, 'preview-v1')))
      .toContainEqual(zodIssue(['payload', 'dependencies', '__proto__'], 'custom'));
    for (const input of [
      symbolData,
      nonEnumerableData,
      customArrayData,
      accessorData,
    ]) {
      expect(() => signer.sign(input)).toThrow(TypeError);
      expect(() => createDymodProtectedSignatureBytesV1(input, 'preview-v1')).toThrow(TypeError);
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

    expect(zodIssuesThrownBy(() => verifier.verify(hostile)))
      .toContainEqual(zodIssue(['payload', 'dependencies', '__proto__'], 'custom'));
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
    // A v4 manifest relabelled v3 carries members the v3 wire does not know.
    expect(zodIssuesThrownBy(() => verifier.verify({
      ...manifest,
      schemaVersion: 3,
    } as unknown as DymodManifestWire))).toContainEqual(zodIssue(['payload'], 'unrecognized_keys', { keys: ['openingPresets'] }));
    expect(zodIssuesThrownBy(() => verifier.verify({
      ...manifest,
      signature: { ...manifest.signature, algorithm: 'Ed448' },
    } as unknown as DymodManifestWire))).toContainEqual(zodIssue(['signature', 'algorithm'], 'invalid_value'));
    expect(zodIssuesThrownBy(() => verifier.verify({
      ...manifest,
      signature: { ...manifest.signature, value: aliasedSignatureValue },
    } as DymodManifestWire))).toContainEqual(zodIssue(['signature', 'value'], 'invalid_format'));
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
    })).toThrow(TypeError);
  });
});

/**
 * Literal signed manifests produced by the shipped writers (v1–v3), each naming
 * its image by its release-keyed V1 pathname. Never regenerate these: they
 * prove that the current verifier still reads the bytes those writers signed.
 */
const HISTORICAL_PUBLIC_KEY_SPKI = 'MCowBQYDK2VwAyEAebVWLo/mVPlAeLES6KmLp5AfhTrmlb7X4OORC60ElmQ=';
const HISTORICAL_SIGNED_MANIFESTS = {
  1: '{"payload":{"assets":{"asset_01890d57-02d8-7cc1-98a1-123456789ab1":{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","label":"Snow","path":"assets/snow.webp"}},"blobs":[{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","byteLength":128,"height":64,"mimeType":"image/webp","sha256":"1111111111111111111111111111111111111111111111111111111111111111","url":"https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.0.0/assets/1111111111111111111111111111111111111111111111111111111111111111.webp","width":64}],"conflicts":{},"dependencies":{"daoyuan.core":"^5.2.0"},"entries":{"entry_01890d57-02d8-7cc1-98a1-123456789abc":{"defaultEnabled":true,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","type":"worldbook"}},"files":[{"byteLength":12,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}],"ordering":{"regexOrder":[],"styleOrder":[],"worldbookOrder":["entry_01890d57-02d8-7cc1-98a1-123456789abc"]},"package":{"displayName":"Snow","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","type":"mod","version":"1.0.0"}},"schemaVersion":1,"signature":{"algorithm":"Ed25519","keyId":"preview-v1","value":"g-xMhmG_U0o7G7Mbg6ECwFoPO8LBMZfKIzwT5KQ-qxnOoC73JH19vIhaCQ13Pby8sZZzPB_g9ZiIqik4J7DUBQ"}}',
  2: '{"payload":{"assets":{"asset_01890d57-02d8-7cc1-98a1-123456789ab1":{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","label":"Snow","path":"assets/snow.webp"}},"blobs":[{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","byteLength":128,"height":64,"mimeType":"image/webp","sha256":"1111111111111111111111111111111111111111111111111111111111111111","url":"https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.0.0/assets/1111111111111111111111111111111111111111111111111111111111111111.webp","width":64}],"conflicts":{},"dependencies":{"daoyuan.core":"^5.2.0"},"entries":{"entry_01890d57-02d8-7cc1-98a1-123456789abc":{"defaultEnabled":true,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","type":"worldbook"}},"files":[{"byteLength":12,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}],"openingPresets":{},"ordering":{"openingPresetOrder":[],"regexOrder":[],"styleOrder":[],"worldbookOrder":["entry_01890d57-02d8-7cc1-98a1-123456789abc"]},"package":{"displayName":"Snow","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","type":"mod","version":"1.0.0"}},"schemaVersion":2,"signature":{"algorithm":"Ed25519","keyId":"preview-v1","value":"kol7woAEXCFnG5CuFm6YagbZeqBoi1gbNRdIBEpspp3Sgx3LZsWBqZ79T6giNzSCfzI_FQVtzI5UnwXQsHarAQ"}}',
  3: '{"payload":{"assets":{"asset_01890d57-02d8-7cc1-98a1-123456789ab1":{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","label":"Snow","path":"assets/snow.webp"}},"blobs":[{"blobId":"sha256:1111111111111111111111111111111111111111111111111111111111111111","byteLength":128,"height":64,"mimeType":"image/webp","sha256":"1111111111111111111111111111111111111111111111111111111111111111","url":"https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.0.0/assets/1111111111111111111111111111111111111111111111111111111111111111.webp","width":64}],"conflicts":{},"contentVersion":1,"dependencies":{"daoyuan.core":"^5.2.0"},"entries":{"entry_01890d57-02d8-7cc1-98a1-123456789abc":{"defaultEnabled":true,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","type":"worldbook"}},"files":[{"byteLength":12,"path":"worldbooks/entry_01890d57-02d8-7cc1-98a1-123456789abc.json","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}],"openingPresets":{},"ordering":{"openingPresetOrder":[],"regexOrder":[],"styleOrder":[],"worldbookOrder":["entry_01890d57-02d8-7cc1-98a1-123456789abc"]},"package":{"displayName":"Snow","id":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","name":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","type":"mod","version":"1.0.0"}},"schemaVersion":3,"signature":{"algorithm":"Ed25519","keyId":"preview-v1","value":"MEP8ELuvb4gaZyxr3IeOuLtbpLyf73G2PcEpHRBFa0tJ6qZ2Gz86ADnVkc9oca92iqhtF1o4OptFcFwXOIGGDQ"}}',
} as const;

function createCurrentSigningInput(): DymodManifestSigningInputV4 {
  const historical = createSigningInput();
  const sha256 = '1'.repeat(64);
  const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab1';
  return {
    schemaVersion: 4,
    payload: {
      ...historical.payload,
      contentVersion: 2,
      ordering: { ...historical.payload.ordering, scriptOrder: [] },
      assets: { [assetId]: { label: 'Snow', path: 'assets/snow.webp', blobId: `sha256:${sha256}` } },
      blobs: [{
        blobId: `sha256:${sha256}`,
        url: `https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/assets/${sha256}.webp`,
        sha256,
        mimeType: 'image/webp',
        width: 64,
        height: 64,
        byteLength: 128,
      }],
    },
  };
}

describe('.dymod Manifest v4 signatures', () => {
  it('signs and verifies a v4 manifest whose protected message carries schemaVersion 4', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry({ 'preview-v1': key.publicKey }));
    const input = createCurrentSigningInput();

    const manifest = signer.sign(input);
    expect(manifest.schemaVersion).toBe(4);
    expect(() => verifier.verify(manifest)).not.toThrow();
    expect(dymodManifestCodec.decodeCanonicalWireJson(requireCanonicalJson(manifest))).toEqual(manifest);
    expect(JSON.parse(Buffer.from(createDymodProtectedSignatureBytesV1(input, 'preview-v1')).toString('utf8')))
      .toMatchObject({ context: DYMOD_SIGNATURE_CONTEXT, schemaVersion: 4, keyId: 'preview-v1' });
  });

  it('never lets a signature move between v3 and v4 of the same payload', () => {
    const key = createKey('preview-v1');
    const signer = createEd25519DymodManifestSigner(key.signingKey);
    const verifier = createEd25519DymodManifestVerifier(createRegistry({ 'preview-v1': key.publicKey }));
    const current = createCurrentSigningInput();
    const historical: DymodManifestSigningInputV3 = { ...current, schemaVersion: 3 };

    const v4 = signer.sign(current);
    const v3 = signer.sign(historical);
    expect(v3.signature.value).not.toBe(v4.signature.value);
    expect(() => verifier.verify(v3)).not.toThrow();
    expect(() => verifier.verify({ ...v3, schemaVersion: 4 } as DymodManifestWire))
      .toThrow(expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }));
    expect(() => verifier.verify({ ...v4, schemaVersion: 3 } as DymodManifestWire))
      .toThrow(expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }));
    expect(zodIssuesThrownBy(() => verifier.verify({ ...v4, schemaVersion: 5 } as unknown as DymodManifestWire)))
      .toContainEqual(zodIssue(['schemaVersion'], 'invalid_value'));
  });

  it('still decodes and verifies literal shipped v1, v2 and v3 manifests unchanged', () => {
    const publicKey = createPublicKey({ key: Buffer.from(HISTORICAL_PUBLIC_KEY_SPKI, 'base64'), format: 'der', type: 'spki' });
    const verifier = createEd25519DymodManifestVerifier(createRegistry({ 'preview-v1': publicKey }));
    for (const [version, bytes] of Object.entries(HISTORICAL_SIGNED_MANIFESTS)) {
      const manifest = dymodManifestCodec.decodeCanonicalWireJson(bytes);
      expect(manifest.schemaVersion).toBe(Number(version));
      expect(requireCanonicalJson(manifest)).toBe(bytes);
      expect(() => verifier.verify(manifest)).not.toThrow();
    }
    // Relabelling the shipped v3 bytes as v4 claims another image layout; the signature refuses it.
    const v3 = dymodManifestCodec.decodeCanonicalWireJson(HISTORICAL_SIGNED_MANIFESTS[3]);
    expect(() => verifier.verify({ ...v3, schemaVersion: 4 } as DymodManifestWire))
      .toThrow(expect.objectContaining({ code: 'DYMOD_SIGNATURE_INVALID' }));
  });
});
