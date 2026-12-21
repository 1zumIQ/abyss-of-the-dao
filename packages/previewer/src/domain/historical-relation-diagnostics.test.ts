import { describe, expect, it } from 'vitest';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  analyzeLocalPreviewHistoricalRelationsV1,
  type LocalPreviewHistoricalRelationAnalysisV1,
} from './historical-relation-diagnostics';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from './actual-state';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';
import type { VerifiedPinnedRegistryIndexV1 } from './pinned-registry';
import type { LocalPreviewProposalStateV1 } from './proposal';

const CORE_ID = 'daoyuan.core';
const MISSING_ID = 'dlc:daoyuan.missing';
const RANGE_SOURCE_ID = 'dlc:daoyuan.range_source';
const RANGE_TARGET_ID = 'dlc:daoyuan.range_target';
const CONFLICT_SOURCE_ID = 'dlc:daoyuan.conflict_source';
const CONFLICT_TARGET_ID = 'dlc:daoyuan.conflict_target';
const CYCLE_A_ID = 'dlc:daoyuan.cycle_a';
const CYCLE_B_ID = 'dlc:daoyuan.cycle_b';
const POOL_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const INJECTION_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;

type PackageFixture = Readonly<{
  id: string;
  version?: string;
  entryEnabled?: boolean | null;
  availability?: 'available' | 'yanked' | 'withdrawn' | 'artifact-mismatch';
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}>;

function actualEntries(pkg: PackageFixture) {
  return pkg.entryEnabled === undefined ? [] : [{
    entryId: `${pkg.id}.fixture`,
    kind: 'regex' as const,
    enabled: pkg.entryEnabled,
    effectiveEnabled: pkg.entryEnabled === false ? false : null,
    defaultEnabled: true,
    bindingStatus: 'recognized' as const,
    diagnostics: [],
  }];
}

function proposedEntries(pkg: PackageFixture) {
  return pkg.entryEnabled === undefined ? [] : [{
    entryId: `${pkg.id}.fixture`,
    kind: 'regex' as const,
    enabled: pkg.entryEnabled,
    effectiveEnabled: pkg.entryEnabled === false ? false : null,
    defaultEnabled: true,
    editable: true,
    source: 'actual' as const,
  }];
}

function actualPackage(pkg: PackageFixture) {
  const version = pkg.version ?? '1.0.0';
  return {
    kind: 'package' as const,
    id: pkg.id,
    packageType: 'dlc' as const,
    installationOwnership: 'manual' as const,
    selectedRelease: {
      version,
      artifactSha256: 'a'.repeat(64),
      availability: pkg.availability ?? 'available',
    },
    observedReleases: [{
      version,
      artifactSha256: 'a'.repeat(64),
      availability: pkg.availability ?? 'available',
    }],
    entries: actualEntries(pkg),
    diagnostics: [],
  };
}

function proposedPackage(pkg: PackageFixture) {
  return {
    kind: 'package' as const,
    id: pkg.id,
    packageType: 'dlc' as const,
    version: pkg.version ?? '1.0.0',
    artifactSha256: 'a'.repeat(64),
    availability: pkg.availability ?? 'available',
    installationOwnership: 'manual' as const,
    entries: proposedEntries(pkg),
    provenance: 'actual' as const,
  };
}

function proposalState(
  packages: readonly PackageFixture[],
  cardContext: LocalPreviewActualStateV1['cardContext'] = 'exact',
): LocalPreviewProposalStateV1 {
  const actual: LocalPreviewActualStateV1 = {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext,
    coreVersion: cardContext === 'exact' ? '5.2.0' : null,
    cardManifestHash: cardContext === 'exact' ? `sha256:${'f'.repeat(64)}` : null,
    closureStatus: 'complete',
    core: cardContext === 'exact' ? {
      kind: 'core',
      id: CORE_ID,
      version: '5.2.0',
      entries: [],
      entryGroups: [],
      diagnostics: [],
    } : null,
    packages: packages.map(actualPackage),
    diagnostics: cardContext === 'exact' ? [] : [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  };
  return deepFreezeLocalPreviewValue({
    actual,
    core: cardContext === 'exact' ? { kind: 'core', id: CORE_ID, version: '5.2.0', entries: [] } : null,
    packages: packages.map(proposedPackage),
    hardPins: [],
    hardExclusions: [],
    resolution: {
      status: 'unchecked',
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: 0,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function registryIndex(packages: readonly PackageFixture[]): VerifiedPinnedRegistryIndexV1 {
  const current = deepFreezeLocalPreviewValue({
    schemaVersion: 2,
    cardManifests: [{
      coreVersion: '5.2.0',
      components: [{
        id: CORE_ID,
        displayName: '道源核心',
        dependencies: {},
        conflicts: {},
      }],
    }],
    packages: packages.map((pkg) => ({
      packageId: pkg.id,
      availability: 'available',
      releases: [{
        version: pkg.version ?? '1.0.0',
        displayName: pkg.id,
        dependencies: pkg.dependencies ?? { [CORE_ID]: '^5.2.0' },
        conflicts: pkg.conflicts ?? {},
      }],
    })),
  });
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: {
      bytes: new Uint8Array([0x7b]),
      byteLength: 1,
      sha256: '1'.repeat(64),
      canonicalJson: '{}',
    },
    current,
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

function analyze(
  packages: readonly PackageFixture[],
): LocalPreviewHistoricalRelationAnalysisV1 {
  return analyzeLocalPreviewHistoricalRelationsV1({
    state: proposalState(packages),
    registryIndex: registryIndex(packages),
  });
}

describe('local preview historical relation diagnostics', () => {
  it('treats the core as an active relation target even without built-in entries', () => {
    const result = analyze([{
      id: RANGE_SOURCE_ID,
      dependencies: { [CORE_ID]: '^5.2.0' },
    }]);

    expect(result.actual.relations).toContainEqual(expect.objectContaining({
      target: expect.objectContaining({ id: CORE_ID }),
      presence: 'installed',
      satisfaction: 'satisfied',
    }));
    expect(result.proposed).toEqual(result.actual);
  });

  it('proves exact missing, range, conflict, and cycle diagnostics without searching', () => {
    const packages: readonly PackageFixture[] = [{
      id: 'dlc:daoyuan.missing_source',
      dependencies: { [CORE_ID]: '^5.2.0', [MISSING_ID]: '^1.0.0' },
    }, {
      id: RANGE_SOURCE_ID,
      dependencies: { [RANGE_TARGET_ID]: '^2.0.0' },
    }, {
      id: RANGE_TARGET_ID,
    }, {
      id: CONFLICT_SOURCE_ID,
      conflicts: { [CONFLICT_TARGET_ID]: '^1.0.0' },
    }, {
      id: CONFLICT_TARGET_ID,
    }, {
      id: CYCLE_A_ID,
      dependencies: { [CYCLE_B_ID]: '^1.0.0' },
    }, {
      id: CYCLE_B_ID,
      dependencies: { [CYCLE_A_ID]: '^1.0.0' },
    }];
    const result = analyze(packages);

    expect(result.actual.diagnosticCodes).toEqual([
      'DECLARED_CONFLICT',
      'DEPENDENCY_CYCLE',
      'DEPENDENCY_MISSING',
      'DEPENDENCY_RANGE_UNSATISFIED',
    ]);
    expect(result.proposed).toEqual(result.actual);
    expect(result.proposed.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        target: expect.objectContaining({ id: MISSING_ID, version: null }),
        satisfaction: 'missing',
        diagnosticCode: 'DEPENDENCY_MISSING',
      }),
      expect.objectContaining({
        declaredBy: expect.objectContaining({ id: RANGE_SOURCE_ID }),
        target: expect.objectContaining({ id: RANGE_TARGET_ID, version: '1.0.0' }),
        satisfaction: 'range-unsatisfied',
        diagnosticCode: 'DEPENDENCY_RANGE_UNSATISFIED',
      }),
      expect.objectContaining({
        declaredBy: expect.objectContaining({ id: CONFLICT_SOURCE_ID }),
        target: expect.objectContaining({ id: CONFLICT_TARGET_ID }),
        satisfaction: 'conflicting',
        diagnosticCode: 'DECLARED_CONFLICT',
      }),
    ]));
    expect(result.proposed.cycles).toEqual([{
      nodeIds: [CYCLE_A_ID, CYCLE_B_ID],
      relations: [
        expect.objectContaining({
          declaredBy: expect.objectContaining({ id: CYCLE_A_ID }),
          target: expect.objectContaining({ id: CYCLE_B_ID }),
        }),
        expect.objectContaining({
          declaredBy: expect.objectContaining({ id: CYCLE_B_ID }),
          target: expect.objectContaining({ id: CYCLE_A_ID }),
        }),
      ],
    }]);
  });

  it('is independent of selected-node and relation insertion order', () => {
    const canonical: readonly PackageFixture[] = [{
      id: CYCLE_A_ID,
      dependencies: { [CORE_ID]: '^5.2.0', [CYCLE_B_ID]: '^1.0.0' },
    }, {
      id: CYCLE_B_ID,
      dependencies: { [CYCLE_A_ID]: '^1.0.0', [CORE_ID]: '^5.2.0' },
    }];
    const permuted: readonly PackageFixture[] = [{
      ...canonical[1],
      dependencies: { [CORE_ID]: '^5.2.0', [CYCLE_A_ID]: '^1.0.0' },
    }, {
      ...canonical[0],
      dependencies: { [CYCLE_B_ID]: '^1.0.0', [CORE_ID]: '^5.2.0' },
    }];

    expect(analyze(permuted)).toEqual(analyze(canonical));
  });

  it('keeps core edges unverified on unsupported cards while proving package facts', () => {
    const packageDependencyId = 'dlc:daoyuan.package_dependency';
    const missingPackageId = 'dlc:daoyuan.package_missing';
    const conflictTargetId = 'dlc:daoyuan.package_conflict';
    const packages: readonly PackageFixture[] = [{
      id: packageDependencyId,
      dependencies: {
        [CORE_ID]: '^5.2.0',
        [missingPackageId]: '^1.0.0',
      },
      conflicts: { [conflictTargetId]: '^1.0.0' },
    }, {
      id: conflictTargetId,
    }];
    const result = analyzeLocalPreviewHistoricalRelationsV1({
      state: proposalState(packages, 'unsupported-card'),
      registryIndex: registryIndex(packages),
    });
    const coreRelation = result.proposed.relations.find(
      ({ target }) => target.id === CORE_ID,
    );

    expect(coreRelation).toMatchObject({
      verification: 'core-unverified',
      satisfaction: 'unverified',
      diagnosticCode: null,
    });
    expect(result.proposed.diagnosticCodes).toEqual([
      'DECLARED_CONFLICT',
      'DEPENDENCY_MISSING',
    ]);
  });

  it('diagnoses installed all-off owners while keeping unverified versions non-blocking', () => {
    const disabledTargetId = 'dlc:daoyuan.disabled_target';
    const unknownTargetId = 'dlc:daoyuan.unknown_target';
    const untrustedTargetId = 'dlc:daoyuan.untrusted_target';
    const packages: readonly PackageFixture[] = [{
      id: 'dlc:daoyuan.disabled_source',
      entryEnabled: false,
      dependencies: { [MISSING_ID]: '^1.0.0' },
      conflicts: { [disabledTargetId]: '^1.0.0' },
    }, {
      id: disabledTargetId,
      entryEnabled: false,
    }, {
      id: unknownTargetId,
      entryEnabled: null,
      dependencies: { [MISSING_ID]: '^1.0.0' },
    }, {
      id: 'dlc:daoyuan.untrusted_source',
      dependencies: { [untrustedTargetId]: '^1.0.0' },
    }, {
      id: untrustedTargetId,
      availability: 'artifact-mismatch',
    }];
    const result = analyze(packages);

    expect(result.proposed.diagnosticCodes).toEqual([
      'DECLARED_CONFLICT',
      'DEPENDENCY_MISSING',
    ]);
    expect(result.proposed.relations.map(({ satisfaction }) => satisfaction))
      .toEqual(expect.arrayContaining(['conflicting', 'missing', 'unverified']));
  });

  it('reads a historical card-component dependency as a constraint on the core', () => {
    const result = analyze([{
      id: RANGE_SOURCE_ID,
      dependencies: { 'daoyuan.realm.xuantian': '^5.2.0', 'daoyuan.worldbook.core.mvu': '>=5.6.0' },
    }]);

    expect(result.proposed.relations).toEqual([
      expect.objectContaining({
        kind: 'dependency',
        target: { kind: 'core', id: CORE_ID, version: '5.2.0' },
        range: '>=5.6.0',
        declaredAs: ['daoyuan.worldbook.core.mvu'],
        satisfaction: 'range-unsatisfied',
        diagnosticCode: 'DEPENDENCY_RANGE_UNSATISFIED',
      }),
      expect.objectContaining({
        kind: 'dependency',
        target: { kind: 'core', id: CORE_ID, version: '5.2.0' },
        range: '^5.2.0',
        declaredAs: ['daoyuan.realm.xuantian'],
        satisfaction: 'satisfied',
      }),
    ]);
  });

  it('counts a constraint several declarations share once, keeping the components that declared it', () => {
    const relations = (dependencies: Record<string, string>) => analyze([{ id: RANGE_SOURCE_ID, dependencies }])
      .proposed.relations.filter(({ target }) => target.id === CORE_ID);
    expect(relations({ 'daoyuan.realm.xuantian': '^5.2.0', 'daoyuan.realm.immortal': '^5.2.0' }))
      .toEqual([expect.objectContaining({ range: '^5.2.0', declaredAs: ['daoyuan.realm.immortal', 'daoyuan.realm.xuantian'] })]);
    // Naming the target too keeps the component that also declared it.
    expect(relations({ 'daoyuan.realm.xuantian': '^5.2.0', [CORE_ID]: '^5.2.0' }))
      .toEqual([expect.objectContaining({ range: '^5.2.0', declaredAs: ['daoyuan.realm.xuantian'] })]);
    expect(relations({ [CORE_ID]: '^5.2.0' })).toEqual([expect.not.objectContaining({ declaredAs: expect.anything() })]);
  });

  it('reads a historical injection dependency as a dependency on the character-pool DLC', () => {
    const source = { id: RANGE_SOURCE_ID, dependencies: { [INJECTION_ID]: '^5.2.0' } };
    expect(analyze([source]).proposed.relations).toEqual([expect.objectContaining({
      target: { kind: 'package', id: POOL_ID, version: null },
      declaredAs: [INJECTION_ID],
      satisfaction: 'missing',
      diagnosticCode: 'DEPENDENCY_MISSING',
    })]);
    const withPool = analyze([source, { id: POOL_ID, version: '5.2.0', dependencies: { [CORE_ID]: '5.2.0' } }]);
    expect(withPool.proposed.diagnosticCodes).toEqual([]);
    expect(withPool.proposed.relations).toContainEqual(expect.objectContaining({
      declaredBy: expect.objectContaining({ id: RANGE_SOURCE_ID }),
      target: { kind: 'package', id: POOL_ID, version: '5.2.0' },
      satisfaction: 'satisfied',
    }));
  });

  it('names an installed release that conflicts with an unknown component as ineligible', () => {
    const result = analyze([{
      id: CONFLICT_SOURCE_ID,
      conflicts: { ['daoyuan.unknown.injection']: '<5.4.0' },
    }, {
      id: 'dlc:daoyuan.untrusted_ineligible',
      availability: 'artifact-mismatch',
      conflicts: { ['daoyuan.unknown.injection']: '*' },
    }]);

    expect(result.proposed.diagnosticCodes).toEqual(['RELEASE_INELIGIBLE']);
    expect(result.proposed.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'conflict',
        declaredBy: { kind: 'package', id: CONFLICT_SOURCE_ID, version: '1.0.0' },
        target: { kind: 'component', id: 'daoyuan.unknown.injection', version: null },
        range: '<5.4.0',
        satisfaction: 'ineligible',
        diagnosticCode: 'RELEASE_INELIGIBLE',
      }),
    ]));
    // Never a conflict with the core.
    expect(result.proposed.relations.filter(({ target }) => target.id === CORE_ID)
      .every(({ kind }) => kind === 'dependency')).toBe(true);
  });
});
