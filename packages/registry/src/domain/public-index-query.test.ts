import { zodIssues } from '../../testing/zod-issues';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { findSelectedDependencyPathToCore, type SelectedResolutionNode } from '@daoyuan/domain/resolution/graph';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { describe, expect, it } from 'vitest';

import type { WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';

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
} from '@daoyuan/domain/registry/snapshot';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const featuredPackageId = 'dlc:daoyuan.featured';
const allYankedPackageId = `mod:${publisherId}.all_yanked`;
const withdrawnPackageId = 'dlc:daoyuan.withdrawn';
const contentBaseUrl = 'https://workshop-content.example/';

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
    tags?: readonly WorkshopPackageTagId[];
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
    tags: input.tags ?? ['story'],
    publishedAt: input.publishedAt ?? '2026-07-20T00:00:00.000000Z',
    counts: {
      openingPresets: 0,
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
    thumbnail: null,
    artifact: {
      sha256: sha('a'),
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    releaseDocument: {
      pathname: `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: sha('b'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
  } as const;
  return common;
}

/** Historical V2 wire; tests derive changed wires from it before decoding. */
function indexWireFixture() {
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
  return {
    schemaVersion: 2,
    openingDirectory: {pathname: `workshop-static/registry/v1/opening-directories/${'a'.repeat(64)}.json`, sha256: 'a'.repeat(64), byteLength: 65},
    cardManifests: [],
    packages: [
      ...directoryPackages,
      {
        packageId: allYankedPackageId,
        type: 'mod' as const,
        availability: 'available' as const,
        publisher: {
          publisherId,
          currentDisplayName: 'Historical Publisher',
          currentAvatarUrl: null,
        },
        releases: [release(recordId(40), '1.0.0', { availability: 'yanked' })],
      },
      {
        packageId: withdrawnPackageId,
        availability: 'withdrawn' as const,
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('c') },
          dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
          conflicts: {},
        }],
      },
    ].sort((left, right) => left.packageId < right.packageId ? -1 : 1),
  };
}

function indexFixture() {
  return decodeRegistryIndexWire(indexWireFixture());
}

const directoryQuery = (cursor: string | null = null) => packageListQueryCodec.encode({
  query: null,
  type: 'all',
  tag: null,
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
  it('projects an authenticated content-base thumbnail into the public directory', async () => {
    const base = indexWireFixture();
    const pathname =
      `packages/${recordId(1)}/releases/4.0.0/assets/${sha('c')}.webp`;
    const index = decodeRegistryIndexWire({
      ...base,
      schemaVersion: 2,
      packages: base.packages.map((pkg) => (
        pkg.packageId !== featuredPackageId || pkg.availability !== 'available'
          ? pkg
          : {
              ...pkg,
              releases: pkg.releases.map((candidate) => (
                candidate.version !== '4.0.0'
                  ? candidate
                  : {
                      ...candidate,
                      counts: { ...candidate.counts, assets: 1 },
                      thumbnail: {
                        pathname,
                        sha256: sha('c'),
                        byteLength: 512,
                        mediaType: 'image/webp',
                        width: 16,
                        height: 9,
                        blurDataURL: 'data:image/webp;base64,AAAA',
                      },
                    }
              )),
            }
      )),
    });
    const query = createPublicIndexQuery(index, contentBaseUrl);
    const directory = await query.getConsumerDirectoryPage(directoryQuery());

    expect(directory.items.find(({ packageId }) => packageId === featuredPackageId))
      .toMatchObject({
        packageId: featuredPackageId,
        thumbnail: {
          url: `${contentBaseUrl}${pathname}`,
          width: 16,
          height: 9,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
      });
  });

  it('bounds directory pages and exposes only the latest three available exact versions', async () => {
    const query = createPublicIndexQuery(indexFixture(), contentBaseUrl);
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

  it('preserves case-insensitive Registry substring search through the shared provider', async () => {
    const query = createPublicIndexQuery(indexFixture(), contentBaseUrl);
    const directory = await query.getConsumerDirectoryPage(
      packageListQueryCodec.encode({
        query: 'DAOYUAN.FEATURED',
        type: 'all',
        tag: null,
        cursor: null,
        limit: 30,
      }),
    );

    expect(directory.items.map(({ packageId }) => packageId)).toEqual([
      featuredPackageId,
    ]);
    expect(directory.nextCursor).toBeNull();
  });

  it('filters by one exact tag on the latest available release', async () => {
    const base = indexWireFixture();
    const index = decodeRegistryIndexWire({
      ...base,
      packages: base.packages.map((pkg) => (
        pkg.packageId !== featuredPackageId || pkg.availability !== 'available'
          ? pkg
          : {
              ...pkg,
              releases: pkg.releases.map((candidate) => (
                candidate.version === '4.0.0'
                  ? { ...candidate, tags: ['visual'] }
                  : { ...candidate, tags: ['story'] }
              )),
            }
      )),
    });
    const query = createPublicIndexQuery(index, contentBaseUrl);

    const visual = await query.getConsumerDirectoryPage(packageListQueryCodec.encode({
      query: null,
      type: 'all',
      tag: 'visual',
      cursor: null,
      limit: 30,
    }));
    const story = await query.getConsumerDirectoryPage(packageListQueryCodec.encode({
      query: null,
      type: 'all',
      tag: 'story',
      cursor: null,
      limit: 100,
    }));

    expect(visual.items.map(({ packageId }) => packageId)).toEqual([featuredPackageId]);
    expect(story.items.map(({ packageId }) => packageId).includes(featuredPackageId)).toBe(false);
  });

  it('keeps all-yanked packages exact-addressable while omitting install locators', async () => {
    const query = createPublicIndexQuery(indexFixture(), contentBaseUrl);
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
    const base = indexWireFixture();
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
            thumbnail: null,
            dependencies: { [withdrawnPackageId]: '^1.0.0' },
          }],
        },
      ].sort((left, right) => left.packageId < right.packageId ? -1 : 1),
    });
    const query = createPublicIndexQuery(index, contentBaseUrl);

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
    const query = createPublicIndexQuery(indexFixture(), contentBaseUrl);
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
        1,
      ],
      [
        consumerPackagePageCodec,
        packagePage,
        consumerPackagePageCodec.encode(packagePage),
        1,
      ],
      [
        consumerExactReleasePageCodec,
        exactPage,
        consumerExactReleasePageCodec.encode(exactPage),
        1,
      ],
      [
        consumerPublisherPageCodec,
        publisherPage,
        consumerPublisherPageCodec.encode(publisherPage),
        1,
      ],
    ] as const;

    for (const [codec, data, encoded, schemaVersion] of fixtures) {
      expect(encoded.schemaVersion).toBe(schemaVersion);
      expect(codec.decode(encoded).data).toEqual(data);
      expect(zodIssues(() => codec.decode({ schemaVersion: schemaVersion + 1, data }))).toEqual([expect.objectContaining({ code: 'invalid_value', path: ['schemaVersion'], values: [schemaVersion] })]);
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

    // Producers before script presentation omitted the count and never
    // projected a script release, so a missing count still means zero.
    expect(exactPage.release.contentCounts.script).toBe(0);
    const { script: _script, ...countsWithoutScript } = exactPage.release.contentCounts;
    expect(consumerExactReleasePageCodec.decode({
      schemaVersion: 1,
      data: {
        ...exactPage,
        release: { ...exactPage.release, contentCounts: countsWithoutScript },
      },
    }).data).toEqual(exactPage);
    const scriptCounts = { ...exactPage.release.contentCounts, script: 2 };
    expect(consumerExactReleasePageCodec.decode(consumerExactReleasePageCodec.encode({
      ...exactPage,
      release: { ...exactPage.release, contentCounts: scriptCounts },
    })).data.release.contentCounts).toEqual(scriptCounts);

    expect(zodIssues(() => consumerDirectoryPageCodec.decode({
      schemaVersion: 2,
      data: {
        ...directory,
        items: [...directory.items, directory.items[0]],
      },
    }))).toContainEqual(expect.objectContaining({ code: 'too_big', path: ['data', 'items'] }));
    expect(zodIssues(() => consumerDirectoryPageCodec.decode({
      schemaVersion: 2,
      data: {
        ...directory,
        items: [directory.items[0], directory.items[0]],
        nextCursor: null,
      },
    }))).toContainEqual(expect.objectContaining({ code: 'custom', path: ['data', 'items', 1, 'packageId'] }));
    expect(zodIssues(() => consumerDirectoryPageCodec.decode({
      schemaVersion: 2,
      data: {
        ...directory,
        items: [{
          ...directory.items[0],
          recentAvailableVersions: ['4.0.0', '2.0.0', '1.0.0', '0.9.0'],
        }],
        nextCursor: null,
      },
    }))).toContainEqual(expect.objectContaining({ code: 'too_big', path: ['data', 'items', 0, 'recentAvailableVersions'] }));
    expect(zodIssues(() => consumerExactReleasePageCodec.decode({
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
    }))).toEqual([expect.objectContaining({ code: 'custom', path: ['data', 'release', 'relations', 'truncated'] })]);
  });

  it('matches the newest reachable manifest path across diamonds, cycles and older-only targets', async () => {
    const core = 'daoyuan.core';
    const shared = 'daoyuan.track.shared';
    const legacy = 'daoyuan.track.legacy';
    const pkg = (key: string) => `dlc:daoyuan.track_${key}`;
    const edges: Record<string, Record<string, string>> = {
      [pkg('diamond')]: { [pkg('z')]: '*', [pkg('a')]: '^1.0.0', [pkg('missing')]: '*' },
      [pkg('z')]: { [shared]: '*' },
      [pkg('a')]: { [shared]: '*', [pkg('diamond')]: '*' },
      [pkg('fallback')]: { [legacy]: '*' },
      [pkg('orphan')]: { [pkg('missing')]: '*' },
    };
    const manifests = await Promise.all((['5.1.0', '5.2.0'] as const).map(async (version) => {
      const manifest = await loadPublishedCardManifest(version);
      const component = (id: string) => ({
        id, displayName: id, description: '', required: false, memberEntryIds: [],
        dependencies: { [core]: version }, conflicts: {},
      });
      return { ...manifest, components: [
        ...manifest.components, component(shared), ...(version === '5.1.0' ? [component(legacy)] : []),
      ] };
    }));
    const index = decodeRegistryIndexWire({
      ...indexWireFixture(), cardManifests: manifests,
      packages: Object.entries(edges).sort(([a], [b]) => a.localeCompare(b)).map(([packageId, dependencies], i) => ({
        packageId, type: 'dlc', availability: 'available', publisher: null,
        releases: [{ ...release(recordId(i + 1), '1.0.0', { dependencyCount: Object.keys(dependencies).length }), dependencies }],
      })),
    });
    const reader = createPublicIndexQuery(index, contentBaseUrl);
    const input = registryTargetsQueryCodec.encode({ query: 'track', cursor: null, limit: 50 });
    const graphs = [...manifests].reverse().map((manifest): SelectedResolutionNode[] => {
      const nodes = [
        ...manifest.components.map(({ id, dependencies }) => ({
          id, dependencies, kind: 'component' as const, version: manifest.coreVersion, conflicts: {},
        })),
        ...Object.entries(edges).map(([id, dependencies]) => ({
          id, dependencies, kind: 'dlc' as const, version: '1.0.0', conflicts: {},
        })),
      ];
      const known = new Set(nodes.map(({ id }) => id));
      return nodes.map((node) => ({ ...node, dependencies: Object.fromEntries(
        Object.entries(node.dependencies).filter(([id]) => known.has(id)),
      ) }));
    });
    const expected = [shared, legacy, ...Object.keys(edges)].sort().flatMap((targetId) => {
      for (const graph of graphs) {
        const path = findSelectedDependencyPathToCore(graph, targetId);
        if (path) return [{ targetId, path: path.map(({ dependentId, dependencyId, range }) =>
          ({ declaredById: dependentId, targetId: dependencyId, range })) }];
      }
      return [];
    });
    const page = await reader.listTargets(input);
    expect(page.targets.map(({ targetId, knownCoreDependencyPath: path }) => ({ targetId, path }))).toEqual(expected);
    page.targets[0].knownCoreDependencyPath[0].range = 'changed';
    expect((await reader.listTargets(input)).targets[0].knownCoreDependencyPath).toEqual(expected[0].path);
  });

  it('fills target pages past unavailable paths without losing cursor order', async () => {
    const base = indexWireFixture();
    const noCoreRelease = release(recordId(100), '1.0.0');
    const index = decodeRegistryIndexWire({
      ...base,
      cardManifests: [await loadPublishedCardManifest('5.2.0')],
      packages: [...base.packages, {
        packageId: 'dlc:daoyuan.package_00',
        type: 'dlc', availability: 'available', publisher: null,
        releases: [{ ...noCoreRelease, dependencies: { [withdrawnPackageId]: '^1.0.0' } }],
      }].sort((left, right) => left.packageId < right.packageId ? -1 : 1),
    });
    const reader = createPublicIndexQuery(index, contentBaseUrl);
    const page = (cursor: string | null, query = 'package_', limit = 2) => reader.listTargets(
      registryTargetsQueryCodec.encode({ query, cursor, limit }),
    );
    const first = await page(null);
    expect(first.targets.map(({ targetId }) => targetId)).toEqual([
      'dlc:daoyuan.package_01', 'dlc:daoyuan.package_02',
    ]);
    expect(first.nextCursor).not.toBeNull();
    const second = await page(first.nextCursor);
    expect(second.targets.map(({ targetId }) => targetId)).toEqual([
      'dlc:daoyuan.package_03', 'dlc:daoyuan.package_04',
    ]);
    const final = await page(null, 'package_30', 1);
    expect(final.targets.map(({ targetId }) => targetId)).toEqual(['dlc:daoyuan.package_30']);
    expect(final.nextCursor).toBeNull();
  });

});
