import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/registry/domain', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/registry/domain')
  >();
  return { ...actual, requireVerifiedRegistryIndex: (input: unknown) => input };
});

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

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
    enabled: true,
    entries: [],
    diagnostics: [],
  };
}

function unsupportedActual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    cardContext: 'unsupported-card',
    coreVersion: null,
    cardManifestHash: null,
    closureStatus: 'complete',
    components: [],
    packages: [actualPackage(SOURCE_ID), actualPackage(TARGET_ID)],
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  }) as LocalPreviewActualStateV1;
}

function characterActual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete',
    components: [
      { id: CORE_ID, required: true, enabled: true },
      { id: LEGACY_INJECTION_ID, required: false, enabled: true },
      { id: WORKSHOP_INJECTION_ID, required: false, enabled: false },
    ].map((component) => ({
      kind: 'component' as const,
      version: '5.3.0',
      entries: [],
      diagnostics: [],
      ...component,
    })),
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
          displayName: 'Workshop 角色池注入',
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
  it('accepts an unchanged inactive component outside the unified diff', () => {
    const projection = createLocalPreviewProjectionV1({
      registryIndex: characterIndex(),
      actual: characterActual(),
      closure: null,
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: true,
      missingActualReason: 'pending-card-context',
    });

    expect(projection.kind).toBe('actual-only');
    expect(projection.graph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      CORE_ID,
      LEGACY_INJECTION_ID,
    ]);
    expect(projection.graph.inactiveComponents).toEqual([
      expect.objectContaining({
        ownerId: WORKSHOP_INJECTION_ID,
        title: 'Workshop 角色池注入',
      }),
    ]);
    expect(projection.diff).toMatchObject({
      groups: [],
      summary: { hasChanges: false },
    });
  });

  it('keeps disabled dependency evidence blocked without inventing a conflict', () => {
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
        enabled: true,
        entries: [],
        provenance: 'user' as const,
      }],
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: [
          'DEPENDENCY_UNSATISFIABLE' as const,
          'DISABLED_DEPENDENCY_REQUIRED' as const,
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
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      missingActualReason: 'pending-card-context',
    });
    const dependencyEdge = projection.graph.edges.find((edge) => (
      edge.kind === 'dependency'
      && edge.sourceNodeId === `package:${CHARACTER_MOD_ID}`
      && edge.targetNodeId === `component:${WORKSHOP_INJECTION_ID}`
    ));

    expect(projection.kind).toBe('resolved');
    expect(projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
    });
    expect(projection.overlay).toMatchObject({
      state: 'blocked',
      minimumConflict: null,
    });
    expect(dependencyEdge).toBeDefined();
    expect(projection.overlay.items.find(({ code }) => (
      code === 'DISABLED_DEPENDENCY_REQUIRED'
    ))?.edgeIds).toContain(dependencyEdge?.edgeId);
    expect(projection.overlay.highlightedEdgeIds).toContain(dependencyEdge?.edgeId);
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
        enabled: true,
        entries: [],
        provenance: 'user' as const,
      }],
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: [
          'DEPENDENCY_CONFLICT' as const,
          'DEPENDENCY_UNSATISFIABLE' as const,
          'DISABLED_DEPENDENCY_REQUIRED' as const,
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
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      missingActualReason: 'pending-card-context',
    });
    const dependencyEdge = projection.graph.edges.find((edge) => (
      edge.kind === 'dependency'
      && edge.sourceNodeId === `package:${CHARACTER_MOD_ID}`
      && edge.targetNodeId === `component:${WORKSHOP_INJECTION_ID}`
    ));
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

    expect(dependencyEdge).toBeDefined();
    expect(conflictEdge).toBeDefined();
    expect(conflictItem?.edgeIds).toEqual([conflictEdge?.edgeId]);
    expect(conflictItem?.edgeIds).not.toContain(dependencyEdge?.edgeId);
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
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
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
    ))).toMatchObject({
      severity: 'blocked',
      title: '无法确认 Workshop 本地安装',
    });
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
          kind: 'set-node-enabled',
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
      packageIntents: new Map(),
      sessionRevision: 2,
      checking: false,
      readOnly: false,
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
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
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
    expect(projection.overlay).toMatchObject({
      state: 'no-verdict',
      title: '暂时无法检查兼容性',
    });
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
});
