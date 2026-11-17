import { describe, expect, it } from 'vitest';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  DYMOD_SIGNATURE_CONTEXT,
  dymodManifestSchemaV1,
  dymodManifestPayloadSchemaV1,
  dymodManifestPayloadSourceSchemaV1,
  dymodProtectedSignatureSchemaV1,
  dymodManifestPayloadSourceDownlevelFromV4,
  dymodManifestWireSchemaV1V3,
} from './manifest-wire';
import {
  dymodSignatureValueSchema,
  type DymodManifestV1,
  type DymodManifestV3,
  type DymodManifestV4,
} from '@daoyuan/domain/mod-content/manifest';
import { dymodManifestCodec, migrateVerifiedDymodManifest } from './manifest-codec';

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function createManifest(): DymodManifestV1 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    schemaVersion: 1,
    payload: {
      package: {
        type: 'mod',
        id: `mod:${name}`,
        name,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId,
      },
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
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
      },
      files: [{
        path: `worldbooks/${entryId}.json`,
        sha256: 'b'.repeat(64),
        byteLength: 12,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519',
      keyId: 'workshop-v1',
      value: 'A'.repeat(86),
    },
  };
}

function createManifestV3(): DymodManifestV3 {
  const historical = createManifest();
  return { ...historical, schemaVersion: 3, payload: { ...historical.payload, contentVersion: 2, openingPresets: {}, ordering: { ...historical.payload.ordering, openingPresetOrder: [], scriptOrder: [] } } };
}

function createCurrentManifest(): DymodManifestV4 {
  return { ...createManifestV3(), schemaVersion: 4 };
}

const imageSha256 = 'c'.repeat(64);
const imageAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
function withPackageSharedImage<P extends DymodManifestV4['payload']>(payload: P): P {
  return {
    ...payload,
    assets: { [imageAssetId]: { label: 'Snow', path: 'assets/snow.webp', blobId: `sha256:${imageSha256}` } },
    blobs: [{
      blobId: `sha256:${imageSha256}`,
      url: `https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/assets/${imageSha256}.webp`,
      sha256: imageSha256,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      byteLength: 128,
    }],
  };
}

function protectedSignatureOf(manifest: DymodManifestV1) {
  return {
    context: DYMOD_SIGNATURE_CONTEXT,
    schemaVersion: manifest.schemaVersion,
    algorithm: manifest.signature.algorithm,
    keyId: manifest.signature.keyId,
    payload: manifest.payload,
  };
}

describe('dymod protected signature contract', () => {
  it('binds the domain, schema, algorithm, key, and complete payload', () => {
    const manifest = createManifest();
    expect(DYMOD_SIGNATURE_CONTEXT).toBe('daoyuan.workshop.dymod');
    const protectedValue = protectedSignatureOf(manifest);
    expect(dymodProtectedSignatureSchemaV1.parse(protectedValue)).toEqual(protectedValue);
  });

  it('keeps every protected field strict and visible to canonical encoding', () => {
    const protectedValue = protectedSignatureOf(createManifest());
    const original = requireCanonicalJson(protectedValue);

    expect(dymodProtectedSignatureSchemaV1.safeParse({
      ...protectedValue,
      context: 'another.protocol',
    }).success).toBe(false);
    expect(dymodProtectedSignatureSchemaV1.safeParse({
      ...protectedValue,
      unknown: true,
    }).success).toBe(false);
    expect(requireCanonicalJson({ ...protectedValue, keyId: 'workshop-v2' }))
      .not.toBe(original);
    expect(requireCanonicalJson({
      ...protectedValue,
      payload: {
        ...protectedValue.payload,
        package: { ...protectedValue.payload.package, displayName: 'Changed' },
      },
    })).not.toBe(original);
  });

  it('accepts only canonical 64-byte unpadded Base64URL signatures', () => {
    expect(dymodSignatureValueSchema.safeParse('A'.repeat(86)).success).toBe(true);
    expect(dymodSignatureValueSchema.safeParse(`${'A'.repeat(85)}B`).success).toBe(false);
    expect(dymodSignatureValueSchema.safeParse(`${'A'.repeat(86)}=`).success).toBe(false);
  });
});

describe('dymod manifest codec', () => {
  it('separates the strict build source from the generated file inventory', () => {
    const manifest = createManifest();
    const source = {
      package: manifest.payload.package,
      dependencies: manifest.payload.dependencies,
      conflicts: manifest.payload.conflicts,
      entries: manifest.payload.entries,
      ordering: manifest.payload.ordering,
      assets: manifest.payload.assets,
      blobs: manifest.payload.blobs,
    };

    expect(dymodManifestPayloadSourceSchemaV1.parse(source)).toEqual(source);
    expect(dymodManifestPayloadSchemaV1.parse(manifest.payload)).toEqual(manifest.payload);
    expect(dymodManifestPayloadSourceSchemaV1.safeParse(manifest.payload).success).toBe(false);
    expect(dymodManifestPayloadSchemaV1.safeParse(source).success).toBe(false);
  });

  it('round-trips only the current strict schema as RFC 8785 JSON', () => {
    const manifest = createCurrentManifest();
    const canonical = dymodManifestCodec.encodeCanonicalJson(manifest);

    expect(dymodManifestCodec.decodeCanonicalWireJson(canonical)).toEqual(manifest);
    expect(migrateVerifiedDymodManifest(
      dymodManifestCodec.decodeWireJson(canonical),
    )).toEqual(manifest);
    expect(canonical).toBe(requireCanonicalJson(manifest));
    expect(manifest.schemaVersion).toBe(dymodManifestCodec.schemaVersion);
  });

  it('still decodes shipped v3 bytes but encodes only the current version', () => {
    const historical = createManifestV3();
    const canonical = requireCanonicalJson(historical);
    expect(dymodManifestCodec.decodeCanonicalWireJson(canonical)).toEqual(historical);
    expect(dymodManifestWireSchemaV1V3.parse(historical)).toEqual(historical);
    expect(() => dymodManifestCodec.encodeCanonicalJson(historical as unknown as DymodManifestV4))
      .toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    // The shipped union stays frozen: it never admits v4.
    expect(dymodManifestWireSchemaV1V3.safeParse(createCurrentManifest()).success).toBe(false);
  });

  it('lowers a v4 payload source only when it publishes no image', () => {
    const { files: _files, ...source } = createCurrentManifest().payload;
    const [toV2, toV3] = dymodManifestPayloadSourceDownlevelFromV4;
    expect([toV2?.schemaVersion, toV3?.schemaVersion]).toEqual([2, 3]);
    expect(toV3?.lower(source)).toEqual(source);
    // v2 predates entry-content tags and scripts.
    const { contentVersion: _contentVersion, ordering: { scriptOrder: _scriptOrder, ...v2Ordering }, ...v2Source } = source;
    expect(toV2?.lower(source)).toEqual({ ...v2Source, ordering: v2Ordering });
    const imaged = withPackageSharedImage({ ...source, files: [] });
    const { files: _imagedFiles, ...imagedSource } = imaged;
    expect(toV2?.lower(imagedSource)).toBeUndefined();
    expect(toV3?.lower(imagedSource)).toBeUndefined();
  });

  it('rejects non-canonical bytes, unknown fields, and future versions', () => {
    const manifest = createManifest();
    expect(() => dymodManifestCodec.decodeCanonicalWireJson(
      JSON.stringify(manifest, null, 2),
    )).toThrow(zodIssue([], 'custom'));
    expect(dymodManifestSchemaV1.safeParse({ ...manifest, unknown: true }).success).toBe(false);
    expect(dymodManifestCodec.safeDecodeWire({
      ...manifest,
      schemaVersion: 5,
    }).success).toBe(false);
    // A v1 payload relabelled as the current version is not a v4 payload.
    expect(dymodManifestCodec.safeDecodeWire({
      ...manifest,
      schemaVersion: 4,
    }).success).toBe(false);
  });

  it('rejects prototype mutation keys instead of silently stripping signed data', () => {
    const manifest = createManifest();
    const nullPrototypeDependencies = Object.assign(
      Object.create(null) as Record<string, unknown>,
      { 'daoyuan.core': '^5.2.0' },
    );
    Object.defineProperty(nullPrototypeDependencies, '__proto__', {
      enumerable: true,
      value: '^1.0.0',
    });
    for (const dependencies of [
      JSON.parse('{"daoyuan.core":"^5.2.0","__proto__":"^1.0.0"}'),
      nullPrototypeDependencies,
    ]) {
      const untrusted = structuredClone(manifest) as unknown as {
        payload: { dependencies: Record<string, unknown> };
      };
      untrusted.payload.dependencies = dependencies as Record<string, unknown>;

      const result = dymodManifestCodec.safeDecodeWire(untrusted);
      expect(result.success).toBe(false);
      if (!result.success) {
        // Every manifest version branch refuses the own __proto__ member.
        expect(result.error.issues).toEqual([expect.objectContaining({
          code: 'invalid_union',
          errors: expect.arrayContaining([[
            expect.objectContaining({ path: ['payload', 'dependencies', '__proto__'], code: 'custom' }),
          ]]),
        })]);
      }
    }
  });

  it('rejects non-JSON object features without invoking accessors', () => {
    const manifest = createManifest();
    let getterCalled = false;
    const accessorManifest = structuredClone(manifest);
    Object.defineProperty(accessorManifest.payload, 'dependencies', {
      enumerable: true,
      get() {
        getterCalled = true;
        return manifest.payload.dependencies;
      },
    });
    expect(dymodManifestCodec.safeDecodeWire(accessorManifest).success).toBe(false);
    expect(getterCalled).toBe(false);

    const symbolManifest = structuredClone(manifest) as DymodManifestV1 & {
      [key: symbol]: boolean;
    };
    symbolManifest[Symbol('unsigned')] = true;
    expect(dymodManifestCodec.safeDecodeWire(symbolManifest).success).toBe(false);

    const customArrayManifest = structuredClone(manifest);
    Object.assign(customArrayManifest.payload.files, { unsigned: true });
    expect(dymodManifestCodec.safeDecodeWire(customArrayManifest).success).toBe(false);
  });

  it('rejects malformed JSON without a type assertion escape hatch', () => {
    const result = dymodManifestCodec.safeDecodeWireJson('{');
    expect(result.success).toBe(false);
  });
});
