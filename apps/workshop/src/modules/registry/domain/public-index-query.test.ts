import { loadPublishedCardManifest } from '@daoyuan/catalog-data/workshop-card-manifests';
import { describe, expect, it } from 'vitest';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  createPublicIndexQuery,
} from './public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
} from './contracts';
import {
  decodeRegistryIndexWire,
} from './snapshot-index';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const featuredPackageId = 'dlc:daoyuan.featured';
const allYankedPackageId = `mod:${publisherId}.all_yanked`;
const withdrawnPackageId = 'dlc:daoyuan.withdrawn';

const sha = (character: string) => character.repeat(64);
const recordId = (ordinal: number) => (
  `018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

function release(
  packageRecordId: string,
  version: string,
  input: Readonly<{
    availability?: 'available' | 'yanked';
    publishedAt?: string;
    dependencyCount?: number;
  }> = {},
) {
  const availability = input.availability ?? 'available';
  const dependencyCount = input.dependencyCount ?? 1;
  const dependencies = Object.fromEntries([
    ['daoyuan.core', '>=5.2.0 <6.0.0'],
    ...Array.from({ length: dependencyCount - 1 }, (_, index) => [
      `dlc:daoyuan.dependency_${String(index).padStart(2, '0')}`,
      '^1.0.0',
    ]),
  ]);
  const common = {
    version,
    availability,
    displayName: `Release ${version}`,
    summary: `Summary ${version}`,
    publishedAt: input.publishedAt ?? '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: dependencyCount,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies,
    conflicts: {},
    artifact: {
      sha256: sha('a'),
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    releaseDocument: {
      pathname: `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: sha('b'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
  } as const;
  return availability === 'available'
    ? {
        ...common,
        artifact: {
          ...common.artifact,
          pathname: `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
        },
      }
    : common;
}

function indexFixture() {
  const directoryPackages = Array.from({ length: 31 }, (_, index) => {
    const packageId = index === 0
      ? featuredPackageId
      : `dlc:daoyuan.package_${String(index).padStart(2, '0')}`;
    const packageRecordId = recordId(index + 1);
    const releases = index === 0
      ? [
          release(packageRecordId, '5.0.0', { availability: 'yanked' }),
          release(packageRecordId, '4.0.0', {
            publishedAt: '2026-07-21T00:00:00.000000Z',
            dependencyCount: 51,
          }),
          release(packageRecordId, '3.0.0', { availability: 'yanked' }),
          release(packageRecordId, '2.0.0'),
          release(packageRecordId, '1.0.0'),
          release(packageRecordId, '0.9.0'),
        ]
      : [release(packageRecordId, '1.0.0', {
          publishedAt: `2026-07-${String(20 - Math.floor(index / 24)).padStart(2, '0')}`
            + `T${String(index % 24).padStart(2, '0')}:00:00.000000Z`,
        })];
    return {
      packageId,
      type: 'dlc' as const,
      availability: 'available' as const,
      publisher: null,
      releases,
    };
  });
  return decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: [
      ...directoryPackages,
      {
        packageId: allYankedPackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId,
          currentDisplayName: 'Historical Publisher',
          currentAvatarUrl: null,
        },
        releases: [release(recordId(40), '1.0.0', { availability: 'yanked' })],
      },
      {
        packageId: withdrawnPackageId,
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('c') },
          dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
          conflicts: {},
        }],
      },
    ].sort((left, right) => left.packageId < right.packageId ? -1 : 1),
  });
}

const directoryQuery = (cursor: string | null = null) => packageListQueryCodec.encode({
  query: null,
  type: 'all',
  cursor,
  limit: 100,
});

function collectKeys(input: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(input)) {
    input.forEach((value) => collectKeys(value, keys));
    return keys;
  }
  if (typeof input !== 'object' || input === null) return keys;
  Object.entries(input).forEach(([key, value]) => {
    keys.add(key);
    collectKeys(value, keys);
  });
  return keys;
}

describe('consumer Registry Index projections', () => {
  it('bounds directory pages and exposes only the latest three available exact versions', async () => {
    const query = createPublicIndexQuery(indexFixture());
    const first = await query.getConsumerDirectoryPage(directoryQuery());

    expect(first.items).toHaveLength(30);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.items[0]).toMatchObject({
      packageId: featuredPackageId,
      latestRelease: { version: '4.0.0' },
      recentAvailableVersions: ['4.0.0', '2.0.0', '1.0.0'],
    });
    expect(first.items.map(({ packageId }) => packageId)).not.toContain(
      allYankedPackageId,
    );
    expect(first.items.map(({ packageId }) => packageId)).not.toContain(
      withdrawnPackageId,
    );

    const second = await query.getConsumerDirectoryPage(directoryQuery(first.nextCursor));
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('keeps all-yanked packages exact-addressable while omitting install locators', async () => {
    const query = createPublicIndexQuery(indexFixture());
    const packagePage = query.getConsumerPackagePage(allYankedPackageId);
    const exactPage = query.getConsumerExactReleasePage(allYankedPackageId, '1.0.0');
    const publisherPage = await query.getConsumerPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({
        query: null,
        cursor: null,
        limit: 30,
      }),
    );

    expect(packagePage.detail.latestRelease).toBeNull();
    expect(exactPage.release.availability).toBe('yanked');
    expect('pathname' in exactPage.release.artifact).toBe(false);
    expect('downloadUrl' in exactPage.release.artifact).toBe(false);
    expect(publisherPage.packages).toEqual({ items: [], nextCursor: null });
  });

  it('keeps packages with withdrawn dependencies public without breaking target search', async () => {
    const base = indexFixture();
    const blockedPackageId = 'dlc:daoyuan.blocked_by_withdrawn';
    const blockedRecordId = recordId(50);
    const blockedRelease = release(blockedRecordId, '1.0.0');
    const index = decodeRegistryIndexWire({
      ...base,
      cardManifests: [await loadPublishedCardManifest('5.2.0')],
      packages: [
        ...base.packages,
        {
          packageId: blockedPackageId,
          type: 'dlc',
          availability: 'available',
          publisher: null,
          releases: [{
            ...blockedRelease,
            artifact: {
              sha256: blockedRelease.artifact.sha256,
              byteLength: blockedRelease.artifact.byteLength,
              mediaType: blockedRelease.artifact.mediaType,
            },
            counts: {
              ...blockedRelease.counts,
              dependencies: 1,
            },
            dependencies: { [withdrawnPackageId]: '^1.0.0' },
          }],
        },
      ].sort((left, right) => left.packageId < right.packageId ? -1 : 1),
    });
    const query = createPublicIndexQuery(index);

    const directory = await query.listPackages(directoryQuery());
    expect(directory.items.map(({ packageId }) => packageId)).toContain(
      blockedPackageId,
    );

    const targets = await query.listTargets(registryTargetsQueryCodec.encode({
      query: 'daoyuan',
      cursor: null,
      limit: 20,
    }));
    expect(targets.targets.length).toBeGreaterThan(0);
    expect(targets.targets.map(({ targetId }) => targetId)).not.toContain(
      blockedPackageId,
    );
  });

  it('uses independent current-only codecs and rejects unknown future versions', async () => {
    const query = createPublicIndexQuery(indexFixture());
    const directory = await query.getConsumerDirectoryPage(directoryQuery());
    const packagePage = query.getConsumerPackagePage(featuredPackageId);
    const exactPage = query.getConsumerExactReleasePage(featuredPackageId, '4.0.0');
    const publisherPage = await query.getConsumerPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({
        query: null,
        cursor: null,
        limit: 30,
      }),
    );
    const fixtures = [
      [
        consumerDirectoryPageCodec,
        directory,
        consumerDirectoryPageCodec.encode(directory),
      ],
      [
        consumerPackagePageCodec,
        packagePage,
        consumerPackagePageCodec.encode(packagePage),
      ],
      [
        consumerExactReleasePageCodec,
        exactPage,
        consumerExactReleasePageCodec.encode(exactPage),
      ],
      [
        consumerPublisherPageCodec,
        publisherPage,
        consumerPublisherPageCodec.encode(publisherPage),
      ],
    ] as const;

    for (const [codec, data, encoded] of fixtures) {
      expect(encoded.schemaVersion).toBe(1);
      expect(codec.decode(encoded).data).toEqual(data);
      expect(() => codec.decode({ schemaVersion: 2, data })).toThrow();
      const keys = collectKeys(encoded);
      for (const sensitiveKey of [
        'releaseDocument',
        'pathname',
        'downloadUrl',
        'signingKeyId',
        'provider',
        'completeArtifactUrl',
      ]) {
        expect(keys).not.toContain(sensitiveKey);
      }
    }

    expect(exactPage.release.relations).toMatchObject({
      totalCount: 51,
      truncated: true,
    });
    expect(
      exactPage.release.relations.dependencies.length
      + exactPage.release.relations.conflicts.length,
    ).toBe(50);

    const decodedWithOptionalFields = consumerPackagePageCodec.decode({
      schemaVersion: 1,
      data: {
        ...packagePage,
        optionalFutureField: 'ignored',
        detail: {
          ...packagePage.detail,
          optionalFutureField: 'ignored',
        },
      },
    }).data;
    expect(decodedWithOptionalFields).toEqual(packagePage);

    expect(() => consumerDirectoryPageCodec.decode({
      schemaVersion: 1,
      data: {
        ...directory,
        items: [...directory.items, directory.items[0]],
      },
    })).toThrow();
    expect(() => consumerDirectoryPageCodec.decode({
      schemaVersion: 1,
      data: {
        ...directory,
        items: [{
          ...directory.items[0],
          recentAvailableVersions: ['4.0.0', '2.0.0', '1.0.0', '0.9.0'],
        }],
        nextCursor: null,
      },
    })).toThrow();
    expect(() => consumerExactReleasePageCodec.decode({
      schemaVersion: 1,
      data: {
        ...exactPage,
        release: {
          ...exactPage.release,
          relations: {
            ...exactPage.release.relations,
            truncated: false,
          },
        },
      },
    })).toThrow();
  });
});
