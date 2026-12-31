import { cardDlcs, registeredCardHash } from '@daoyuan/content/workshop-identity';
import { describe, expect, it } from 'vitest';

import type { TrustedCatalogSnapshotDataV2 } from './contracts';
import { explainParsedPrePublicationCandidate, prePublicationPackageCandidateSchemaV1 } from './pre-publication-candidate';
import { inspectCandidateReplacements } from './replacement-owners';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const ownerId = `mod:${publisherId}.owner` as const;
const entryId = (digit: string) => `entry_${digit.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}`;
// Built-in Worldbook entries moved from the core to built-in DLCs in 5.7.0.
const movedTo = cardDlcs('5.7.0').find((dlc) => 'memberEntryIds' in dlc)!;
const movedEntryId = 'memberEntryIds' in movedTo ? movedTo.memberEntryIds.find((id) => id.startsWith('daoyuan.worldbook.'))! : '';

const snapshot: TrustedCatalogSnapshotDataV2 = {
  cardManifests: ['5.6.0', '5.7.0'].map((coreVersion) => ({
    coreVersion,
    cardManifestHash: registeredCardHash(coreVersion)!,
    components: [{
      id: 'daoyuan.core',
      required: true,
      dependencies: {},
      conflicts: {},
      entries: [{ entryId: movedEntryId, kind: 'worldbook', defaultEnabled: true }],
    }],
  })),
  packages: [{
    availability: 'available',
    id: ownerId,
    type: 'mod',
    releases: [['1.0.0', '^5.6.0'], ['1.1.0', '^9.0.0']].map(([version, coreRange]) => ({
      contentVersion: 5 as const,
      availability: 'available' as const,
      version: version!,
      artifactSha256: 'b'.repeat(64),
      blobIds: [],
      dependencies: { 'daoyuan.core': coreRange! },
      conflicts: {},
      entries: version === '1.0.0'
        ? [{ entryId: entryId('1'), kind: 'worldbook' as const, operation: 'add' as const, defaultEnabled: true }]
        : [],
    })),
  }],
};

function inspect(
  dependencies: Readonly<Record<string, string>>,
  targets: readonly Readonly<{ packageId: string; entryId: string }>[],
  kind = 'worldbook',
) {
  const candidate = prePublicationPackageCandidateSchemaV1.parse({
    id: `mod:${publisherId}.candidate`,
    type: 'mod',
    version: '1.0.0',
    dependencies,
    conflicts: {},
    entries: targets.map((target, index) => ({
      entryId: entryId(String(index + 2)), kind, operation: 'replace', target,
    })),
  });
  const { selectedVersions } = explainParsedPrePublicationCandidate(candidate, snapshot);
  return inspectCandidateReplacements(candidate, snapshot, selectedVersions);
}

describe('exact owner versions of a candidate\'s replacements', () => {
  it('names the current owner of a built-in entry on the cards where it moved', () => {
    const target = { packageId: 'daoyuan.core', entryId: movedEntryId };

    expect(inspect({ 'daoyuan.core': '^5.6.0' }, [target])).toEqual({
      owners: [{
        ownerId: 'daoyuan.core', range: '^5.6.0', reviewVersion: '5.7.0', selectedVersions: ['5.7.0', '5.6.0'],
      }],
      issues: [{
        entryId: entryId('2'), target, reason: 'target-missing',
        ownerVersions: ['5.7.0'], currentOwnerId: movedTo.packageId,
      }],
    });
    expect(inspect({ 'daoyuan.core': '~5.6.0' }, [target]).issues).toEqual([]);
  });

  it('tells the reviewed version of an owner from the versions that install', () => {
    const target = { packageId: ownerId, entryId: entryId('1') };

    // The newest release admits no card, so review reads a version that never installs.
    expect(inspect({ 'daoyuan.core': '^5.6.0', [ownerId]: '^1.0.0' }, [target])).toMatchObject({
      owners: [{ ownerId: 'daoyuan.core' }, { ownerId, reviewVersion: '1.1.0', selectedVersions: ['1.0.0'] }],
      issues: [{ entryId: entryId('2'), reason: 'target-missing', ownerVersions: ['1.1.0'] }],
    });
    expect(inspect({ [ownerId]: '1.0.0' }, [target], 'regex').issues)
      .toMatchObject([{ reason: 'target-kind-mismatch', ownerVersions: ['1.0.0'] }]);
  });

  it('requires a direct dependency on the owner before any version is checked', () => {
    const target = { packageId: ownerId, entryId: entryId('1') };

    expect(inspect({ 'daoyuan.core': '^5.6.0' }, [target]).issues)
      .toEqual([{ entryId: entryId('2'), target, reason: 'dependency-missing', ownerVersions: [] }]);
  });

  it('keeps an owner that no version satisfies without checking its entries', () => {
    expect(inspect({ [ownerId]: '^3.0.0' }, [{ packageId: ownerId, entryId: entryId('1') }])).toEqual({
      owners: [{ ownerId, range: '^3.0.0', reviewVersion: null, selectedVersions: [] }],
      issues: [],
    });
  });
});
