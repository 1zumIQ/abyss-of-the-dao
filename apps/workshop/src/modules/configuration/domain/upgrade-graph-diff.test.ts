import { describe, expect, it } from '@jest/globals';

import {
  resolvedResponseDataSchemaV1,
  trustedCatalogSnapshotDataSchemaV1,
  type ResolvedResponseDataV1,
  type TrustedCatalogSnapshotDataV1,
} from '@/modules/resolution/domain';

import {
  configurationUpgradeGraphDiffSchemaV1,
  configurationUpgradePlanCodec,
} from './contracts';
import { WorkshopConfigurationError } from './errors';
import { createConfigurationUpgradeGraphDiff } from './upgrade-graph-diff';

const MANIFEST_HASH = `sha256:${'a'.repeat(64)}`;
const MOD_ID = `mod:pub_v1_${'b'.repeat(32)}.weather` as const;
const DLC_ID = 'dlc:daoyuan.rain' as const;
const MOD_V1_ARTIFACT = '1'.repeat(64);
const MOD_V2_ARTIFACT = '2'.repeat(64);
const DLC_ARTIFACT = '3'.repeat(64);

function closure(version: '1.0.0' | '2.0.0'): ResolvedResponseDataV1 {
  const upgraded = version === '2.0.0';
  return resolvedResponseDataSchemaV1.parse({
    status: 'resolved',
    resolverVersion: 1,
    core: {
      id: 'daoyuan.core',
      version: '5.2.0',
      cardManifestHash: MANIFEST_HASH,
    },
    components: [{
      id: 'daoyuan.core',
      required: true,
      enabled: true,
      effectiveVersion: '5.2.0',
    }, {
      id: 'daoyuan.worldbook.core',
      required: false,
      enabled: true,
      effectiveVersion: '5.2.0',
    }],
    packages: [
      ...(upgraded ? [{
        id: DLC_ID,
        type: 'dlc' as const,
        version: '1.0.0',
        artifactSha256: DLC_ARTIFACT,
        blobIds: [],
        selection: { kind: 'highest-available' as const },
      }] : []),
      {
        id: MOD_ID,
        type: 'mod',
        version,
        artifactSha256: upgraded ? MOD_V2_ARTIFACT : MOD_V1_ARTIFACT,
        blobIds: [],
        selection: { kind: 'pinned' },
      },
    ],
    disabledPackages: [],
    entryStates: [],
    loadOrder: [
      { kind: 'component', id: 'daoyuan.core' },
      { kind: 'component', id: 'daoyuan.worldbook.core' },
      ...(upgraded ? [{ kind: 'package' as const, id: DLC_ID }] : []),
      { kind: 'package', id: MOD_ID },
    ],
  });
}

function catalog(): TrustedCatalogSnapshotDataV1 {
  return trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: MANIFEST_HASH,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.worldbook.core',
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [{
      availability: 'available',
      id: MOD_ID,
      type: 'mod',
      releases: [{
        version: '1.0.0',
        artifactSha256: MOD_V1_ARTIFACT,
        blobIds: [],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: { [DLC_ID]: '^1.0.0' },
        entries: [],
      }, {
        version: '2.0.0',
        artifactSha256: MOD_V2_ARTIFACT,
        blobIds: [],
        dependencies: {
          'daoyuan.core': '^5.2.0',
          [DLC_ID]: '^1.0.0',
        },
        conflicts: {},
        entries: [],
      }],
    }, {
      availability: 'available',
      id: DLC_ID,
      type: 'dlc',
      releases: [{
        version: '1.0.0',
        artifactSha256: DLC_ARTIFACT,
        blobIds: [],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }],
  });
}

describe('configuration upgrade graph diff', () => {
  it('projects deterministic load-order, dependency, and conflict changes', () => {
    const result = createConfigurationUpgradeGraphDiff(
      closure('1.0.0'),
      closure('2.0.0'),
      catalog(),
    );

    expect(result.loadOrder).toEqual({
      before: [
        { kind: 'component', id: 'daoyuan.core' },
        { kind: 'component', id: 'daoyuan.worldbook.core' },
        { kind: 'package', id: MOD_ID },
      ],
      after: [
        { kind: 'component', id: 'daoyuan.core' },
        { kind: 'component', id: 'daoyuan.worldbook.core' },
        { kind: 'package', id: DLC_ID },
        { kind: 'package', id: MOD_ID },
      ],
      changed: true,
    });
    expect(result.dependencies.added).toEqual([
      {
        declaredBy: { kind: 'package', id: DLC_ID },
        target: { kind: 'component', id: 'daoyuan.core' },
        range: '^5.2.0',
      },
      {
        declaredBy: { kind: 'package', id: MOD_ID },
        target: { kind: 'package', id: DLC_ID },
        range: '^1.0.0',
      },
    ]);
    expect(result.dependencies.removed).toEqual([]);
    expect(result.conflicts).toEqual({
      added: [],
      removed: [{
        declaredBy: { kind: 'package', id: MOD_ID },
        target: { kind: 'package', id: DLC_ID },
        range: '^1.0.0',
      }],
    });

    const reorderedCatalog = catalog();
    reorderedCatalog.packages.reverse();
    for (const workshopPackage of reorderedCatalog.packages) {
      workshopPackage.releases.reverse();
    }
    expect(createConfigurationUpgradeGraphDiff(
      closure('1.0.0'),
      closure('2.0.0'),
      reorderedCatalog,
    )).toEqual(result);
  });

  it('fails closed for inconsistent exact release identity and graph flags', () => {
    const invalidCatalog = catalog();
    invalidCatalog.packages[0]!.releases[1]!.artifactSha256 = '9'.repeat(64);

    expect(() => createConfigurationUpgradeGraphDiff(
      closure('1.0.0'),
      closure('2.0.0'),
      invalidCatalog,
    )).toThrow(WorkshopConfigurationError);

    const valid = createConfigurationUpgradeGraphDiff(
      closure('1.0.0'),
      closure('2.0.0'),
      catalog(),
    );
    expect(configurationUpgradeGraphDiffSchemaV1.safeParse({
      ...valid,
      loadOrder: { ...valid.loadOrder, changed: false },
    }).success).toBe(false);
    expect(() => configurationUpgradePlanCodec.decode({
      schemaVersion: 2,
      data: {},
    })).toThrow();
  });
});
