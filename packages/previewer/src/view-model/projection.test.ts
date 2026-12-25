import { commitDirectSwitch } from '../../testing/proposal-actions';
import { createTestReplacementRegex, createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it } from 'vitest';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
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
import {
  compareLocalPreviewReplacements,
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementAnalysis,
  type LocalPreviewReplacementPreview,
} from '@daoyuan/previewer/domain/replacements';

import { createLocalPreviewInteractionReader } from './interaction';
import { localPreviewProjectionSchemaV1 } from './projection-schema';
import { localPreviewOverlayCopyStateV1 } from './overlay-summary';
import { createLocalPreviewProjectionV1 } from './projection';

const CORE_ID = 'daoyuan.core';
const SOURCE_ID = 'dlc:daoyuan.history_source';
const TARGET_ID = 'dlc:daoyuan.history_target';
const MISSING_ID = 'dlc:daoyuan.history_missing';
const LEGACY_INJECTION_ID = 'daoyuan.regex.legacy_character_injection';
const WORKSHOP_INJECTION_ID = 'daoyuan.regex.workshop_character_injection';
const CHARACTER_POOL_DLC_ID = 'dlc:daoyuan.workshop_character_pool';
const CHARACTER_MOD_ID = 'mod:daoyuan.character_dependency';
const INELIGIBLE_MOD_ID = 'mod:daoyuan.ineligible_realms';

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
    core: null,
    packages: [actualPackage(SOURCE_ID), actualPackage(TARGET_ID)],
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  }) as LocalPreviewActualStateV1;
}

/** An exact 5.3.0 card: its one core, no packages. */
function characterActual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete',
    core: {
      kind: 'core',
      id: CORE_ID,
      version: '5.3.0',
      entries: [],
      entryGroups: [],
      diagnostics: [],
    },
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
          // A historical dependency on the injection component reads as one on the character pool DLC.
          dependencies: { [WORKSHOP_INJECTION_ID]: '^5.3.0' },
          conflicts: characterModConflicts,
        }],
      }, {
        packageId: TARGET_ID,
        type: 'dlc',
        availability: 'available',
        publisher: null,
        releases: [{
          version: '1.0.0',
          displayName: '历史目标',
          availability: 'available',
          artifact: { sha256: 'a'.repeat(64) },
          dependencies: {},
          conflicts: {},
        }],
      }, {
        packageId: INELIGIBLE_MOD_ID,
        type: 'mod',
        availability: 'available',
        publisher: null,
        releases: [{
          version: '1.0.0',
          displayName: '旧境界扩展',
          availability: 'available',
          artifact: { sha256: 'a'.repeat(64) },
          dependencies: {},
          // A conflict on a card component makes this exact release ineligible, whatever its range.
          conflicts: { 'daoyuan.unknown.immortal': '<5.0.0' },
        }],
      }],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

describe('local preview projection historical diagnostics', () => {
  it.each(['TAVERN_COMPONENT_SELECTION_INVALID', 'TAVERN_COMPONENT_SELECTION_RESET'] as const)(
    '%s only warns: an earlier selection record never blocks apply or changes switches', (code) => {
      const actual = { ...characterActual(), diagnostics: [{ code, effect: 'warning' as const }] };
      const projection = createLocalPreviewProjectionV1({
        registryIndex: characterIndex(), actual,
        proposalState: createLocalPreviewProposalStateV1(actual),
        closure: {
          status: 'complete',
          registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
          releases: [], withdrawn: [],
          usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
        },
        packageContent: new Map(), packageIntents: new Map(),
        sessionRevision: 1, checking: false, readOnly: false,
        tavernInstallationPackageIds: [],
        missingActualReason: 'pending-card-context',
      });
      expect(projection.overlay.items).toContainEqual(expect.objectContaining({ code, severity: 'warning' }));
      expect(projection.capabilities.tavernApply).not.toBeNull();
      expect(projection.diff.summary.hasChanges).toBe(false);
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
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
        releases: [], withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
      packageContent: new Map(), packageIntents: new Map(),
      sessionRevision: 1, checking: false, readOnly: false,
      tavernInstallationPackageIds: [],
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
      tavernInstallationPackageIds: [],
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

    // The page takes the projection as sent, so this schema is what keeps private fields from it.
    expect(localPreviewProjectionSchemaV1.parse({
      ...projection,
      privateCandidate: 'PRIVATE_CANDIDATE',
      graph: {
        ...projection.graph,
        privateBody: 'PRIVATE_BODY',
        nodes: projection.graph.nodes.map((node) => ({ ...node, raw: 'PRIVATE_ENTRY' })),
      },
    })).toEqual(projection);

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

  it('projects the card as its one required core, never as components', () => {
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
      missingActualReason: 'pending-card-context',
    });

    expect(projection.kind).toBe('actual-only');
    expect(projection.graph.nodes).toEqual([expect.objectContaining({
      nodeId: `core:${CORE_ID}`,
      kind: 'core',
      ownerId: CORE_ID,
      label: { kind: 'core' },
      required: true,
      canChangeMembership: false,
      packageType: null,
    })]);
    expect(projection.graph.replacements).toEqual([]);
    expect(projection.diff).toMatchObject({
      groups: [],
      summary: { hasChanges: false },
    });
  });

  it('reads a historical dependency on the injection component as one on the character pool DLC, blocked while it is missing', () => {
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
          kind: 'dependency' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersions: ['1.0.0'],
          targetNodeId: CHARACTER_POOL_DLC_ID,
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
      missingActualReason: 'pending-card-context',
    });
    const missingDependency = projection.graph.unresolvedRelations.find((relation) => (
      relation.kind === 'dependency'
      && relation.declaredByNodeId === `package:${CHARACTER_MOD_ID}`
      && relation.targetOwnerId === CHARACTER_POOL_DLC_ID
    ));

    expect(projection.kind).toBe('resolved');
    expect(projection.capabilities.repair).toBe(false);
    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection.overlay).toMatchObject({
      state: 'blocked',
    });
    expect(projection.overlay.items.find(({ code }) => (
      code === 'DEPENDENCY_UNSATISFIABLE'
    ))).toMatchObject({
      explanations: [
        {
          kind: 'dependency',
          source: { label: { kind: 'named', name: '角色扩展' } },
          sourceVersions: { items: ['1.0.0'], total: 1 },
          target: { label: { kind: 'injection' } },
          ranges: { items: ['^5.3.0'], total: 1 },
          matchingVersions: { items: [], total: 0 },
          targetRemoved: false,
        },
      ],
    });
    expect(missingDependency).toMatchObject({ attention: 'blocked', targetKind: 'package', ranges: { proposed: '^5.3.0' } });
    // Never a second core constraint for the mapped dependency.
    expect(projection.graph.edges.some(({ sourceNodeId, targetNodeId }) => (
      sourceNodeId === `package:${CHARACTER_MOD_ID}` && targetNodeId === `core:${CORE_ID}`
    ))).toBe(false);
  });

  it('keeps conflict highlights inside the conflict reason subset', () => {
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      packages: [actualPackage(TARGET_ID)],
    }) as LocalPreviewActualStateV1;
    const initial = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...initial,
      packages: [...initial.packages, {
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
          kind: 'dependency' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersions: ['1.0.0'],
          targetNodeId: CHARACTER_POOL_DLC_ID,
          ranges: ['^5.3.0'],
          allowedVersions: [],
        }, {
          kind: 'conflict' as const,
          sourceNodeId: CHARACTER_MOD_ID,
          sourceVersion: '1.0.0',
          targetNodeId: TARGET_ID,
          range: '^1.0.0',
          targetVersions: ['1.0.0'],
        }],
      },
    });

    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex({ [TARGET_ID]: '^1.0.0' }),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      missingActualReason: 'pending-card-context',
    });
    const conflictEdge = projection.graph.edges.find((edge) => (
      edge.kind === 'conflict'
      && new Set([edge.sourceNodeId, edge.targetNodeId]).has(
        `package:${CHARACTER_MOD_ID}`,
      )
      && new Set([edge.sourceNodeId, edge.targetNodeId]).has(
        `package:${TARGET_ID}`,
      )
    ));
    const conflictItem = projection.overlay.items.find(({ code }) => (
      code === 'DEPENDENCY_CONFLICT'
    ));

    expect(conflictItem?.edgeIds).toEqual([conflictEdge?.edgeId]);
    expect(projection.overlay.state).toBe('conflict');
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
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection.overlay).toMatchObject({
      state: 'blocked',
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
    const proposalState = commitDirectSwitch(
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
      .toMatchObject({ attention: 'conflict' });
    expect(coreRelation).toMatchObject({ attention: 'warning' });
    expect(missingRelation).toMatchObject({ attention: 'blocked' });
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
      missingActualReason: 'pending-card-context',
    });

    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'valid-with-warnings',
    });
    expect(projection.capabilities.tavernApply).toBeNull();
  });

  it('checks the target after an installed release absent from the Registry is removed', () => {
    const missingRelease = { code: 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT', effect: 'no-verdict' } as const;
    const actual = {
      ...characterActual(),
      closureStatus: 'incomplete' as const,
      packages: [{ ...actualPackage(SOURCE_ID), diagnostics: [missingRelease] }],
      diagnostics: [missingRelease],
    };
    const baseline = createLocalPreviewProposalStateV1(actual);
    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(), actual,
      proposalState: {
        ...baseline,
        packages: [],
        hardExclusions: [SOURCE_ID],
        resolution: { status: 'resolved', diagnosticCodes: [], incompleteReason: null },
      },
      closure: {
        status: 'complete',
        registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
        releases: [], withdrawn: [],
        usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
      },
      packageContent: new Map(),
      packageIntents: new Map([[SOURCE_ID, { operation: 'remove', version: null }]]),
      sessionRevision: 1, checking: false, readOnly: false,
      tavernInstallationPackageIds: [SOURCE_ID],
      preflightTavernApplyPlan: () => null,
      missingActualReason: 'pending-card-context',
    });

    expect(projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
    expect(projection.graph.verdict.diagnosticCodes).not.toContain(missingRelease.code);
  });

  describe('Tavern save preflight', () => {
    const closure = {
      status: 'complete',
      registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
      releases: [],
      withdrawn: [],
      usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
    } as const;

    function project(overrides: Partial<Parameters<typeof createLocalPreviewProjectionV1>[0]> = {}) {
      const actual = characterActual();
      return createLocalPreviewProjectionV1({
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
        preflightTavernApplyPlan: () => null,
        missingActualReason: 'pending-card-context',
        ...overrides,
      });
    }

    it.each([
      {
        code: 'TAVERN_APPLY_SOURCE_UNVERIFIED',
        reason: 'unmanaged-source-evidence-missing',
        entryId: null,
        errorCode: 'WORKSHOP_TAVERN_APPLY_PLAN_UNMANAGED_SOURCE_EVIDENCE_MISSING',
      },
      {
        code: 'TAVERN_APPLY_PLAN_INVALID',
        reason: 'preserved-regex-id-mismatch',
        entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aba',
        errorCode: 'WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
      },
    ] as const)('blocks saving and reports $code with its affected content', ({ code, reason, entryId, errorCode }) => {
      const rejection = { reason, packageId: SOURCE_ID, entryId };
      const projection = project({ preflightTavernApplyPlan: () => ({ code, rejection }) });

      expect(projection.capabilities.tavernApply).toBeNull();
      expect(projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
      expect(projection.overlay.items).toContainEqual(expect.objectContaining({
        code,
        severity: 'blocked',
        nodeIds: [],
        details: [{ kind: 'tavern-apply-rejection', ...rejection, code: errorCode }],
      }));
    });

    it('admits a verified Tavern plan', () => {
      expect(project().capabilities.tavernApply).toEqual({ mode: 'source-target' });
    });

    it.each([
      ['a file import', { tavernInstallationPackageIds: null }],
      ['a Tavern snapshot before hydration', { closure: null }],
    ] as const)('does not advertise saving for %s', (_label, overrides) => {
      const projection = project({
        ...overrides,
        preflightTavernApplyPlan: () => { throw new Error('Cannot build a plan without Tavern input and evidence'); },
      });
      expect(projection.capabilities.tavernApply).toBeNull();
    });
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
        entryId: targetEntryId,
        kind: 'regex',
        title: 'Retained package entry',
        actualContentStatus: 'modified-package-content',
        proposedContentStatus: 'exact',
        canRestoreOriginal: false,
        contentChangedFromActual: true,
        actualEnabled: true,
        proposedEnabled: true,
        defaultEnabled: true,
        switchChangedFromActual: false,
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
        canRestoreOriginal: true,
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
      diagnostics: [
        ...actual.diagnostics,
        { code: 'PACKAGE_RELEASE_ENTRY_MISSING' as const, effect: 'blocking' as const },
      ],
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

    const changed = commitDirectSwitch(baseline, {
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

describe('local preview projection of historical releases and in-place replacements', () => {
  const completeClosure = {
    status: 'complete' as const,
    registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
    releases: [], withdrawn: [],
    usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
  };

  function project(
    actual: LocalPreviewActualStateV1,
    fields: Partial<Parameters<typeof createLocalPreviewProjectionV1>[0]> = {},
  ) {
    return createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual,
      proposalState: createLocalPreviewProposalStateV1(actual),
      closure: completeClosure,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: [],
      missingActualReason: 'pending-card-context',
      ...fields,
    });
  }

  it('shows an installed ineligible release as such, keeps its inventory, blocks apply and lets it be removed', () => {
    const diagnostic = {
      code: 'PACKAGE_RELEASE_INELIGIBLE' as const,
      effect: 'blocking' as const,
      subjects: [{
        kind: 'release-ineligible' as const,
        packageId: INELIGIBLE_MOD_ID,
        version: '1.0.0',
        componentIds: ['daoyuan.unknown.immortal'],
      }],
    };
    const actual = deepFreezeLocalPreviewValue({
      ...characterActual(),
      packages: [{ ...actualPackage(INELIGIBLE_MOD_ID), packageType: 'mod' as const, diagnostics: [diagnostic] }],
      diagnostics: [diagnostic],
    }) as LocalPreviewActualStateV1;
    const projection = project(actual);

    expect(projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
    expect(projection.graph.verdict.diagnosticCodes).toEqual(expect.arrayContaining([
      'PACKAGE_RELEASE_INELIGIBLE',
      'RELEASE_INELIGIBLE',
    ]));
    expect(projection.capabilities.tavernApply).toBeNull();
    // Import never deletes or converts it: the release stays as installed.
    expect(projection.diff.summary.hasChanges).toBe(false);
    expect(projection.graph.nodes.find(({ ownerId }) => ownerId === INELIGIBLE_MOD_ID)).toMatchObject({
      attention: 'blocked',
      canChangeMembership: true,
      membership: { actual: true, proposed: true },
      diagnosticCodes: expect.arrayContaining(['PACKAGE_RELEASE_INELIGIBLE', 'RELEASE_INELIGIBLE']),
    });
    // The conflicting component is named, but it is never a node.
    expect(projection.graph.unresolvedRelations).toContainEqual(expect.objectContaining({
      kind: 'conflict',
      declaredByNodeId: `package:${INELIGIBLE_MOD_ID}`,
      targetKind: 'component',
      targetOwnerId: 'daoyuan.unknown.immortal',
    }));
    const ineligible = { kind: 'release-ineligible', packageId: INELIGIBLE_MOD_ID, version: '1.0.0', componentIds: ['daoyuan.unknown.immortal'], omittedComponentCount: 0 };
    expect(projection.overlay.items.find(({ code }) => code === 'PACKAGE_RELEASE_INELIGIBLE')?.details).toEqual([ineligible]);
    expect(projection.overlay.items.find(({ code }) => code === 'RELEASE_INELIGIBLE')?.details).toEqual([ineligible]);

    const removed = project(actual, {
      packageIntents: new Map([[INELIGIBLE_MOD_ID, { operation: 'remove', version: null }]]),
    });
    expect(removed.graph.nodes.some(({ ownerId }) => ownerId === INELIGIBLE_MOD_ID)).toBe(false);
    expect(removed.diff.groups).toContainEqual(expect.objectContaining({
      groupId: 'removed',
      items: [expect.objectContaining({ ownerId: INELIGIBLE_MOD_ID })],
    }));
    expect(removed.overlay.items.map(({ code }) => code)).not.toContain('RELEASE_INELIGIBLE');
  });

  const poolTarget = { packageId: CORE_ID, entryId: 'daoyuan.regex.pool_1' } as const;
  const patchA = { packageId: TARGET_ID, version: '1.0.0', entryId: 'entry_patch_a' } as const;
  const patchB = { packageId: TARGET_ID, version: '1.0.0', entryId: 'entry_patch_b' } as const;

  function replacementActual(): LocalPreviewActualStateV1 {
    const base = characterActual();
    return deepFreezeLocalPreviewValue({
      ...base,
      core: {
        ...base.core!,
        entries: [{
          entryId: poolTarget.entryId,
          kind: 'regex',
          enabled: true,
          // A card file has no captured Regex execution gates.
          effectiveEnabled: null,
          defaultEnabled: true,
          bindingStatus: 'exact',
          diagnostics: [],
        }],
      },
      packages: [actualPackage(TARGET_ID)],
    }) as LocalPreviewActualStateV1;
  }

  function analysis(expected = { findRegex: 'a', replaceString: 'patched' }): LocalPreviewReplacementAnalysis {
    return {
      targets: [{
        target: poolTarget, kind: 'regex', ownerVersion: '5.3.0', declarations: [patchA, patchB],
        status: 'merged', content: { ...createTestReplacementRegex().regexContent, ...expected },
        changes: [{ pointer: '/replaceString', contributors: [patchA, patchB] }],
      }],
      issues: [],
    };
  }

  function preview({ actual = analysis(), proposed = analysis(), ...fields }: Partial<LocalPreviewReplacementPreview> & {
    actual?: LocalPreviewReplacementAnalysis;
  } = {}): LocalPreviewReplacementPreview {
    return {
      proposed,
      comparisons: compareLocalPreviewReplacements(actual, proposed),
      observed: new Map([[`${CORE_ID}\u0000${poolTarget.entryId}`, 'exact']]),
      restores: new Set(),
      restorable: new Set(),
      ...fields,
    };
  }

  it('blocks a conflict between valid patches before any write, naming the field and every contributor', () => {
    const projection = project(replacementActual(), {
      replacements: preview({
        proposed: {
          targets: [{
            target: poolTarget, kind: 'regex', ownerVersion: '5.3.0', declarations: [patchA, patchB],
            status: 'conflict', content: null, conflicts: [{ pointer: '/replaceString', contributors: [patchA, patchB] }],
          }],
          issues: [],
        },
      }),
    });

    expect(projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
    expect(projection.capabilities.tavernApply).toBeNull();
    expect(projection.graph.replacements).toEqual([expect.objectContaining({
      target: poolTarget,
      ownerNodeId: `core:${CORE_ID}`,
      ownerLabel: { kind: 'core' },
      status: 'conflict',
      change: 'changed',
      declarations: [
        expect.objectContaining({ ...patchA, label: { kind: 'named', name: '历史目标' } }),
        expect.objectContaining({ ...patchB, label: { kind: 'named', name: '历史目标' } }),
      ],
      conflicts: [{ pointer: '/replaceString', contributors: [patchA, patchB] }],
    })]);
    const item = projection.overlay.items.find(({ code }) => code === 'REPLACEMENT_CONFLICT')!;
    expect(item).toMatchObject({ severity: 'blocked' });
    expect(item.nodeIds).toEqual(expect.arrayContaining([`core:${CORE_ID}`, `package:${TARGET_ID}`]));
    expect(item.details).toEqual([{
      kind: 'replacement',
      reason: 'conflict',
      packageId: CORE_ID,
      entryId: poolTarget.entryId,
      ownerVersion: '5.3.0',
      pointer: '/replaceString',
      contributors: [patchA, patchB],
      omittedContributorCount: 0,
    }]);
  });

  it('keeps a bundled replacement and its restore on the physical card row under its signed target', () => {
    const entryId = 'daoyuan.character.桃幽';
    const target = { packageId: SOURCE_ID, entryId };
    const base = replacementActual();
    const actual: LocalPreviewActualStateV1 = {
      ...base,
      core: { ...base.core!, bundleOwners: { [entryId]: target }, installedBuiltinDlcs: [SOURCE_ID],
        entries: [{ ...base.core!.entries[0]!, entryId, kind: 'character', bindingStatus: 'modified' }] },
    };
    const patched: LocalPreviewReplacementAnalysis = {
      targets: [{ target, kind: 'character', ownerVersion: '1.0.0', declarations: [patchA],
        status: 'merged', content: { displayName: '桃幽', images: [], worldbook: createDymodTestWorldbook() }, changes: [] }],
      issues: [],
    };
    const observed = new Map([[localPreviewReplacementTargetKey(target), 'modified' as const]]);
    const projection = project(actual, { replacements: preview({ actual: patched, proposed: patched, observed }) });
    const read = createLocalPreviewInteractionReader({
      state: createLocalPreviewProposalStateV1(actual), graph: projection.graph, packageContent: new Map(), readOnly: false,
    });
    expect(read('core', CORE_ID)?.entries[0]).toMatchObject({
      entryId, replacement: { target, canRestore: true, observation: 'differs' },
    });
    const proposal = createLocalPreviewProposalStateV1(actual);
    const removed = project(actual, {
      proposalState: { ...proposal, packages: proposal.packages.filter(pkg => pkg.id !== target.packageId) },
      replacements: preview({ actual: patched, proposed: { targets: [], issues: [] } }),
    });
    expect(removed.graph.replacements).toMatchObject([{ target, change: 'removed' }]);
    const core = removed.diff.groups.flatMap(group => group.items).find(node => node.kind === 'core');
    expect(core?.entryGroups).toMatchObject([{ groupId: 'content-changed', items: [{ entryId }] }]);
  });

  it('marks a built-in entry whose expected content changes and keeps the same switch', () => {
    const projection = project(replacementActual(), {
      replacements: preview({
        actual: { targets: [], issues: [] },
        observed: new Map([[`${CORE_ID}\u0000${poolTarget.entryId}`, 'modified']]),
      }),
    });

    expect(projection.graph.replacements[0]).toMatchObject({
      status: 'merged',
      change: 'added',
      observation: 'differs',
      canRestore: true,
      restorePending: false,
    });
    const core = projection.diff.groups.flatMap(({ items }) => items).find(({ kind }) => kind === 'core');
    expect(core?.entryGroups).toEqual([{
      groupId: 'content-changed',
      items: [expect.objectContaining({ entryId: poolTarget.entryId, beforeEnabled: true, afterEnabled: true })],
    }]);
  });

  it('shows a patched script as unchanged until its live values are explicitly reset', () => {
    const base = replacementActual();
    const entryId = 'daoyuan.script.counter';
    const key = `${CORE_ID}\u0000${entryId}`;
    const state = {
      ...base,
      core: {
        ...base.core!,
        entries: [{ ...base.core!.entries[0]!, entryId, kind: 'script' as const }],
      },
    };
    const installed: LocalPreviewReplacementAnalysis = {
      targets: [{
        target: { packageId: CORE_ID, entryId }, kind: 'script', ownerVersion: '5.3.0',
        declarations: [patchA], status: 'merged', content: {
          name: 'Counter', enabled: true, content: 'count()', info: '', data: { count: 1 },
          button: { enabled: false, buttons: [] }, export_with: { data: true, button: false },
        },
        changes: [{ pointer: '/data/count', contributors: [patchA] }],
      }],
      issues: [],
    };
    const replacements = preview({
      actual: installed, proposed: installed, observed: new Map([[key, 'runtime-only']]),
    });
    const current = project(state, { replacements });
    expect(current.graph.replacements[0]).toMatchObject({ observation: 'expected', canRestore: true });
    expect(current.diff.summary.hasChanges).toBe(false);
    const reset = project(state, { replacements: { ...replacements, restores: new Set([key]) } });
    expect(reset.graph.replacements[0]).toMatchObject({ restorePending: true, canRestore: false });
    expect(reset.diff.groups.flatMap(group => group.items).find(item => item.kind === 'core')?.entryGroups)
      .toEqual([{ groupId: 'content-changed', items: [expect.objectContaining({ entryId })] }]);
  });

  it('offers restoring local edits only for a differing target without a planned restore, and never read-only', () => {
    const differing = new Map([[`${CORE_ID}\u0000${poolTarget.entryId}`, 'modified' as const]]);
    const planned = project(replacementActual(), {
      replacements: preview({ observed: differing, restores: new Set([`${CORE_ID}\u0000${poolTarget.entryId}`]) }),
    });
    expect(planned.graph.replacements[0]).toMatchObject({ restorePending: true, canRestore: false });
    const readOnly = project(replacementActual(), { readOnly: true, replacements: preview({ observed: differing }) });
    expect(readOnly.graph.replacements[0]).toMatchObject({ canRestore: false });
    // Reordering object fields changes neither the entry diff nor the provider list.
    const matching = project(replacementActual(), {
      replacements: preview({ proposed: analysis({ replaceString: 'patched', findRegex: 'a' }) }),
    });
    expect(matching.graph.replacements[0]).toMatchObject({ observation: 'expected', change: 'preserved', canRestore: false });
    expect(matching.diff.summary.hasChanges).toBe(false);
  });

  it('lists a target that loses its last provider while its owner stays, and drops one whose owner leaves', () => {
    const projection = project(replacementActual(), {
      replacements: preview({ proposed: { targets: [], issues: [] } }),
    });
    expect(projection.graph.replacements).toEqual([expect.objectContaining({
      target: poolTarget,
      status: 'original',
      change: 'removed',
      observation: null,
      canRestore: false,
    })]);

    const packageTarget = { packageId: TARGET_ID, entryId: 'entry_target_lore' };
    const removedEntry = preview({
      actual: { targets: [{ ...analysis().targets[0]!, target: packageTarget }], issues: [] },
      proposed: { targets: [], issues: [] },
    });
    // A retained owner with no remaining target cannot restore that entry.
    expect(project(replacementActual(), { replacements: removedEntry }).graph.replacements).toEqual([]);
    const removedOwner = project(replacementActual(), {
      packageIntents: new Map([[TARGET_ID, { operation: 'remove', version: null }]]),
      replacements: removedEntry,
    });
    expect(removedOwner.graph.replacements).toEqual([]);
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
