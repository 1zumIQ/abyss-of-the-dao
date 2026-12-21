import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { projectTrustedPackage, type WorkshopCatalogReleaseRecord } from './trusted-package-catalog';

const packageId = 'dlc:daoyuan.opening_fixture';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const publishedAt = new Date('2026-09-06T00:00:00.000Z');
const packageRecord = {packageRecordId, packageId, type: 'dlc' as const, firstPublishedAt: publishedAt, deletedAt: null};
const pureRelease: WorkshopCatalogReleaseRecord = {releaseId: '018f0000-0000-7000-8000-000000000002', packageRecordId, version: '1.0.0', artifactSha256: 'a'.repeat(64), publishedAt, yankedAt: null, blobIds: [], relations: [], entries: []};

describe('trusted runtime package catalog', () => {
  it('keeps a retired injection tombstone out of the built-in resolver namespace', () => {
    const release: WorkshopCatalogReleaseRecord = { ...pureRelease,
      entries: [{ entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'regex', operation: 'add', defaultEnabled: true }],
    };
    expect(projectTrustedPackage({
      packageRecord: { ...packageRecord, packageId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, deletedAt: publishedAt },
      releases: [release],
    })).toBeNull();
    expect(projectTrustedPackage({ packageRecord: { ...packageRecord, deletedAt: publishedAt }, releases: [release] }))
      .toMatchObject({ availability: 'unavailable', reason: 'soft_deleted' });
  });

  it('excludes a package containing only data releases from installation candidates', () => {
    expect(projectTrustedPackage({packageRecord, releases: [pureRelease]})).toBeNull();
  });

  it('retains runtime versions after a data-only first release without rewriting publication history', () => {
    const runtimeRelease: WorkshopCatalogReleaseRecord = {...pureRelease, releaseId: '018f0000-0000-7000-8000-000000000003', version: '2.0.0', publishedAt: new Date('2026-09-06T01:00:00.000Z'), relations: [{relationKind: 'dependency', targetId: 'daoyuan.core', versionRange: '^5.2.0'}], entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', operation: 'add', defaultEnabled: true}]};
    const result = projectTrustedPackage({packageRecord, releases: [runtimeRelease, pureRelease]});
    expect(result?.availability).toBe('available');
    expect(result?.releases.map(release => release.version)).toEqual(['2.0.0']);
    expect(result?.releases[0].dependencies).toEqual({'daoyuan.core': '^5.2.0'});
  });

  it('keeps the entry shape of a release without replacements', () => {
    const release: WorkshopCatalogReleaseRecord = {...pureRelease, relations: [{relationKind: 'dependency', targetId: 'daoyuan.core', versionRange: '^5.2.0'}], entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', operation: 'add', defaultEnabled: true}]};
    const [projected] = projectTrustedPackage({packageRecord, releases: [release]})?.releases ?? [];
    expect(projected?.contentVersion).toBe(1);
    expect(projected?.entries).toEqual([{entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', defaultEnabled: true}]);
  });

  it('admits a patch-only release and states each entry operation', () => {
    const target = {packageId: 'daoyuan.core', entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId};
    const release: WorkshopCatalogReleaseRecord = {...pureRelease, relations: [{relationKind: 'dependency', targetId: 'daoyuan.core', versionRange: '5.6.0'}], entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000005', kind: 'regex', operation: 'replace', target}]};
    const result = projectTrustedPackage({packageRecord, releases: [release]});
    expect(result?.availability).toBe('available');
    expect(result?.releases[0]).toMatchObject({
      contentVersion: 4,
      entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000005', kind: 'regex', operation: 'replace', target}],
    });

    const mixed = projectTrustedPackage({packageRecord, releases: [{...release, entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', operation: 'add', defaultEnabled: false}, ...release.entries]}]});
    expect(mixed?.releases[0]?.entries[0]).toEqual({entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', operation: 'add', defaultEnabled: false});
  });
});
