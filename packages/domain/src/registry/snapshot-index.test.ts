import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  decodeRegistryIndexWire,
  encodeRegistryIndexWireAt,
  encodeVerifiedRegistryIndex,
  identifyRegistryIndex,
  isRegistryReleaseContentSupported,
  registryAvailablePackageSchemaV5,
  registryAvailablePackageSchemaV6,
  registryIndexWireSchemaV3,
  type RegistryAvailablePackageReleaseV6,
  registryIndexWireSchemaV4,
  registryIndexWireSchemaV5,
} from './snapshot-index';
import { verifyRegistryIndexCanonicalBytes } from './snapshot-verification';
import { cardManifestCodec, cardManifestDataSchemaV2, type CardManifestData } from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';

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

// Frozen V3 shape with a yanked opening-only release and omitted zero counts.
const scriptlessFrozenIndexV3 = {
  schemaVersion: 3,
  cardManifests: [],
  openingDirectory: frozenIndexV3.openingDirectory,
  packages: [{
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.reader',
    type: 'mod', availability: 'available',
    publisher: {
      publisherId: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      currentDisplayName: 'Reader fixture', currentAvatarUrl: null,
    },
    releases: [{
      version: '1.1.0', availability: 'yanked', displayName: 'Reader fixture',
      summary: 'Opening-only release', tags: ['story'], publishedAt: '2026-09-14T00:00:00.000Z',
      counts: { dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0, openingPresets: 2 },
      dependencies: {}, conflicts: {},
      artifact: { sha256: 'f'.repeat(64), byteLength: 256, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      releaseDocument: {
        pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.1.0/release-document.json',
        sha256: '1'.repeat(64), byteLength: 200, mediaType: 'application/json',
      },
      thumbnail: null,
    }, {
      version: '1.0.0', availability: 'available', displayName: 'Reader fixture',
      summary: 'Frozen release', tags: [], publishedAt: '2026-09-13T00:00:00.000Z',
      counts: { dependencies: 1, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 2, styles: 0, assets: 1, openingPresets: 0 },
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
  }, frozenIndexV3.packages[1]],
};

const cardV1 = V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data;
const nativeCardFixture: CardManifestData = {
  coreVersion: cardV1.coreVersion, source: cardV1.source,
  entries: cardV1.entries.flatMap((entry) => (entry.provenance === 'source-backed' ? [entry] : [])),
  entryGroups: [{ id: 'daoyuan.worldbook.core.mvu', displayName: 'MVU', description: '', memberEntryIds: ['daoyuan.worldbook.mvu_update'] }],
};

describe('Registry Index compact wire', () => {
  it('rejects a current Index whose card manifest is invalid only once expanded', () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const wire = encodeRegistryIndexWireAt(6, {
      ...index,
      cardManifests: [cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE).data],
    });
    expect(decodeRegistryIndexWire(wire).cardManifests).toHaveLength(1);
    const [manifest] = wire.cardManifests;
    if (!manifest || !('components' in manifest)) throw new Error('Expected a card manifest');
    // Each compact component is well formed; only the expanded manifest has a duplicate ID.
    const duplicated = { ...manifest, components: [...manifest.components, manifest.components[1]!] };

    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...wire, cardManifests: [duplicated] })))
      .toContainEqual(zodIssue(['cardManifests', 0, 'components', manifest.components.length, 'id'], 'custom'));
  });

  it('rejects a V4 Index, whose card schema checks no expanded card, by the expanded manifest', () => {
    const index = {
      ...decodeRegistryIndexWire(frozenIndexV3),
      cardManifests: [cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE).data],
    };
    const wire = encodeRegistryIndexWireAt(4, index);
    const [manifest] = wire.cardManifests;
    if (!manifest || !('components' in manifest)) throw new Error('Expected a card manifest');
    const invalid = { ...wire, cardManifests: [{ ...manifest, components: [...manifest.components, manifest.components[1]!] }] };

    expect(registryIndexWireSchemaV4.safeParse(wire).success).toBe(true);
    expect(registryIndexWireSchemaV4.safeParse(invalid).success).toBe(false);
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire(invalid)))
      .toContainEqual(zodIssue([0, 'components', manifest.components.length, 'id'], 'custom'));
  });

  it('retains frozen V3 identity and reconstructs its full catalog from the compact wire', async () => {
    const historical = await identifyRegistryIndex(frozenIndexV3);
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const compact = encodeRegistryIndexWireAt(4, index);
    const current = await identifyRegistryIndex(compact);
    const verified = await verifyRegistryIndexCanonicalBytes(current.bytes, current);

    expect(verified.sourceSchemaVersion).toBe(4);
    expect(verified.current).toEqual(index);
    expect(current.byteLength).toBeLessThan(historical.byteLength);
    expect(historical.canonicalJson).toBe(canonicalizeJson(frozenIndexV3));
    expect(registryIndexWireSchemaV3.safeParse(compact).success).toBe(false);
  });

  it('emits down-level V4 unless a release is a later entry-content version, which only V5 represents', async () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const scriptless = encodeRegistryIndexWireAt(4, index);
    expect((await encodeVerifiedRegistryIndex(index)).sourceSchemaVersion).toBe(4);
    // Scripts runtimes released before script support read the frozen V4 shape.
    expect(registryIndexWireSchemaV4.safeParse(scriptless).success).toBe(true);
    expect(encodeRegistryIndexWireAt(5, index)).toEqual({ ...scriptless, schemaVersion: 5 });
    expect(encodeRegistryIndexWireAt(6, index)).toEqual({ ...scriptless, schemaVersion: 6 });

    const pkg = index.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available fixture');
    pkg.releases[0].contentVersion = 2;
    pkg.releases[0].counts.scriptEntries = 2;
    const scripted = encodeRegistryIndexWireAt(5, index);
    expect((await encodeVerifiedRegistryIndex(index)).sourceSchemaVersion).toBe(5);
    expect(JSON.stringify(scripted)).toContain('"contentVersion":2');
    expect(JSON.stringify(scripted)).toContain('"scriptEntries":2');
    expect(registryIndexWireSchemaV4.safeParse({ ...scripted, schemaVersion: 4 }).success).toBe(false);
    expect(decodeRegistryIndexWire(scripted)).toEqual(index);
    expect(() => encodeRegistryIndexWireAt(4, index)).toThrow(TypeError);
    // A release-keyed thumbnail keeps the script-bearing Index at V5.
    expect(registryIndexWireSchemaV5.safeParse(scripted).success).toBe(true);
  });

  it('emits V6 only for a package-shared thumbnail, which earlier versions cannot represent', async () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const pkg = index.packages[0];
    if (pkg.availability !== 'available' || pkg.releases[0].thumbnail === null) throw new Error('Expected available fixture');
    const sharedPathname = `packages/018f0000-0000-7000-8000-000000000002/assets/${'d'.repeat(64)}.webp`;
    pkg.releases[0].thumbnail = { ...pkg.releases[0].thumbnail, pathname: sharedPathname };

    const wire = encodeRegistryIndexWireAt(6, index);
    expect((await encodeVerifiedRegistryIndex(index)).sourceSchemaVersion).toBe(6);
    expect(JSON.stringify(wire)).toContain('"pathnameVersion":2');
    expect(JSON.stringify(wire)).not.toContain(sharedPathname);
    expect(decodeRegistryIndexWire(wire)).toEqual(index);
    const identity = await identifyRegistryIndex(wire);
    const verified = await verifyRegistryIndexCanonicalBytes(identity.bytes, identity);
    expect(verified.sourceSchemaVersion).toBe(6);
    expect(verified.current).toEqual(index);

    expect(() => encodeRegistryIndexWireAt(5, index)).toThrow(TypeError);
    expect(() => encodeRegistryIndexWireAt(4, index)).toThrow(TypeError);
    // Shipped strict V4/V5 readers reject the package-shared marker.
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...wire, schemaVersion: 5 }))).toContainEqual(zodIssue(['packages', 0, 'releases', 0, 'thumbnail'], 'unrecognized_keys', { keys: ['pathnameVersion'] }));
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...wire, schemaVersion: 4 }))).toContainEqual(zodIssue(['packages', 0, 'releases', 0, 'thumbnail'], 'unrecognized_keys', { keys: ['pathnameVersion'] }));
    expect(registryAvailablePackageSchemaV5.safeParse(pkg).success).toBe(false);
  });

  it.each([
    { expected: 4, change: () => undefined },
    { expected: 5, change: (release: RegistryAvailablePackageReleaseV6) => { release.contentVersion = 2; release.counts.scriptEntries = 2; } },
    {
      expected: 6,
      change: (release: RegistryAvailablePackageReleaseV6) => {
        release.thumbnail = { ...release.thumbnail!, pathname: `packages/018f0000-0000-7000-8000-000000000002/assets/${'d'.repeat(64)}.webp` };
      },
    },
    { expected: 7, change: () => undefined, nativeCard: true },
  ])('writes v$expected exactly as the exhaustive down-level search, authenticating each candidate once', async ({ expected, change, nativeCard }) => {
    const decoded = decodeRegistryIndexWire(frozenIndexV3);
    const pkg = decoded.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available fixture');
    change(pkg.releases[0]);
    const index = nativeCard
      ? { ...decoded, cardManifests: [cardManifestDataSchemaV2.parse(nativeCardFixture)] }
      : decoded;
    // Every registered version in turn, each with its own full exactness check.
    const exhaustive = ([4, 5, 6] as const).flatMap((version) => {
      try {
        return [encodeRegistryIndexWireAt(version, index)];
      } catch {
        return [];
      }
    })[0] ?? encodeRegistryIndexWireAt(7, index);

    const verified = await encodeVerifiedRegistryIndex(index);

    expect(exhaustive.schemaVersion).toBe(expected);
    expect(verified.sourceSchemaVersion).toBe(expected);
    expect(verified.identity.canonicalJson).toBe(canonicalizeJson(exhaustive));
    expect(verified.current).toEqual(decodeRegistryIndexWire(exhaustive));
  });

  it('lowers the packages once when the newest card is native, which v4 to v6 cannot hold', async () => {
    const { packages, ...decoded } = decodeRegistryIndexWire(frozenIndexV3);
    let lowered = 0;
    const index = {
      ...decoded,
      cardManifests: [cardManifestDataSchemaV2.parse(nativeCardFixture)],
      get packages() {
        lowered += 1;
        return packages;
      },
    };

    expect((await encodeVerifiedRegistryIndex(index)).sourceSchemaVersion).toBe(7);
    expect(lowered).toBe(1);
  });

  it('reads a native or compact V7 card with its own schema and reports that schema\'s issues', () => {
    const cards = [nativeCardFixture, cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE).data] as const;
    for (const card of cards) {
      const wire = encodeRegistryIndexWireAt(7, { ...decodeRegistryIndexWire(frozenIndexV3), cardManifests: [card] });
      expect(decodeRegistryIndexWire(wire).cardManifests).toEqual([card]);
      expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...wire, cardManifests: [{ ...wire.cardManifests[0], unexpected: true }] })))
        .toContainEqual(zodIssue(['cardManifests', 0], 'unrecognized_keys', { keys: ['unexpected'] }));
    }
  });

  it('rejects an Index the current version cannot represent', async () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    await expect(encodeVerifiedRegistryIndex({ ...index, openingDirectory: null })).rejects.toThrow(TypeError);
  });

  it('binds a package-shared thumbnail to its own package and content', () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const pkg = index.packages[0];
    if (pkg.availability !== 'available' || pkg.releases[0].thumbnail === null) throw new Error('Expected available fixture');
    const thumbnail = pkg.releases[0].thumbnail;
    const withThumbnail = (pathname: string, sha256 = thumbnail.sha256) => ({
      ...pkg,
      releases: [{ ...pkg.releases[0], thumbnail: { ...thumbnail, pathname, sha256 } }],
    });

    expect(registryAvailablePackageSchemaV6.safeParse(
      withThumbnail(`packages/018f0000-0000-7000-8000-000000000002/assets/${'d'.repeat(64)}.webp`),
    ).success).toBe(true);
    expect(registryAvailablePackageSchemaV6.safeParse(withThumbnail(thumbnail.pathname)).success).toBe(true);
    expect(registryAvailablePackageSchemaV6.safeParse(
      withThumbnail(`packages/018f0000-0000-7000-8000-000000000005/assets/${'d'.repeat(64)}.webp`),
    ).success).toBe(false);
    expect(registryAvailablePackageSchemaV6.safeParse(
      withThumbnail(`packages/018f0000-0000-7000-8000-000000000002/assets/${'9'.repeat(64)}.webp`),
    ).success).toBe(false);
    expect(registryAvailablePackageSchemaV6.safeParse(
      withThumbnail(`packages/018f0000-0000-7000-8000-000000000002/releases/2.0.0/assets/${'d'.repeat(64)}.webp`),
    ).success).toBe(false);
  });

  it('isolates a release of an unknown entry-content version and checks known tags', async () => {
    const index = decodeRegistryIndexWire(frozenIndexV3);
    const pkg = index.packages[0];
    if (pkg.availability !== 'available') throw new Error('Expected available fixture');
    pkg.releases[0].contentVersion = 9;
    pkg.releases[0].counts = { ...pkg.releases[0].counts, widgetEntries: 1 };
    const wire = encodeRegistryIndexWireAt(5, index);
    expect((await encodeVerifiedRegistryIndex(index)).sourceSchemaVersion).toBe(5);
    const decoded = decodeRegistryIndexWire(wire);
    const [future, ...rest] = decoded.packages[0]!.availability === 'available' ? decoded.packages[0]!.releases : [];
    expect(future).toMatchObject({ contentVersion: 9, counts: { widgetEntries: 1 } });
    expect(isRegistryReleaseContentSupported(future!)).toBe(false);
    expect(rest.every(isRegistryReleaseContentSupported)).toBe(true);

    const compact = JSON.parse(JSON.stringify(wire)) as { packages: { releases: { contentVersion?: number; counts: Record<string, number> }[] }[] };
    compact.packages[0]!.releases[0]!.contentVersion = 1;
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire(compact))).toContainEqual(zodIssue(['packages', 0, 'releases', 0, 'counts', 'widgetEntries'], 'custom'));
    compact.packages[0]!.releases[0]!.contentVersion = undefined;
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire(JSON.parse(JSON.stringify(compact)))))
      .toContainEqual(zodIssue(['packages', 0, 'releases', 0, 'counts', 'widgetEntries'], 'custom'));
    delete compact.packages[0]!.releases[0]!.counts.widgetEntries;
    compact.packages[0]!.releases[0]!.counts.scriptEntries = 1;
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire(JSON.parse(JSON.stringify(compact)))))
      .toContainEqual(zodIssue(['packages', 0, 'releases', 0, 'counts', 'scriptEntries'], 'custom'));
  });

  it('writes the exact bytes of the shipped V4 writer for a scriptless Index', async () => {
    // Golden canonical bytes from the shipped compact V4 writer at bd3063dbe, before Index V5.
    const shippedV4 = '{"cardManifests":[],"openingDirectory":{"byteLength":128,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"packages":[{"packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.reader","packageRecordId":"018f0000-0000-7000-8000-000000000002","publisher":{"currentDisplayName":"Reader fixture"},"releases":[{"artifact":{"byteLength":256,"sha256":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"},"availability":"yanked","counts":{"openingPresets":2},"displayName":"Reader fixture","publishedAt":"2026-09-14T00:00:00.000Z","releaseDocument":{"byteLength":200,"sha256":"1111111111111111111111111111111111111111111111111111111111111111"},"summary":"Opening-only release","tags":["story"],"version":"1.1.0"},{"artifact":{"byteLength":512,"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},"counts":{"assets":1,"regexEntries":2,"worldbookEntries":1},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"displayName":"Reader fixture","publishedAt":"2026-09-13T00:00:00.000Z","releaseDocument":{"byteLength":256,"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"summary":"Frozen release","thumbnail":{"blurDataURL":"data:image/webp;base64,AAAA","byteLength":128,"height":32,"sha256":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","width":32},"version":"1.0.0"}]},{"availability":"withdrawn","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.withdrawn","releases":[{"artifact":{"sha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"},"conflicts":{"daoyuan.core":"<5.0.0"},"version":"1.0.0"}]}],"schemaVersion":4}';
    const index = decodeRegistryIndexWire(scriptlessFrozenIndexV3);
    expect((await encodeVerifiedRegistryIndex(index)).identity.canonicalJson).toBe(shippedV4);
    expect(canonicalizeJson(encodeRegistryIndexWireAt(4, index))).toBe(shippedV4);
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
    expect(decodeRegistryIndexWire(encodeRegistryIndexWireAt(5, index))).toEqual(index);
  });

  it('enforces the expanded opening preset cap on authenticated compact counts', async () => {
    const wire = encodeRegistryIndexWireAt(5, decodeRegistryIndexWire(frozenIndexV3));
    const pkg = wire.packages[0];
    if (pkg.availability === 'withdrawn') throw new Error('Expected available fixture');
    const release = pkg.releases[0];
    const invalid = { ...wire, packages: [{ ...pkg, releases: [{ ...release, counts: { openingPresets: Number.MAX_SAFE_INTEGER } }] }] };
    const bytes = new TextEncoder().encode(canonicalizeJson(invalid));
    await expect(verifyRegistryIndexCanonicalBytes(bytes)).rejects.toBeInstanceOf(z.ZodError);
  });

  it('rejects invalid compact catalog facts and unknown future versions', () => {
    const compact = encodeRegistryIndexWireAt(4, decodeRegistryIndexWire(frozenIndexV3));
    expect(() => decodeRegistryIndexWire({ ...compact, schemaVersion: 99 }))
      .toThrow(expect.objectContaining({ code: 'REGISTRY_WIRE_SCHEMA_VERSION_UNSUPPORTED', schemaVersion: 99 }));
    const pkg = compact.packages[0];
    if (pkg.availability === 'withdrawn') throw new Error('Expected available fixture');
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...compact, packages: [{ ...pkg, packageRecordId: '../escape' }] }))).toContainEqual(zodIssue(['packages', 0, 'packageRecordId'], 'invalid_format'));
    expect(() => decodeRegistryIndexWire({
      ...compact, packages: [{ ...pkg, releases: [{ ...pkg.releases[0], counts: {} }] }],
    })).toThrow(z.ZodError);
    expect(zodIssuesThrownBy(() => decodeRegistryIndexWire({ ...compact, unexpected: true }))).toContainEqual(zodIssue([], 'unrecognized_keys', { keys: ['unexpected'] }));
  });
});
