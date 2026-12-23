import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { describe, expect, it } from 'vitest';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import {
  packageListQueryCodec,
  publicReleaseArtifactUrl,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
} from '@daoyuan/registry/domain/contracts';
import { decodeRegistryIndexWire, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';

import {
  createMaterializedRegistryQuery,
  type MaterializedRegistryQuery,
} from './query';
import type { MaterializedRegistrySnapshot } from './registry-reader';

const publisherA = `pub_v1_${'a'.repeat(32)}`;
const publisherB = `pub_v1_${'b'.repeat(32)}`;
const publisherC = `pub_v1_${'c'.repeat(32)}`;
const alphaPackageId = `mod:${publisherA}.alpha`;
const betaPackageId = `mod:${publisherA}.beta`;
const allYankedPackageId = `mod:${publisherB}.all_yanked`;
const withdrawnPackageId = `mod:${publisherC}.withdrawn`;
const dlcPackageId = 'dlc:daoyuan.official';

const records = {
  dlc: '018f0000-0000-7000-8000-000000000001',
  alpha: '018f0000-0000-7000-8000-000000000002',
  beta: '018f0000-0000-7000-8000-000000000003',
  yanked: '018f0000-0000-7000-8000-000000000004',
  withdrawn: '018f0000-0000-7000-8000-000000000005',
} as const;

const sha = (character: string) => character.repeat(64);

function release(
  recordId: string,
  version: string,
  input: Readonly<{
    availability?: 'available' | 'yanked';
    displayName?: string;
    summary?: string;
    tags?: readonly ('story' | 'visual')[];
    publishedAt?: string;
    hashCharacter?: string;
  }> = {},
) {
  const availability = input.availability ?? 'available';
  const hashCharacter = input.hashCharacter ?? '1';
  const common = {
    version,
    displayName: input.displayName ?? `Release ${version}`,
    summary: input.summary ?? `Summary ${version}`,
    tags: input.tags ?? ['story'],
    publishedAt: input.publishedAt ?? '2026-07-20T00:00:00.000000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 1,
      assets: 1,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname: `packages/${recordId}/releases/${version}/release-document.json`,
      sha256: sha(hashCharacter),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha(hashCharacter === 'f' ? 'e' : 'f'),
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    thumbnail: null,
  } as const;
  return { ...common, availability };
}

function snapshot(): MaterializedRegistrySnapshot {
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: [
      {
        packageId: dlcPackageId,
        type: 'dlc',
        availability: 'available',
        publisher: null,
        releases: [release(records.dlc, '1.0.0', {
          displayName: 'Official package',
          publishedAt: '2026-07-20T04:00:00.000000Z',
          hashCharacter: '2',
        })],
      },
      {
        packageId: alphaPackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId: publisherA,
          currentDisplayName: 'Publisher Alpha',
          currentAvatarUrl: null,
        },
        releases: [
          release(records.alpha, '3.0.0', {
            availability: 'yanked',
            displayName: 'Yanked alpha title',
            publishedAt: '2026-07-20T05:00:00.000000Z',
            hashCharacter: '3',
          }),
          release(records.alpha, '2.0.0', {
            displayName: 'Current alpha title',
            summary: 'Searchable current alpha summary',
            publishedAt: '2026-07-20T02:00:00.123456Z',
            hashCharacter: '4',
          }),
          release(records.alpha, '1.0.0', {
            publishedAt: '2026-07-19T02:00:00.000000Z',
            hashCharacter: '5',
          }),
        ],
      },
      {
        packageId: betaPackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId: publisherA,
          currentDisplayName: 'Publisher Alpha',
          currentAvatarUrl: null,
        },
        releases: [release(records.beta, '1.0.0', {
          displayName: 'Current beta title',
          publishedAt: '2026-07-20T02:00:00.123456Z',
          hashCharacter: '6',
        })],
      },
      {
        packageId: allYankedPackageId,
        type: 'mod',
        availability: 'available',
        publisher: {
          publisherId: publisherB,
          currentDisplayName: 'Publisher Yanked',
          currentAvatarUrl: null,
        },
        releases: [release(records.yanked, '1.0.0', {
          availability: 'yanked',
          displayName: 'Only yanked release',
          publishedAt: '2026-07-20T06:00:00.000000Z',
          hashCharacter: '7',
        })],
      },
      {
        packageId: withdrawnPackageId,
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('8') },
          dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
          conflicts: {},
        }],
      },
    ],
  });
  const indexSha256 = sha('9');
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 1,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  });
  return { descriptor, index };
}

function query(): MaterializedRegistryQuery {
  return createMaterializedRegistryQuery(snapshot());
}

function listQuery(input: Readonly<{
  query?: string | null;
  type?: 'all' | 'dlc' | 'mod';
  cursor?: string | null;
  limit?: number;
}> = {}) {
  return packageListQueryCodec.encode({
    query: null,
    type: 'all',
    tag: null,
    cursor: null,
    limit: 30,
    ...input,
  });
}

function publisherQuery(input: Readonly<{
  query?: string | null;
  cursor?: string | null;
  limit?: number;
}> = {}) {
  return publisherPackageListQueryCodec.encode({
    query: null,
    cursor: null,
    limit: 30,
    ...input,
  });
}

function expectRegistryCode(operation: () => unknown, code: WorkshopRegistryError['code']) {
  expect(operation).toThrow(expect.objectContaining({ code }));
}

describe('materialized Registry public query', () => {
  it('builds one query per verified snapshot and replaces it with the next snapshot', () => {
    const current = snapshot();
    const first = createMaterializedRegistryQuery(current);
    expect(createMaterializedRegistryQuery(current)).toBe(first);
    const next = createMaterializedRegistryQuery(snapshot());
    expect(next).not.toBe(first);
    expect(next.getPackage(alphaPackageId)).toEqual(first.getPackage(alphaPackageId));
  });

  it('lists only packages with an available release and projects highest available SemVer', async () => {
    const registry = query();

    const all = await registry.listPackages(listQuery());
    expect(all.items.map(({ packageId, latestRelease }) => (
      [packageId, latestRelease.version]
    ))).toEqual([
      [dlcPackageId, '1.0.0'],
      [alphaPackageId, '2.0.0'],
      [betaPackageId, '1.0.0'],
    ]);

    await expect(registry.listPackages(listQuery({ type: 'dlc' }))).resolves.toMatchObject({
      items: [{ packageId: dlcPackageId }],
    });
    await expect(registry.listPackages(listQuery({ query: '  CURRENT ALPHA  ' })))
      .resolves.toMatchObject({ items: [{ packageId: alphaPackageId }] });
    await expect(registry.listPackages(listQuery({ query: 'Publisher Alpha' })))
      .resolves.toMatchObject({
        items: [{ packageId: alphaPackageId }, { packageId: betaPackageId }],
      });
    await expect(registry.listPackages(listQuery({ query: 'Yanked alpha title' })))
      .resolves.toEqual({ items: [], nextCursor: null });
    await expect(registry.listPackages(listQuery({ query: 'withdrawn' })))
      .resolves.toEqual({ items: [], nextCursor: null });
  });

  it('uses stable published-at/package-id cursors and binds them to query scope', async () => {
    const registry = query();
    const first = await registry.listPackages(listQuery({ type: 'mod', limit: 1 }));

    expect(first.items.map(({ packageId }) => packageId)).toEqual([alphaPackageId]);
    const second = await registry.listPackages(listQuery({
      type: 'mod',
      limit: 1,
      cursor: first.nextCursor,
    }));
    expect(second.items.map(({ packageId }) => packageId)).toEqual([betaPackageId]);
    expect(second.nextCursor).toBeNull();

    await expect(registry.listPackages(listQuery({
      type: 'mod',
      query: 'alpha',
      cursor: first.nextCursor,
    }))).rejects.toMatchObject({ code: 'CURSOR_QUERY_MISMATCH' });
  });

  it('keeps yanked releases in exact history while withholding every install locator', () => {
    const registry = query();
    const detail = registry.getPackage(alphaPackageId);
    const history = registry.getReleaseHistory(alphaPackageId);
    const { release } = registry.getConsumerExactReleasePage(alphaPackageId, '3.0.0');

    expect(detail.latestRelease).toMatchObject({
      version: '2.0.0',
      availability: 'available',
    });
    expect(history.releases.map(({ version, availability }) => (
      [version, availability]
    ))).toEqual([
      ['3.0.0', 'yanked'],
      ['2.0.0', 'available'],
      ['1.0.0', 'available'],
    ]);
    expect(release).toMatchObject({
      availability: 'yanked',
      artifact: {
        sha256: sha('f'),
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
    });
    expect(Object.keys(release.artifact).sort()).toEqual(['byteLength', 'mediaType', 'sha256']);
    expect(publicReleaseArtifactUrl(release)).toBeNull();

    const { release: available } = registry.getConsumerExactReleasePage(alphaPackageId, '2.0.0');
    expect(available.availability).toBe('available');
    expect(Object.keys(available.artifact).sort()).toEqual(['byteLength', 'mediaType', 'sha256']);
    expect(publicReleaseArtifactUrl(available)).toBe(
      `/workshop/api/registry/packages/${encodeURIComponent(alphaPackageId)}/releases/2.0.0/artifact`,
    );
  });

  it('keeps an all-yanked available package exact-addressable but out of discovery', async () => {
    const registry = query();

    expect(registry.getPackage(allYankedPackageId)).toMatchObject({
      packageId: allYankedPackageId,
      latestRelease: null,
    });
    expect(registry.getReleaseHistory(allYankedPackageId).releases).toMatchObject([
      { version: '1.0.0', availability: 'yanked' },
    ]);
    expect(registry.getConsumerExactReleasePage(allYankedPackageId, '1.0.0').release).toMatchObject({
      availability: 'yanked',
    });
    await expect(registry.listPackages(listQuery({ query: 'Only yanked release' })))
      .resolves.toEqual({ items: [], nextCursor: null });
  });

  it('refuses to offer a release whose download path exceeds the public limit', () => {
    const release = { packageId: `mod:${publisherA}.${'a'.repeat(2_048)}`, version: '1.0.0' };
    expect(() => publicReleaseArtifactUrl({ ...release, availability: 'available' })).toThrow();
    expect(publicReleaseArtifactUrl({ ...release, availability: 'yanked' })).toBeNull();
  });

  it('projects publishers from the same Index and excludes their non-discoverable packages', async () => {
    const registry = query();

    expect(registry.getPublisher(publisherA)).toEqual({
      publisherId: publisherA,
      currentDisplayName: 'Publisher Alpha',
      currentAvatarUrl: null,
    });
    await expect(registry.listPublisherPackages(
      publisherA,
      publisherQuery({ limit: 1 }),
    )).resolves.toMatchObject({
      items: [{ packageId: alphaPackageId }],
      nextCursor: expect.any(String),
    });
    await expect(registry.getConsumerPublisherPage(publisherB, publisherQuery()))
      .resolves.toEqual({
        publisher: {
          publisherId: publisherB,
          currentDisplayName: 'Publisher Yanked',
          currentAvatarUrl: null,
        },
        packages: { items: [], nextCursor: null },
      });
  });

  it('treats withdrawn packages as absent for every public exact lookup', () => {
    const registry = query();

    expectRegistryCode(
      () => registry.getPackage(withdrawnPackageId),
      'PACKAGE_NOT_FOUND',
    );
    expectRegistryCode(
      () => registry.getReleaseHistory(withdrawnPackageId),
      'PACKAGE_NOT_FOUND',
    );
    expectRegistryCode(
      () => registry.getConsumerExactReleasePage(withdrawnPackageId, '1.0.0'),
      'PACKAGE_NOT_FOUND',
    );
    expectRegistryCode(
      () => registry.getPublisher(publisherC),
      'PUBLISHER_NOT_FOUND',
    );
    expectRegistryCode(
      () => registry.getConsumerExactReleasePage(alphaPackageId, '9.0.0'),
      'RELEASE_NOT_FOUND',
    );
  });

  it('projects target search and core paths from the same Index generation', async () => {
    const current = snapshot();
    const manifest = await loadPublishedCardManifest('5.2.0');
    const index: RegistryIndex = {
      ...current.index,
      cardManifests: [manifest],
    };
    const registry = createMaterializedRegistryQuery({ ...current, index });

    const core = await registry.listTargets(registryTargetsQueryCodec.encode({
      query: 'daoyuan.core',
      cursor: null,
      limit: 20,
    }));
    expect(core.targets).toContainEqual(expect.objectContaining({
      kind: 'core',
      targetId: 'daoyuan.core',
      availableVersions: ['5.2.0'],
      knownCoreDependencyPath: [],
    }));

    const packages = await registry.listTargets(registryTargetsQueryCodec.encode({
      query: 'alpha',
      cursor: null,
      limit: 20,
    }));
    expect(packages.targets).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'package',
        targetId: alphaPackageId,
        availableVersions: ['2.0.0', '1.0.0'],
        knownCoreDependencyPath: [{
          declaredById: alphaPackageId,
          targetId: 'daoyuan.core',
          range: '>=5.2.0 <6.0.0',
        }],
      }),
    ]));
    expect(packages.nextCursor).toBeNull();
  });
});
