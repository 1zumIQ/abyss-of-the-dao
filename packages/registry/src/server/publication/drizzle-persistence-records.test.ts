import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { describe, expect, it } from 'vitest';

import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain/snapshot-publication';

import { releasePackageRelationIds } from './drizzle-persistence-records';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.relation_locks`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac38102';

function releasePublishedSource(
  dependencies: Readonly<Record<string, string>>,
  conflicts: Readonly<Record<string, string>>,
) {
  const publisher = {
    publisherId,
    currentDisplayName: 'Relation locks',
    currentAvatarUrl: null,
  } as const;
  const release = {
    version: '1.0.0',
    availability: 'available',
    displayName: 'Relation locks',
    summary: 'A historical release whose relations name card components.',
    tags: ['utility'] as ['utility'],
    publishedAt: '2026-07-20T00:00:00.000Z',
    contentVersion: 1,
    counts: {
      openingPresets: 0,
      dependencies: Object.keys(dependencies).length,
      conflicts: Object.keys(conflicts).length,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      scriptEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies,
    conflicts,
    thumbnail: null,
    releaseDocument: {
      pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
      sha256: 'b'.repeat(64),
      byteLength: 256,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: 'c'.repeat(64),
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  } as const;
  return registrySnapshotPublicationSourceCodec.decode(registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac38103',
    plannedReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac38104',
    package: { packageRecordId, packageId, type: 'mod', publisher },
    release,
    targetPackage: { packageId, type: 'mod', availability: 'available', publisher, releases: [release] },
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId,
        publicProjectionRevision: 0,
        publicProjectionChangedAt: '2026-07-20T00:00:00.000Z',
      },
    },
  })).data;
}

describe('Registry release relation locks', () => {
  it('locks only the signed package IDs, never the core or a historical card component', () => {
    expect(releasePackageRelationIds(releasePublishedSource(
      {
        'daoyuan.core': '>=5.2.0 <6.0.0',
        'daoyuan.realm.xuantian': '^5.5.0',
        // Resolution reads this as the character-pool DLC, which the signed
        // relations do not name, so it owns no lock of this request.
        'daoyuan.regex.workshop_character_injection': '^5.5.0',
        'dlc:daoyuan.registry_beta': '^1.0.0',
      },
      {
        'daoyuan.realm.immortal': '<5.4.0',
        'dlc:daoyuan.registry_alpha': '^2.0.0',
      },
    ))).toEqual(['dlc:daoyuan.registry_alpha', 'dlc:daoyuan.registry_beta']);
  });
});
