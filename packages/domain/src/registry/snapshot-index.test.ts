import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  decodeRegistryIndexWire,
  encodeRegistryIndexWire,
  identifyRegistryIndex,
  registryIndexWireSchemaV3,
  registryIndexWireSchemaV4,
} from './snapshot-index';
import { verifyRegistryIndexCanonicalBytes } from './snapshot-verification';

// Frozen V3 shape: never construct historical bytes with the current writer.
const frozenIndexV3 = {
  schemaVersion: 3,
  cardManifests: [],
  openingDirectory: {
    pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`,
    sha256: 'a'.repeat(64), byteLength: 128,
  },
  packages: [{
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.reader',
    type: 'mod', availability: 'available',
    publisher: {
      publisherId: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      currentDisplayName: 'Reader fixture', currentAvatarUrl: null,
    },
    releases: [{
      version: '1.0.0', availability: 'available', displayName: 'Reader fixture',
      summary: 'Frozen release', tags: [], publishedAt: '2026-09-13T00:00:00.000Z',
      counts: { dependencies: 1, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 0, styles: 0, assets: 1, openingPresets: 0 },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' }, conflicts: {},
      artifact: { sha256: 'b'.repeat(64), byteLength: 512, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      releaseDocument: {
        pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/release-document.json',
        sha256: 'c'.repeat(64), byteLength: 256, mediaType: 'application/json',
      },
      thumbnail: {
        pathname: `packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/assets/${'d'.repeat(64)}.webp`,
        sha256: 'd'.repeat(64), byteLength: 128, mediaType: 'image/webp',
        width: 32, height: 32, blurDataURL: 'data:image/webp;base64,AAAA',
      },
    }],
  }, {
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.withdrawn',
    availability: 'withdrawn',
    releases: [{
      version: '1.0.0', artifact: { sha256: 'e'.repeat(64) },
      dependencies: {}, conflicts: { 'daoyuan.core': '<5.0.0' },
    }],
  }],
};

describe('Registry Index compact wire', () => {
  it('retains frozen V3 identity and reconstructs its full catalog from the compact wire', async () => {
    const historical = await identifyRegistryIndex(frozenIndexV3);
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const compact = encodeRegistryIndexWire(index);
    const current = await identifyRegistryIndex(compact);
    const verified = await verifyRegistryIndexCanonicalBytes(current.bytes, current);

    expect(verified.sourceSchemaVersion).toBe(4);
    expect(verified.current).toEqual(index);
    expect(current.byteLength).toBeLessThan(historical.byteLength);
    expect(historical.canonicalJson).toBe(requireCanonicalJson(frozenIndexV3));
    expect(registryIndexWireSchemaV3.safeParse(compact).success).toBe(false);
  });

  it('writes V5 only when a release counts scripts, keeping scriptless bytes readable as V4', () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const scriptless = encodeRegistryIndexWire(index);
    expect(scriptless.schemaVersion).toBe(4);
    // Scripts runtimes released before script support read the frozen V4 shape.
    expect(registryIndexWireSchemaV4.safeParse(scriptless).success).toBe(true);

    const pkg = index.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available fixture');
    pkg.releases[0].counts.scriptEntries = 2;
    const scripted = encodeRegistryIndexWire(index);
    expect(scripted.schemaVersion).toBe(5);
    expect(JSON.stringify(scripted)).toContain('"scriptEntries":2');
    expect(registryIndexWireSchemaV4.safeParse({ ...scripted, schemaVersion: 4 }).success).toBe(false);
    expect(decodeRegistryIndexWire(scripted)).toEqual(index);
  });

  it('preserves yanked and pure opening releases without inventing runtime dependencies', () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const pkg = index.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available fixture');
    const release = pkg.releases[0];
    release.availability = 'yanked';
    release.dependencies = {};
    release.counts = { dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, scriptEntries: 0, styles: 0, assets: 0, openingPresets: 1 };
    release.thumbnail = null;
    expect(decodeRegistryIndexWire(encodeRegistryIndexWire(index))).toEqual(index);
  });

  it('rejects invalid compact catalog facts and unknown future versions', () => {
    const compact = encodeRegistryIndexWire(decodeRegistryIndexWire(frozenIndexV3));
    expect(() => decodeRegistryIndexWire({ ...compact, schemaVersion: 99 })).toThrow();
    const pkg = compact.packages[0];
    if (pkg.availability === 'withdrawn') throw new Error('Expected available fixture');
    expect(() => decodeRegistryIndexWire({ ...compact, packages: [{ ...pkg, packageRecordId: '../escape' }] })).toThrow();
    expect(() => decodeRegistryIndexWire({ ...compact, packages: [{ ...pkg, releases: [{ ...pkg.releases[0], counts: {} }] }] })).toThrow();
    expect(() => decodeRegistryIndexWire({ ...compact, unexpected: true })).toThrow();
  });
});
