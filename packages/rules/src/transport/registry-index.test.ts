import { describe, expect, it } from 'vitest';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { decodeRegistryIndex, decodeRegistryPackages } from './support';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

const bytes = (value: unknown) => new TextEncoder().encode(requireCanonicalJson(value));
const base = { cardManifests: [], packages: [] };
const openingDirectory = { pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`, sha256: 'a'.repeat(64), byteLength: 128 };

describe('Scripts Registry Index transport versions', () => {
  it('retains V1 without a directory', () => {
    expect(decodeRegistryIndex(bytes({ ...base, schemaVersion: 1 })).schemaVersion).toBe(1);
  });
  it.each([2, 3, 4, 5])('retains the V%s directory losslessly', schemaVersion => {
    const input = { ...base, schemaVersion, openingDirectory };
    expect(decodeRegistryIndex(bytes(input))).toEqual(input);
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion }))).toThrow();
  });
  it('rejects an added V1 directory and unknown future versions', () => {
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 1, openingDirectory }))).toThrow();
    expect(() => decodeRegistryIndex(bytes({ ...base, schemaVersion: 99, openingDirectory }))).toThrow();
  });
  it.each([4, 5])('binds V%s compact releases while excluding yanked and withdrawn history', (schemaVersion) => {
    const release = {
      version: '1.0.0',
      artifact: { sha256: 'b'.repeat(64), byteLength: 512 },
      releaseDocument: { sha256: 'c'.repeat(64), byteLength: 256 },
      ...(schemaVersion === 5 ? { counts: { scriptEntries: 1 } } : {}),
    };
    const input = {
      schemaVersion, cardManifests: [], openingDirectory,
      packages: [{
        packageId: 'dlc:compact',
        releases: [release, { ...release, version: '0.9.0', availability: 'yanked' }],
      }, {
        packageId: 'dlc:withdrawn', availability: 'withdrawn',
        releases: [{ version: '1.0.0', artifact: { sha256: 'd'.repeat(64) } }],
      }],
    };
    const wire = decodeRegistryIndex(bytes(input));
    expect(wire).toEqual(input);
    const packages = decodeRegistryPackages(wire);
    expect(packages[0].releases[0].membership).toEqual({
      release: {
        packageId: 'dlc:compact', version: release.version,
        artifact: { ...release.artifact, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
        releaseDocumentSha256: release.releaseDocument.sha256,
      },
      releaseDocument: { ...release.releaseDocument, mediaType: 'application/json' },
    });
    expect(packages[0].releases[1].membership).toBeNull();
    expect(packages[1].releases[0].membership).toBeNull();
    expect(() => decodeRegistryPackages(decodeRegistryIndex(bytes({ ...input, schemaVersion: 3 })))).toThrow();
  });
});
