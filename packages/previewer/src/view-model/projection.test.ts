import { describe, expect, it } from 'vitest';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import {
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { localPreviewProjectionSchemaV1 } from './contracts';
import { localPreviewOverlayCopyStateV1 } from './diagnostic-overlay';
import { createLocalPreviewProjectionV1 } from './projection';

const CORE_ID = 'daoyuan.core';
const SOURCE_ID = 'dlc:daoyuan.history_source';
const TARGET_ID = 'dlc:daoyuan.history_target';
const MISSING_ID = 'dlc:daoyuan.history_missing';
const LEGACY_INJECTION_ID = 'daoyuan.regex.legacy_character_injection';
const WORKSHOP_INJECTION_ID = 'daoyuan.regex.workshop_character_injection';
const CHARACTER_MOD_ID = 'mod:daoyuan.character_dependency';

function actualPackage(id: string) {
  return {
    kind: 'package' as const,
    id,
    packageType: 'dlc' as const,
    installationOwnership: 'manual' as const,
    selectedRelease: {
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      availability: 'available' as const,
    },
    observedReleases: [{
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      availability: 'available' as const,
    }],
    entries: [],
    diagnostics: [],
  };
}

function unsupportedActual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'unsupported-card',
    coreVersion: null,
    cardManifestHash: null,
    closureStatus: 'complete',
    availableComponents: [],
    components: [],
    packages: [actualPackage(SOURCE_ID), actualPackage(TARGET_ID)],
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  }) as LocalPreviewActualStateV1;
}

function characterActual(): LocalPreviewActualStateV1 {
  const implementation = {
    sourceComponentId: LEGACY_INJECTION_ID,
    generatedComponentId: WORKSHOP_INJECTION_ID,
    observation: {
      kind: 'reviewed' as const,
      componentId: LEGACY_INJECTION_ID,
    },
  } as const;
  const availableComponents = [
    { id: CORE_ID, required: true, implementation: null },
    { id: LEGACY_INJECTION_ID, required: false, implementation: { ...implementation, role: 'source' as const } },
    { id: WORKSHOP_INJECTION_ID, required: false, implementation: { ...implementation, role: 'generated' as const } },
  ].map((component) => ({
    kind: 'component' as const,
    version: '5.3.0',
    addressable: true,
    entries: [],
    ...component,
  }));
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete',
    availableComponents,
    components: availableComponents
      .filter(({ id }) => id !== WORKSHOP_INJECTION_ID)
      .map((component) => ({ ...component, diagnostics: [] })),
    packages: [],
    diagnostics: [],
  }) as LocalPreviewActualStateV1;
}

function index(): VerifiedPinnedRegistryIndexV1 {
  const current = deepFreezeLocalPreviewValue({
      schemaVersion: 2,
      cardManifests: [],
      packages: [{
        packageId: SOURCE_ID,
        availability: 'available',
        releases: [{
          version: '1.0.0',
          displayName: '历史来源',
          dependencies: {
            [CORE_ID]: '^5.2.0',
            [MISSING_ID]: '^1.0.0',
          },
          conflicts: { [TARGET_ID]: '^1.0.0' },
        }],
      }, {
        packageId: TARGET_ID,
        availability: 'available',
        releases: [{
          version: '1.0.0',
          displayName: '历史目标',
          dependencies: { [CORE_ID]: '^5.2.0' },
          conflicts: {},
        }],
      }],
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

function characterIndex(
  characterModConflicts: Readonly<Record<string, string>> = {},
): VerifiedPinnedRegistryIndexV1 {
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: {
      bytes: new Uint8Array([0x7b]),
      byteLength: 1,
      sha256: '2'.repeat(64),
      canonicalJson: '{}',
    },
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [{
          id: CORE_ID,
          displayName: '道源核心',
          dependencies: {},
          conflicts: {},
        }, {
          id: LEGACY_INJECTION_ID,
          displayName: '原版角色池注入',
          dependencies: { [CORE_ID]: '>=5.2.0 <6.0.0' },
          conflicts: { [WORKSHOP_INJECTION_ID]: '>=5.2.0 <6.0.0' },
        }, {
          id: WORKSHOP_INJECTION_ID,
          displayName: "Workshop Character Pool Injection",
          dependencies: { [CORE_ID]: '>=5.2.0 <6.0.0' },
          conflicts: { [LEGACY_INJECTION_ID]: '>=5.2.0 <6.0.0' },
        }],
      }],
      packages: [{
        packageId: CHARACTER_MOD_ID,
        type: 'mod',
        availability: 'available',
        publisher: null,
        releases: [{
          version: '1.0.0',
          displayName: '角色扩展',
          availability: 'available',
          artifact: { sha256: 'd'.repeat(64) },
          dependencies: { [WORKSHOP_INJECTION_ID]: '^5.3.0' },
          conflicts: characterModConflicts,
        }],
      }],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

describe('local preview projection historical diagnostics', () => {
  it.each(['CARD_COMPONENT_SELECTION_INVALID', 'TAVERN_COMPONENT_SELECTION_INVALID'] as const)(
    '%s offers truthful recovery while apply and repair stay unavailable', (code) => {
      const actual = { ...characterActual(), diagnostics: [{ code, effect: 'blocking' as const }] };
      const projection = createLocalPreviewProjectionV1({
        registryIndex: characterIndex(), actual,
        proposalState: createLocalPreviewProposalStateV1(actual),
        closure: null, packageContent: new Map(), packageIntents: new Map(),
        sessionRevision: 1, checking: false, readOnly: false,
        tavernInstallationPackageIds: null, tavernSourcePlanRejection: null,
        missingActualReason: 'pending-card-context',
      });
      expect(projection.capabilities).toEqual({ repair: false, tavernApply: null });
      expect(projection.overlay.items.map((item) => item.code)).toContain(code);
    },
  );

  it('preserves unselected locator evidence without blocking unrelated apply', () => {
    const actual = { ...characterActual(), diagnostics: [{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' as const, effect: 'warning' as const,
      subjects: [{
        kind: 'entry-locator' as const, entryId: 'daoyuan.worldbook.optional',
        sourceType: 'worldbook' as const,
        expected: { sourceId: 42, sourceName: '未选中的可选设定' },
        candidates: [{ sourceIndex: 1, sourceId: 42, sourceName: '已改名的设定' }],
      }],
    }] };
    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(), actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: null, packageContent: new Map(), packageIntents: new Map(),
      sessionRevision: 1, checking: false, readOnly: false,
      tavernInstallationPackageIds: [], tavernSourcePlanRejection: null,
      missingActualReason: 'pending-card-context',
    });
    const item = projection.overlay.items.find(({ code }) => code === 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS')!;
    expect(item.nodeIds).toEqual([]);
    expect(item.details).toContainEqual(expect.objectContaining({
      kind: 'locator-candidate', expectedName: '未选中的可选设定', name: '已改名的设定',
    }));
    expect(item.severity).toBe('warning');
    expect(projection.capabilities.tavernApply).not.toBeNull();
  });

  it('preserves a missing script diagnostic in the complete preview projection', () => {
    const sourceId = 'd556bd75-8bfe-48e8-b4cb-a7b177a95b0c';
    const actual = { ...characterActual(), diagnostics: [{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' as const, effect: 'warning' as const,
      subjects: [{
        kind: 'entry-locator' as const, entryId: 'daoyuan.script.wiki',
        sourceType: 'script' as const,
        expected: { sourceId, sourceName: 'Wiki' },
        candidates: [],
      }],
    }] };
    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(), actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: null, packageContent: new Map(), packageIntents: new Map(),
      sessionRevision: 1, checking: false, readOnly: false,
      tavernInstallationPackageIds: [], tavernSourcePlanRejection: null,
      missingActualReason: 'pending-card-context',
    });

    expect(projection.overlay.items).toContainEqual(expect.objectContaining({
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
      severity: 'warning',
      details: [{ kind: 'locator-expected', sourceType: 'script', id: sourceId, name: 'Wiki', candidateCount: 0 }],
    }));
  });

  it('projects repair capability for an unchecked invalid baseline', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      packages: [actualPackage(SOURCE_ID), actualPackage(TARGET_ID)],
    }) as LocalPreviewActualStateV1;
    const projection = createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection).toHaveProperty('capabilities.repair', true);
  });

  it('keeps removed actual package actions outside the proposed graph', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      packages: [actualPackage(SOURCE_ID)],
    }) as LocalPreviewActualStateV1;
    const projection = createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map([[SOURCE_ID, {
        operation: 'remove',
        version: null,
      }]]),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.nodes.some(({ ownerId }) => ownerId === SOURCE_ID))
      .toBe(false);
    expect(projection.diff.groups).toEqual(expect.arrayContaining([
      expect.objectContaining({
        groupId: 'removed',
        items: expect.arrayContaining([
          expect.objectContaining({ ownerId: SOURCE_ID }),
        ]),
      }),
    ]));
    expect(projection).toHaveProperty('packages', [expect.objectContaining({
      packageId: SOURCE_ID,
      actual: true,
      actualVersion: '1.0.0',
      proposed: false,
      proposedVersion: null,
      hardPinned: false,
      intent: { operation: 'remove', version: null },
    })]);

    expect(localPreviewProjectionSchemaV1.safeParse({
      ...projection,
      packages: projection.packages.map((selection) => (
        selection.packageId === SOURCE_ID
          ? {
            ...selection,
            actual: false,
            actualVersion: null,
          }
          : selection
      )),
    }).success).toBe(false);

    expect(localPreviewProjectionSchemaV1.safeParse({
      ...projection,
      packages: projection.packages.map((selection) => ({
        ...selection,
        proposed: true,
        proposedVersion: selection.actualVersion,
        intent: null,
      })),
      diff: {
        groups: [],
        summary: {
          ...projection.diff.summary,
          hasChanges: false,
          changedNodes: 0,
          changedEntries: 0,
        },
      },
    }).success).toBe(false);
  });

  it('keeps an alternative role-pool solution outside the unified diff', () => {
    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual: characterActual(),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: true,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.kind).toBe('actual-only');
    expect(projection.graph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      CORE_ID,
      LEGACY_INJECTION_ID,
    ]);
    expect(projection.graph.componentChoices).toEqual([
      expect.objectContaining({
        ownerId: WORKSHOP_INJECTION_ID,
        label: { kind: 'named', name: "Workshop Character Pool Injection" },
        action: 'switch-role-pool',
        actionable: true,
      }),
    ]);
    expect(projection.diff).toMatchObject({
      groups: [],
      summary: { hasChanges: false },
    });
  });

  it('keeps a dependency on an unselected component blocked', () => {
    const actual = characterActual();
    const initial = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...initial,
      packages: [{
        kind: 'package' as const,
        id: CHARACTER_MOD_ID,
        packageType: 'mod' as const,
        version: '1.0.0',
        artifactSha256: 'd'.repeat(64),
        availability: 'available' as const,
        entries: [],
        installationOwnership: 'manual' as const,
        provenance: 'user' as const,
      }],
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: [
          'DEPENDENCY_UNSATISFIABLE' as const,
        ],
        incompleteReason: null,
        reasons: [{
          schemaVersion: 1 as const,
          kind: 'dependency' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersions: ['1.0.0'],
          targetNodeId: WORKSHOP_INJECTION_ID,
          ranges: ['^5.3.0'],
          allowedVersions: [],
        }],
      },
    });

    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });
    const missingDependency = projection.graph.unresolvedRelations.find((relation) => (
      relation.kind === 'dependency'
      && relation.declaredByNodeId === `package:${CHARACTER_MOD_ID}`
      && relation.targetOwnerId === WORKSHOP_INJECTION_ID
    ));

    expect(projection.kind).toBe('resolved');
    expect(projection.capabilities.repair).toBe(false);
    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection.overlay).toMatchObject({
      state: 'blocked',
      minimumConflict: null,
    });
    expect(projection.overlay.items.find(({ code }) => (
      code === 'DEPENDENCY_UNSATISFIABLE'
    ))).toMatchObject({
      explanations: [
        {
          kind: 'dependency',
          source: { kind: 'named', name: '角色扩展' },
          sourceVersions: { items: ['1.0.0'], total: 1 },
          target: { kind: 'named', name: 'Workshop Character Pool Injection' },
          ranges: { items: ['^5.3.0'], total: 1 },
          matchingVersions: { items: [], total: 0 },
          targetRemoved: false,
        },
      ],
    });
    expect(missingDependency).toMatchObject({ attention: 'blocked' });
    expect(projection.graph.componentChoices).toEqual([
      expect.objectContaining({
        ownerId: WORKSHOP_INJECTION_ID,
        action: 'switch-role-pool',
        actionable: true,
      }),
    ]);
  });

  it('keeps conflict highlights inside the conflict reason subset', () => {
    const actual = characterActual();
    const initial = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...initial,
      packages: [{
        kind: 'package' as const,
        id: CHARACTER_MOD_ID,
        packageType: 'mod' as const,
        version: '1.0.0',
        artifactSha256: 'd'.repeat(64),
        availability: 'available' as const,
        entries: [],
        installationOwnership: 'manual' as const,
        provenance: 'user' as const,
      }],
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: [
          'DEPENDENCY_CONFLICT' as const,
          'DEPENDENCY_UNSATISFIABLE' as const,
        ],
        incompleteReason: null,
        reasons: [{
          schemaVersion: 1 as const,
          kind: 'dependency' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersions: ['1.0.0'],
          targetNodeId: WORKSHOP_INJECTION_ID,
          ranges: ['^5.3.0'],
          allowedVersions: [],
        }, {
          schemaVersion: 1 as const,
          kind: 'conflict' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersion: '1.0.0',
          targetNodeId: LEGACY_INJECTION_ID,
          range: '^5.3.0',
          targetVersions: ['5.3.0'],
        }],
      },
    });

    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex({ [LEGACY_INJECTION_ID]: '^5.3.0' }),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });
    const conflictEdge = projection.graph.edges.find((edge) => (
      edge.kind === 'conflict'
      && new Set([edge.sourceNodeId, edge.targetNodeId]).has(
        `package:${CHARACTER_MOD_ID}`,
      )
      && new Set([edge.sourceNodeId, edge.targetNodeId]).has(
        `component:${LEGACY_INJECTION_ID}`,
      )
    ));
    const conflictItem = projection.overlay.items.find(({ code }) => (
      code === 'DEPENDENCY_CONFLICT'
    ));

    expect(conflictEdge).toBeDefined();
    expect(conflictItem?.edgeIds).toEqual([conflictEdge?.edgeId]);
    expect(projection.overlay.minimumConflict?.edgeIds)
      .toEqual([conflictEdge?.edgeId]);
  });

  it('blocks apply when the Tavern controller cannot prove local ownership', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      diagnostics: [{
        code: 'TAVERN_OWNERSHIP_AMBIGUOUS' as const,
        effect: 'blocking' as const,
      }],
    }) as LocalPreviewActualStateV1;

    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection.overlay).toMatchObject({
      state: 'blocked',
      minimumConflict: null,
    });
    expect(projection.overlay.items.find(({ code }) => (
      code === 'TAVERN_OWNERSHIP_AMBIGUOUS'
    ))).toMatchObject({ severity: 'blocked' });
  });

  it('keeps direct switch changes visible when the final verdict is unavailable', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...unsupportedActual(),
      packages: [{
        ...actualPackage(SOURCE_ID),
        entries: [{
          entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aba',
          kind: 'regex',
          enabled: true,
          effectiveEnabled: null,
          defaultEnabled: true,
          bindingStatus: 'recognized',
          diagnostics: [],
        }],
      }],
    }) as LocalPreviewActualStateV1;
    const proposalState = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(actual),
      {
        actionId: 'disable-source-package',
        action: {
          kind: 'set-owner-activation',
          target: { kind: 'package', id: SOURCE_ID },
          enabled: false,
        },
      },
    );

    const projection = createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 2,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.kind).toBe('intent-overlay');
    expect(projection.diff.summary.hasChanges).toBe(true);
  });

  it('keeps unsupported cards no-verdict while exposing proven package facts', () => {
    const projection = createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual: unsupportedActual(),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });
    const coreRelation = projection.graph.unresolvedRelations.find(
      ({ targetOwnerId }) => targetOwnerId === CORE_ID,
    );
    const missingRelation = projection.graph.unresolvedRelations.find(
      ({ targetOwnerId }) => targetOwnerId === MISSING_ID,
    );

    expect(projection.graph.verdict).toEqual({
      status: 'no-verdict',
      verdict: null,
      reason: 'unsupported-card',
      diagnosticCodes: [
        'CARD_MANIFEST_NAME_MISMATCH',
        'DECLARED_CONFLICT',
        'DEPENDENCY_MISSING',
      ],
    });
    expect(projection.overlay.state).toBe('no-verdict');
    expect(localPreviewOverlayCopyStateV1(projection.overlay, projection.graph.verdict))
      .toBe('unsupported-card');
    expect(projection.capabilities.repair).toBe(false);
    expect(projection.graph.edges.find(({ kind }) => kind === 'conflict'))
      .toMatchObject({ verification: 'verified', attention: 'conflict' });
    expect(coreRelation).toMatchObject({
      verification: 'core-unverified',
      attention: 'warning',
    });
    expect(missingRelation).toMatchObject({
      verification: 'verified',
      attention: 'blocked',
    });
  });

  it('withholds apply while an unmanaged removed source lacks evidence', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      closureStatus: 'incomplete',
      packages: [{
        ...actualPackage(SOURCE_ID),
        diagnostics: [{
          code: 'PACKAGE_RELEASE_DOCUMENT_MISSING' as const,
          effect: 'no-verdict' as const,
        }],
      }],
    }) as LocalPreviewActualStateV1;
    const baseline = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...baseline,
      packages: [],
      hardExclusions: [SOURCE_ID],
      resolution: {
        status: 'resolved' as const,
        diagnosticCodes: [],
        incompleteReason: null,
      },
    }) as LocalPreviewProposalStateV1;

    const projection = createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map([[SOURCE_ID, {
        operation: 'remove',
        version: null,
      }]]),
      sessionRevision: 2,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: [],
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'valid-with-warnings',
    });
    expect(projection.capabilities.tavernApply).toBeNull();
  });

  it('blocks the verdict when hydrated Tavern source evidence cannot be planned', () => {
    const actual = characterActual();
    const hydrated = {
      status: 'complete',
      registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
      releases: [],
      withdrawn: [],
      usage: { releases: 0, entries: 0, releaseDocumentBytes: 0 },
    } as unknown as Parameters<typeof createLocalPreviewProjectionV1>[0]['closure'];
    const project = (
      tavernInstallationPackageIds: readonly string[] | null,
      tavernSourcePlanReady: boolean,
      closure = hydrated,
    ) => createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds,
      tavernSourcePlanRejection: tavernSourcePlanReady ? null : sourceRejection,
      missingActualReason: 'pending-card-context',
    });
    const sourceRejection = {
      reason: 'unmanaged-source-evidence-missing',
      packageId: SOURCE_ID,
      entryId: null,
    } as const;

    const code = 'TAVERN_APPLY_SOURCE_UNVERIFIED';
    const withheld = project([], false);
    expect(withheld.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(withheld.graph.verdict.diagnosticCodes).toContain(code);
    expect(withheld.overlay.state).toBe('blocked');
    expect(withheld.overlay.items).toContainEqual(expect.objectContaining({
      code,
      severity: 'blocked',
      nodeIds: [],
      details: [{
        kind: 'tavern-apply-rejection',
        ...sourceRejection,
        code: 'WORKSHOP_TAVERN_APPLY_PLAN_UNMANAGED_SOURCE_EVIDENCE_MISSING',
      }],
    }));
    expect(withheld.capabilities).toEqual({ repair: false, tavernApply: null });

    const ready = project([], true);
    expect(ready.graph.verdict.verdict).toBe('valid-with-warnings');
    expect(ready.graph.verdict.diagnosticCodes).not.toContain(code);
    expect(ready.capabilities.tavernApply).toEqual({ mode: 'source-target' });
    // Ordinary files never apply, and unhydrated evidence has not been preflighted.
    for (const unplanned of [project(null, false), project([], false, null)]) {
      expect(unplanned.graph.verdict.verdict).toBe('valid-with-warnings');
      expect(unplanned.graph.verdict.diagnosticCodes).not.toContain(code);
      expect(unplanned.capabilities.tavernApply).toBeNull();
    }
  });

  it('blocks the verdict when the complete Tavern apply plan is rejected', () => {
    const actual = characterActual();
    const closure = {
      status: 'complete',
      registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
      releases: [],
      withdrawn: [],
      usage: { releases: 0, entries: 0, releaseDocumentBytes: 0 },
    } as unknown as Parameters<typeof createLocalPreviewProjectionV1>[0]['closure'];
    const rejection = {
      reason: 'preserved-regex-id-mismatch',
      packageId: SOURCE_ID,
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aba',
    } as const;
    const preflight = () => rejection;
    const project = (
      tavernSourcePlanReady: boolean,
      preflightTavernApplyPlan: () => typeof rejection | null = preflight,
    ) => createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: [],
      tavernSourcePlanRejection: tavernSourcePlanReady
        ? null
        : { reason: 'source-entry-inventory-incomplete', packageId: SOURCE_ID, entryId: null },
      preflightTavernApplyPlan,
      missingActualReason: 'pending-card-context',
    });

    const rejected = project(true);
    expect(rejected.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(rejected.graph.verdict.diagnosticCodes).toContain('TAVERN_APPLY_PLAN_INVALID');
    expect(rejected.overlay.state).toBe('blocked');
    expect(rejected.overlay.items).toContainEqual(expect.objectContaining({
      code: 'TAVERN_APPLY_PLAN_INVALID',
      severity: 'blocked',
      details: [{
        kind: 'tavern-apply-rejection',
        ...rejection,
        code: 'WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
      }],
    }));
    expect(rejected.capabilities.tavernApply).toBeNull();

    const planned = project(true, () => null);
    expect(planned.graph.verdict.verdict).toBe('valid-with-warnings');
    expect(planned.graph.verdict.diagnosticCodes).not.toContain('TAVERN_APPLY_PLAN_INVALID');
    expect(planned.capabilities.tavernApply).toEqual({ mode: 'source-target' });

    // An unready source already blocks, and reports only its own finding.
    const unverified = project(false);
    expect(unverified.graph.verdict.diagnosticCodes).toEqual(
      expect.arrayContaining(['TAVERN_APPLY_SOURCE_UNVERIFIED']),
    );
    expect(unverified.graph.verdict.diagnosticCodes).not.toContain('TAVERN_APPLY_PLAN_INVALID');
  });

  it('exposes removal-only apply only for ledger-backed unsupported removes', () => {
    const sourceEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789aba';
    const targetEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abb';
    const actual = deepFreezeLocalPreviewValue({
      ...unsupportedActual(),
      packages: [actualPackage(SOURCE_ID), actualPackage(TARGET_ID)].map(
        (pkg) => pkg.id === SOURCE_ID || pkg.id === TARGET_ID
          ? {
              ...pkg,
              entries: [{
                entryId: pkg.id === SOURCE_ID ? sourceEntryId : targetEntryId,
                kind: 'regex' as const,
                enabled: true,
                effectiveEnabled: null,
                defaultEnabled: true,
                bindingStatus: 'recognized' as const,
                diagnostics: [],
              }],
            }
          : pkg,
      ),
    }) as LocalPreviewActualStateV1;
    const baseline = createLocalPreviewProposalStateV1(actual);
    const project = (
      packageId: string,
      tavernInstallationPackageIds: readonly string[] | null,
      proposalState: LocalPreviewProposalStateV1 = baseline,
      actualState: LocalPreviewActualStateV1 = actual,
      packageContent: ReadonlyMap<
        string,
        LocalPreviewPackageContentInventoryV1
      > = new Map(),
    ) => createLocalPreviewProjectionV1({
      registryIndex: index(),
      actual: actualState,
      proposalState,
      closure: null,
      packageContent,
      packageIntents: new Map([[packageId, {
        operation: 'remove' as const,
        version: null,
      }]]),
      sessionRevision: 2,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds,
      tavernSourcePlanRejection: { reason: 'source-evidence-unavailable', packageId: null, entryId: null },
      missingActualReason: 'pending-card-context',
    });

    expect(project(SOURCE_ID, [SOURCE_ID, TARGET_ID]).capabilities.tavernApply)
      .toEqual({
        mode: 'package-removal',
        removePackageIds: [SOURCE_ID],
      });
    expect(project(SOURCE_ID, null).capabilities.tavernApply).toBeNull();
    expect(project(MISSING_ID, [SOURCE_ID, TARGET_ID]).capabilities.tavernApply)
      .toBeNull();

    const retainedBodyRestore: LocalPreviewPackageContentInventoryV1 = {
      schemaVersion: 1,
      packageId: TARGET_ID,
      version: '1.0.0',
      availability: 'available',
      entries: [{
        detailId: targetEntryId,
        entryId: targetEntryId,
        kind: 'regex',
        title: 'Retained package entry',
        actualContentStatus: 'modified-package-content',
        proposedContentStatus: 'exact',
        contentChangedFromActual: true,
        actualEnabled: true,
        proposedEnabled: true,
        defaultEnabled: true,
        switchChangedFromActual: false,
        diagnostics: [{
          code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
          effect: 'warning',
        }],
      }],
    };
    expect(project(
      SOURCE_ID,
      [SOURCE_ID, TARGET_ID],
      baseline,
      actual,
      new Map([[`${TARGET_ID}\u00001.0.0`, retainedBodyRestore]]),
    ).capabilities.tavernApply).toBeNull();
    const retainedSwitchChange: LocalPreviewPackageContentInventoryV1 = {
      ...retainedBodyRestore,
      entries: retainedBodyRestore.entries.map((entry) => ({
        ...entry,
        proposedContentStatus: entry.actualContentStatus,
        contentChangedFromActual: false,
        proposedEnabled: false,
        switchChangedFromActual: true,
      })),
    };
    expect(project(
      SOURCE_ID,
      [SOURCE_ID, TARGET_ID],
      baseline,
      actual,
      new Map([[`${TARGET_ID}\u00001.0.0`, retainedSwitchChange]]),
    ).capabilities.tavernApply).toBeNull();

    const blockedActual = deepFreezeLocalPreviewValue({
      ...actual,
      packages: actual.packages.map((pkg) => pkg.id === SOURCE_ID
        ? {
            ...pkg,
            diagnostics: [{
              code: 'PACKAGE_RELEASE_ENTRY_MISSING' as const,
              effect: 'blocking' as const,
            }],
          }
        : pkg),
    }) as LocalPreviewActualStateV1;
    expect(project(
      SOURCE_ID,
      [SOURCE_ID, TARGET_ID],
      createLocalPreviewProposalStateV1(blockedActual),
      blockedActual,
    ).capabilities.tavernApply).toBeNull();

    const changed = applyLocalPreviewDirectSwitchActionV1(baseline, {
      actionId: 'change-alongside-removal',
      action: {
        kind: 'set-owner-activation',
        target: { kind: 'package', id: SOURCE_ID },
        enabled: false,
      },
    });
    expect(project(
      SOURCE_ID,
      [SOURCE_ID, TARGET_ID],
      changed,
    ).capabilities.tavernApply).toBeNull();
  });
});

describe('local preview projection closure counters', () => {
  it('carries the verified closure counters and stays null without a closure', () => {
    const actual = characterActual();
    const input = {
      registryIndex: characterIndex(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      tavernSourcePlanRejection: null,
      missingActualReason: 'pending-card-context',
    } as const;
    const usage = { releases: 12, entries: 345, releaseDocumentBytes: 6_789 };

    expect(createLocalPreviewProjectionV1({ ...input, closure: null }).closure)
      .toBeNull();
    expect(createLocalPreviewProjectionV1({
      ...input,
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
        releases: [],
        withdrawn: [],
        usage,
      } as unknown as Parameters<typeof createLocalPreviewProjectionV1>[0]['closure'],
    }).closure).toEqual(usage);
  });
});
