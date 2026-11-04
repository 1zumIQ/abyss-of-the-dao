import { describe, expect, it } from 'vitest';

import {
  prePublicationPackageCandidateSchemaV1,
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
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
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
) {
  return prePublicationPackageCandidateSchemaV1.parse({
    id: candidateId,
    type: 'mod',
    version: '1.0.0',
    dependencies,
    conflicts: {},
    entries: [],
  });
}

describe('pre-publication package resolution', () => {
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
          { kind: 'component', id: 'daoyuan.core' },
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
        { kind: 'component', id: 'daoyuan.core' },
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
        { kind: 'component', id: 'daoyuan.core' },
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
});
