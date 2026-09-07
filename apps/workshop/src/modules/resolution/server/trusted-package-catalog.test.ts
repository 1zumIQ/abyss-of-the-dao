import { describe, expect, it } from 'vitest';
import { projectTrustedPackage, type WorkshopCatalogReleaseRecord } from './trusted-package-catalog';

const packageId = 'dlc:daoyuan.opening_fixture';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const publishedAt = new Date('2026-09-06T00:00:00.000Z');
const packageRecord = {packageRecordId, packageId, type: 'dlc' as const, firstPublishedAt: publishedAt, deletedAt: null};
const pureRelease: WorkshopCatalogReleaseRecord = {releaseId: '018f0000-0000-7000-8000-000000000002', packageRecordId, packageId, version: '1.0.0', artifactSha256: 'a'.repeat(64), publishedAt, yankedAt: null, blobIds: [], relations: [], entries: []};

describe('trusted runtime package catalog', () => {
  it('excludes a package containing only data releases from installation candidates', () => {
    expect(projectTrustedPackage({packageRecord, releases: [pureRelease]})).toBeNull();
  });

  it('retains runtime versions after a data-only first release without rewriting publication history', () => {
    const runtimeRelease: WorkshopCatalogReleaseRecord = {...pureRelease, releaseId: '018f0000-0000-7000-8000-000000000003', version: '2.0.0', publishedAt: new Date('2026-09-06T01:00:00.000Z'), relations: [{relationKind: 'dependency', targetId: 'daoyuan.core', versionRange: '^5.2.0'}], entries: [{entryId: 'entry_018f0000-0000-7000-8000-000000000004', kind: 'worldbook', defaultEnabled: true}]};
    const result = projectTrustedPackage({packageRecord, releases: [runtimeRelease, pureRelease]});
    expect(result?.availability).toBe('available');
    expect(result?.releases.map(release => release.version)).toEqual(['2.0.0']);
    expect(result?.releases[0].dependencies).toEqual({'daoyuan.core': '^5.2.0'});
  });
});
