import { registeredCardHash } from '@daoyuan/content/workshop-identity';
import { describe, expect, it } from 'vitest';

import {
  canResolveParsedPrePublicationCandidate,
  freezePrePublicationCandidateCatalog,
  prePublicationPackageCandidateSchemaV1,
  resolveParsedPrePublicationCandidate,
  resolvePrePublicationCandidate,
} from './pre-publication-candidate';
import type { TrustedCatalogSnapshotDataV2 } from './contracts';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const candidateId = `mod:${publisherId}.candidate` as const;
const dependencyId = 'dlc:daoyuan.foundation' as const;

function catalog(
  packages: TrustedCatalogSnapshotDataV2['packages'] = [],
): TrustedCatalogSnapshotDataV2 {
  return {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: registeredCardHash('5.2.0')!,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [...packages],
  };
}

function candidate(
  dependencies: Readonly<Record<string, string>> = {
    'daoyuan.core': '^5.2.0',
  },
  entries: readonly unknown[] = [],
) {
  return prePublicationPackageCandidateSchemaV1.parse({
    id: candidateId,
    type: 'mod',
    version: '1.0.0',
    dependencies,
    conflicts: {},
    entries,
  });
}

describe('pre-publication package resolution', () => {
  it('accepts a candidate supported only by a later core and rejects one supported by none', () => {
    const snapshot = catalog();
    snapshot.cardManifests.push({
      ...snapshot.cardManifests[0]!,
      coreVersion: '5.3.0',
      cardManifestHash: registeredCardHash('5.3.0')!,
    });
    expect(canResolveParsedPrePublicationCandidate(candidate({ 'daoyuan.core': '5.3.0' }), snapshot)).toBe(true);
    expect(canResolveParsedPrePublicationCandidate(candidate({ 'daoyuan.core': '6.0.0' }), snapshot)).toBe(false);
  });

  it('keeps artifact and Blob identities outside the candidate contract', () => {
    const value = candidate();
    expect(value).not.toHaveProperty('artifactSha256');
    expect(value).not.toHaveProperty('blobIds');
    expect(prePublicationPackageCandidateSchemaV1.safeParse({
      ...value,
      artifactSha256: 'a'.repeat(64),
    }).success).toBe(false);
  });

  it('runs the production resolver semantics against every frozen core manifest', () => {
    const result = resolvePrePublicationCandidate(candidate(), catalog());

    expect(result).toEqual({
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
      attempts: [{
        coreVersion: '5.2.0',
        status: 'resolved',
        loadOrder: [
          { kind: 'core', id: 'daoyuan.core' },
          { kind: 'package', id: candidateId },
        ],
        dependencyDeclarations: [{
          declaredById: candidateId,
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
        dependencyPath: [{
          declaredById: candidateId,
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
      }],
    });
  });

  it('returns the selected graph and a deterministic transitive path to core', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: dependencyId,
      type: 'dlc',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '1.2.0',
        artifactSha256: 'b'.repeat(64),
        blobIds: [`sha256:${'d'.repeat(64)}`],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }]);

    const result = resolvePrePublicationCandidate(
      candidate({ [dependencyId]: '^1.0.0' }),
      snapshot,
    );
    const attempt = result.attempts[0];

    expect(attempt).toEqual({
      coreVersion: '5.2.0',
      status: 'resolved',
      loadOrder: [
        { kind: 'core', id: 'daoyuan.core' },
        { kind: 'package', id: dependencyId },
        { kind: 'package', id: candidateId },
      ],
      dependencyDeclarations: [{
        declaredById: dependencyId,
        targetId: 'daoyuan.core',
        range: '^5.2.0',
      }, {
        declaredById: candidateId,
        targetId: dependencyId,
        range: '^1.0.0',
      }],
      dependencyPath: [{
        declaredById: candidateId,
        targetId: dependencyId,
        range: '^1.0.0',
      }, {
        declaredById: dependencyId,
        targetId: 'daoyuan.core',
        range: '^5.2.0',
      }],
    });
    expect(attempt).not.toHaveProperty('artifactSha256');
    expect(JSON.stringify(attempt)).not.toContain('sha256:');
  });

  it('replaces all older releases of the same package during validation', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: candidateId,
      type: 'mod',
      releases: [{
        contentVersion: 1,
        availability: 'yanked',
        version: '2.0.0',
        artifactSha256: 'a'.repeat(64),
        blobIds: [],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }]);
    const result = resolvePrePublicationCandidate(
      candidate({ 'daoyuan.core': '^9.0.0' }),
      snapshot,
    );

    expect(result.resolvable).toBe(false);
    expect(result.attempts).toEqual([expect.objectContaining({
      coreVersion: '5.2.0',
      status: 'failed',
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'DEPENDENCY_RANGE_UNSATISFIED' }),
      ]),
    })]);
  });

  it('keeps the shared catalog intact across candidate checks', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: candidateId,
      type: 'mod',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '2.0.0',
        artifactSha256: 'a'.repeat(64),
        blobIds: [],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }]);

    expect(resolvePrePublicationCandidate(
      candidate({ 'daoyuan.core': '^9.0.0' }),
      snapshot,
    ).resolvable).toBe(false);

    const dependent = {
      ...candidate(),
      id: dependencyId,
      type: 'dlc' as const,
      dependencies: { [candidateId]: '^2.0.0' },
    };
    const result = resolvePrePublicationCandidate(dependent, snapshot);

    expect(result.resolvable).toBe(true);
    expect(result.attempts).toEqual([expect.objectContaining({
      status: 'resolved',
      loadOrder: [
        { kind: 'core', id: 'daoyuan.core' },
        { kind: 'package', id: candidateId },
        { kind: 'package', id: dependencyId },
      ],
    })]);
  });

  it('excludes yanked dependency releases from authoring candidates', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: dependencyId,
      type: 'dlc',
      releases: [{
        contentVersion: 1,
        availability: 'yanked',
        version: '1.2.0',
        artifactSha256: 'b'.repeat(64),
        blobIds: [],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }]);

    const result = resolvePrePublicationCandidate(
      candidate({ [dependencyId]: '^1.0.0' }),
      snapshot,
    );

    expect(result.resolvable).toBe(false);
    expect(result.attempts).toEqual([
      expect.objectContaining({
        status: 'failed',
        issues: expect.arrayContaining([
          expect.objectContaining({ code: 'NO_COMPATIBLE_RELEASE' }),
        ]),
      }),
    ]);
  });

  it('uses dependency backtracking and graph closure from the shared resolver', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: dependencyId,
      type: 'dlc',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '1.0.0',
        artifactSha256: 'b'.repeat(64),
        blobIds: [],
        dependencies: { [dependencyId]: '^1.0.0' },
        conflicts: {},
        entries: [],
      }],
    }]);
    const result = resolvePrePublicationCandidate(
      candidate({ [dependencyId]: '^1.0.0' }),
      snapshot,
    );

    expect(result.resolvable).toBe(false);
    expect(result.attempts).toEqual([expect.objectContaining({
      status: 'failed',
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'DEPENDENCY_CYCLE' }),
      ]),
    })]);
  });

  it('resolves a candidate whose only entries patch built-in entries', () => {
    const patchOnly = candidate({ 'daoyuan.core': '^5.2.0' }, [{
      entryId: 'entry_019ac375-2a81-7c02-9019-7ed13a459251',
      kind: 'regex',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.玄天界低阶随机npc注入' },
    }]);

    expect(resolvePrePublicationCandidate(patchOnly, catalog())).toMatchObject({
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
      attempts: [{
        status: 'resolved',
        loadOrder: [
          { kind: 'core', id: 'daoyuan.core' },
          { kind: 'package', id: candidateId },
        ],
      }],
    });
  });

  it('interprets historical component dependencies of catalog releases before analyzing the graph', () => {
    const snapshot = catalog([{
      availability: 'available',
      id: dependencyId,
      type: 'dlc',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '1.0.0',
        artifactSha256: 'b'.repeat(64),
        blobIds: [],
        dependencies: { 'daoyuan.realm.xuantian': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }]);

    const result = resolvePrePublicationCandidate(candidate({ [dependencyId]: '^1.0.0' }), snapshot);

    expect(result.attempts[0]).toMatchObject({
      status: 'resolved',
      dependencyPath: [
        { declaredById: candidateId, targetId: dependencyId, range: '^1.0.0' },
        { declaredById: dependencyId, targetId: 'daoyuan.core', range: '^5.2.0' },
      ],
    });
  });

  it('reports a candidate that conflicts with a card component as ineligible', () => {
    const conflicting = prePublicationPackageCandidateSchemaV1.parse({
      ...candidate(),
      conflicts: { 'daoyuan.unknown.immortal': '<5.4.0' },
    });

    expect(resolvePrePublicationCandidate(conflicting, catalog()).attempts).toEqual([
      expect.objectContaining({
        status: 'failed',
        issues: expect.arrayContaining([expect.objectContaining({
          code: 'RELEASE_INELIGIBLE',
          packageId: candidateId,
          version: '1.0.0',
          componentIds: ['daoyuan.unknown.immortal'],
        })]),
      }),
    ]);
  });
});

describe('approval catalog of a pre-publication candidate', () => {
  function workshopPackage(
    slug: string,
    dependencies: Readonly<Record<string, string>> = { 'daoyuan.core': '^5.2.0' },
  ): TrustedCatalogSnapshotDataV2['packages'][number] {
    return {
      availability: 'available',
      id: `mod:${publisherId}.${slug}`,
      type: 'mod',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '1.0.0',
        artifactSha256: 'b'.repeat(64),
        blobIds: [],
        dependencies,
        conflicts: {},
        entries: [],
      }],
    };
  }

  const owner = workshopPackage('owner');
  const middle = workshopPackage('middle', { [owner.id]: '^1.0.0' });
  const conflicting = workshopPackage('conflicting', { [`mod:${publisherId}.unrelated`]: '^1.0.0' });
  const unrelated = workshopPackage('unrelated');
  const previous = { ...workshopPackage('candidate'), id: candidateId };
  const snapshot = catalog([conflicting, middle, owner, unrelated, previous]);
  const replacing = prePublicationPackageCandidateSchemaV1.parse({
    id: candidateId,
    type: 'mod',
    version: '2.0.0',
    dependencies: { [middle.id]: '^1.0.0' },
    conflicts: { [conflicting.id]: '*' },
    entries: [],
  });

  it('keeps the dependency closure and conflict targets, which resolve the same', () => {
    const frozen = freezePrePublicationCandidateCatalog(replacing, snapshot);

    // A conflict target's own dependencies and the candidate's older releases stay out.
    expect(frozen.packages.map(({ id }) => id)).toEqual([conflicting.id, middle.id, owner.id]);
    expect(frozen.cardManifests).toBe(snapshot.cardManifests);
    expect(resolveParsedPrePublicationCandidate(replacing, frozen))
      .toEqual(resolveParsedPrePublicationCandidate(replacing, snapshot));
  });

  it('follows replacement owners and every release of a reached package', () => {
    const later = {
      ...middle,
      releases: [...middle.releases, { ...middle.releases[0]!, version: '1.1.0', dependencies: { [unrelated.id]: '^1.0.0' } }],
    };
    const patching = prePublicationPackageCandidateSchemaV1.parse({
      ...replacing,
      dependencies: { [later.id]: '^1.0.0', [owner.id]: '^1.0.0' },
      conflicts: {},
      entries: [{
        entryId: `entry_${'0'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}`,
        kind: 'worldbook',
        operation: 'replace',
        target: { packageId: owner.id, entryId: `entry_${'1'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}` },
      }],
    });

    expect(freezePrePublicationCandidateCatalog(patching, catalog([conflicting, later, owner, unrelated])))
      .toMatchObject({ packages: [{ id: later.id }, { id: owner.id }, { id: unrelated.id }] });
  });

  it('freezes the whole catalog unless the closure is proven to resolve the same', () => {
    const elsewhere = resolveParsedPrePublicationCandidate(replacing, catalog());

    expect(freezePrePublicationCandidateCatalog(replacing, snapshot, elsewhere)).toBe(snapshot);
    const closed = catalog([middle, owner]);
    expect(freezePrePublicationCandidateCatalog(replacing, closed)).toBe(closed);
  });
});
