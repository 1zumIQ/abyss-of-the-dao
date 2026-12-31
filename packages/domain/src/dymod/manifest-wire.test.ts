import { createDymodTestManifestV1 } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  dymodManifestSchemaV1,
  dymodManifestPayloadSchemaV1,
  dymodManifestPayloadSourceSchemaV1,
  dymodManifestPayloadSourceDownlevelFromV4,
  dymodManifestWireSchema,
  dymodManifestWireSchemaV1V3,
  parseDymodManifestSource,
} from './manifest-wire';
import {
  dymodSignatureValueSchema,
  type DymodManifestV3,
  type DymodManifestV4,
} from '@daoyuan/domain/mod-content/manifest';

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

function createManifestV3(): DymodManifestV3 {
  const historical = createDymodTestManifestV1();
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

describe('dymod manifest wire', () => {
  it('accepts only canonical 64-byte unpadded Base64URL signatures', () => {
    expect(dymodSignatureValueSchema.safeParse('A'.repeat(86)).success).toBe(true);
    expect(dymodSignatureValueSchema.safeParse(`${'A'.repeat(85)}B`).success).toBe(false);
    expect(dymodSignatureValueSchema.safeParse(`${'A'.repeat(86)}=`).success).toBe(false);
  });

  it('separates the strict build source from the generated file inventory', () => {
    const manifest = createDymodTestManifestV1();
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

  it('keeps a parsed source detached from its caller and bound to the selected version', () => {
    const { files: _files, ...source } = createDymodTestManifestV1().payload;
    const { manifestPayloadSource } = parseDymodManifestSource(1, source);
    const original = manifestPayloadSource.package.displayName;
    source.package.displayName = 'Changed';

    expect(manifestPayloadSource.package.displayName).toBe(original);
    expect(Reflect.set(manifestPayloadSource.package, 'displayName', 'Changed')).toBe(false);
    expect(() => parseDymodManifestSource(2, manifestPayloadSource))
      .toThrow(zodIssue(['openingPresets'], 'invalid_type'));
  });

  it('reads the current version and the shipped v3 with every member kept', () => {
    for (const manifest of [createCurrentManifest(), createManifestV3()]) {
      const canonical = canonicalizeJson(manifest);
      expect(canonicalizeJson(dymodManifestWireSchema.parse(JSON.parse(canonical)))).toBe(canonical);
    }
    const historical = createManifestV3();
    expect(dymodManifestWireSchemaV1V3.parse(historical)).toEqual(historical);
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

  it('rejects unknown fields and future versions', () => {
    const manifest = createDymodTestManifestV1();
    expect(dymodManifestSchemaV1.safeParse({ ...manifest, unknown: true }).success).toBe(false);
    expect(dymodManifestWireSchema.safeParse({
      ...manifest,
      schemaVersion: 5,
    }).success).toBe(false);
    // A v1 payload relabelled as the current version is not a v4 payload.
    expect(dymodManifestWireSchema.safeParse({
      ...manifest,
      schemaVersion: 4,
    }).success).toBe(false);
  });

  it('rejects prototype mutation keys instead of silently stripping signed data', () => {
    const manifest = createDymodTestManifestV1();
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

      expect(() => dymodManifestWireSchema.parse(untrusted))
        .toThrow(zodIssue(['payload', 'dependencies', '__proto__'], 'custom'));
    }
  });
});
