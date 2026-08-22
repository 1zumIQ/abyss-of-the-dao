import { describe, expect, it } from 'vitest';

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewDiffV1,
  createLocalPreviewProposalStateV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewPackageContentInventoryV1,
} from '@/modules/local-preview/domain';

import {
  createLocalPreviewGraphViewModelV1,
  type LocalPreviewGraphViewModelV1,
} from './graph';
import { createLocalPreviewInteractionProjectionV1 } from './interaction';

const PACKAGE_ID = 'dlc:daoyuan.interaction-test';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const LEGACY_COMPONENT_ID = 'daoyuan.regex.legacy_character_injection';
const WORKSHOP_COMPONENT_ID = 'daoyuan.regex.workshop_character_injection';
const LEGACY_REGEX_ENTRY_ID = 'daoyuan.regex.pool_1';
const WORKSHOP_REGEX_ENTRY_ID = 'daoyuan.regex.pool_1.workshop';

function actual(
  availability: 'available' | 'withdrawn' = 'available',
): LocalPreviewActualStateV1 {
  return {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    cardContext: 'exact',
    coreVersion: '51.0.0',
    cardManifestHash: `sha256:${'a'.repeat(64)}`,
    closureStatus: availability === 'withdrawn'
      ? 'unverified-withdrawn'
      : 'complete',
    components: [],
    packages: [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      selectedRelease: {
        version: VERSION,
        artifactSha256: `sha256:${'b'.repeat(64)}`,
        availability,
      },
      observedReleases: [{
        version: VERSION,
        artifactSha256: `sha256:${'b'.repeat(64)}`,
        availability,
      }],
      enabled: true,
      entries: [{
        entryId: ENTRY_ID,
        kind: availability === 'withdrawn' ? 'worldbook' : 'character',
        enabled: false,
        defaultEnabled: availability === 'withdrawn' ? null : true,
        bindingStatus: availability === 'withdrawn'
          ? 'unverified-withdrawn'
          : 'recognized',
        diagnostics: [],
      }],
      diagnostics: [],
    }],
    diagnostics: [],
  };
}

function graph(
  availability: 'available' | 'withdrawn' = 'available',
): LocalPreviewGraphViewModelV1 {
  return {
    nodes: [{
      nodeId: `package:${PACKAGE_ID}`,
      kind: 'package',
      ownerId: PACKAGE_ID,
      packageType: 'dlc',
      title: '交互测试包',
      required: false,
      membership: { actual: true, proposed: true },
      versions: { actual: VERSION, proposed: VERSION },
      enabled: { actual: true, proposed: true },
      activity: { actual: 'active', proposed: 'active' },
      availability: { actual: availability, proposed: availability },
      change: 'preserved',
      applicationEffect: 'none',
      changedEntryCount: 0,
      hardPinned: false,
      hardExcluded: false,
      provenance: 'actual',
      attention: availability === 'withdrawn' ? 'blocked' : 'none',
      blocked: availability === 'withdrawn',
      diagnosticCodes: [],
      statusTokens: ['actual', 'proposed'],
      statusLabels: ['已安装'],
      accessibleText: '交互测试包，已安装',
    }],
    edges: [],
    unresolvedRelations: [],
    inactiveComponents: [],
    verdict: {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
      diagnosticCodes: [],
    },
    summary: {
      nodeCount: 1,
      edgeCount: 0,
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      conflictNodes: 0,
      blockedNodes: availability === 'withdrawn' ? 1 : 0,
      unresolvedRelations: 0,
      accessibleText: '依赖图共 1 个节点',
    },
  };
}

function contentInventory(): LocalPreviewPackageContentInventoryV1 {
  return {
    schemaVersion: 1,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    entries: [{
      detailId: ENTRY_ID,
      entryId: ENTRY_ID,
      kind: 'character',
      title: '交互测试条目',
      actualContentStatus: 'modified-package-content',
      proposedContentStatus: 'modified-package-content',
      contentChangedFromActual: false,
      actualEnabled: false,
      proposedEnabled: false,
      defaultEnabled: true,
      switchChangedFromActual: false,
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
        effect: 'warning',
      }],
    }],
  };
}

function actualWithVerifiedAlternative(): LocalPreviewActualStateV1 {
  const component = (
    id: string,
    role: 'source' | 'generated',
    selected: boolean,
  ) => ({
    kind: 'component' as const,
    id,
    version: '5.3.0',
    required: false,
    enabled: selected,
    implementation: {
      sourceComponentId: LEGACY_COMPONENT_ID,
      generatedComponentId: WORKSHOP_COMPONENT_ID,
      role,
      observation: {
        kind: 'reviewed' as const,
        componentId: LEGACY_COMPONENT_ID,
      },
    },
    entries: [{
      entryId: role === 'source'
        ? LEGACY_REGEX_ENTRY_ID
        : WORKSHOP_REGEX_ENTRY_ID,
      kind: 'regex' as const,
      enabled: true,
      defaultEnabled: true,
      bindingStatus: selected ? 'exact' as const : 'alternative' as const,
      implementationPeerEntryId: role === 'source'
        ? WORKSHOP_REGEX_ENTRY_ID
        : LEGACY_REGEX_ENTRY_ID,
      diagnostics: [],
    }],
    diagnostics: [],
  });
  return {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    closureStatus: 'complete',
    components: [
      component(LEGACY_COMPONENT_ID, 'source', true),
      component(WORKSHOP_COMPONENT_ID, 'generated', false),
    ],
    packages: [],
    diagnostics: [],
  };
}

function actualWithCustomModification(): LocalPreviewActualStateV1 {
  const baseline = actualWithVerifiedAlternative();
  const diagnostic = {
    code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const,
    effect: 'warning' as const,
  };
  return {
    ...baseline,
    components: baseline.components.map((component) => ({
      ...component,
      enabled: null,
      implementation: component.implementation === null
        || component.implementation === undefined
        ? null
        : {
            ...component.implementation,
            observation: { kind: 'custom' as const },
          },
      entries: component.entries.map((entry) => ({
        ...entry,
        bindingStatus: 'modified' as const,
        diagnostics: component.implementation?.role === 'source'
          ? [diagnostic]
          : [],
      })),
      diagnostics: component.implementation?.role === 'source'
        ? [diagnostic]
        : [],
    })),
    diagnostics: [diagnostic],
  };
}

function componentGraph(
  ownerId: string,
  enabled: Readonly<{ actual: boolean | null; proposed: boolean | null }>,
): LocalPreviewGraphViewModelV1 {
  return {
    ...graph(),
    nodes: [{
      ...graph().nodes[0]!,
      nodeId: `component:${ownerId}`,
      kind: 'component',
      ownerId,
      packageType: null,
      title: 'Workshop 角色池注入',
      versions: { actual: '5.3.0', proposed: '5.3.0' },
      enabled,
      activity: {
        actual: enabled.actual === null
          ? 'unverified'
          : enabled.actual ? 'active' : 'inactive',
        proposed: enabled.proposed === null
          ? 'unverified'
          : enabled.proposed ? 'active' : 'inactive',
      },
      availability: { actual: null, proposed: null },
      change: enabled.actual === enabled.proposed
        ? 'preserved'
        : 'settings-changed',
      statusLabels: ['已调整'],
      accessibleText: 'Workshop 角色池注入，已调整',
    }],
  };
}

describe('local preview interaction projection', () => {
  it('projects bounded switch and content capabilities without raw bodies', () => {
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(actual()),
      graph: graph(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        contentInventory(),
      ]]),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      editable: true,
      packageType: 'dlc',
      versions: { installed: VERSION, next: VERSION },
      canResetSwitchDefaults: true,
      canRestoreAllOriginal: true,
      contentStatus: 'modified',
      entries: [{
        entryId: ENTRY_ID,
        title: '交互测试条目',
        editable: true,
        canResetSwitchDefault: true,
        content: {
          installedStatus: 'modified',
          nextStatus: 'modified',
          detailAvailable: true,
          canRestoreOriginal: true,
        },
      }],
    });
    expect(JSON.stringify(projection)).not.toContain('sourceIndex');
    expect(JSON.stringify(projection)).not.toContain('raw');
    expect(JSON.stringify(projection)).not.toContain('locator');
  });

  it('falls back to a null title when the inventory label is missing or empty', () => {
    const emptyLabelInventory = {
      ...contentInventory(),
      entries: contentInventory().entries.map((entry) => ({
        ...entry,
        title: '',
      })),
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(actual()),
      graph: graph(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        emptyLabelInventory,
      ]]),
      readOnly: false,
    });

    expect(projection.nodes[0]?.entries[0]).toMatchObject({
      entryId: ENTRY_ID,
      title: null,
    });
  });

  it('resolves titles from the proposed version inventory for uninstalled previews', () => {
    const proposedOnlyGraph: LocalPreviewGraphViewModelV1 = {
      ...graph(),
      nodes: [{
        ...graph().nodes[0]!,
        versions: { actual: null, proposed: VERSION },
        membership: { actual: false, proposed: true },
      }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(actual()),
      graph: proposedOnlyGraph,
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        contentInventory(),
      ]]),
      readOnly: false,
    });

    expect(projection.nodes[0]?.entries[0]).toMatchObject({
      entryId: ENTRY_ID,
      title: '交互测试条目',
    });
  });

  it('keeps withdrawn content unverified and non-restorable', () => {
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(actual('withdrawn')),
      graph: graph('withdrawn'),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      editable: false,
      canRestoreAllOriginal: false,
      contentStatus: 'unverified-withdrawn',
      entries: [{
        editable: false,
        content: {
          installedStatus: 'unverified-withdrawn',
          nextStatus: 'unverified-withdrawn',
          detailAvailable: false,
          canRestoreOriginal: false,
        },
      }],
    });
  });

  it('turns every mutation capability off after snapshot expiry', () => {
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(actual()),
      graph: graph(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        contentInventory(),
      ]]),
      readOnly: true,
    });

    expect(projection.readOnly).toBe(true);
    expect(projection.nodes[0]).toMatchObject({
      editable: false,
      canResetSwitchDefaults: false,
      canRestoreAllOriginal: false,
      entries: [{
        editable: false,
        canResetSwitchDefault: false,
        content: { canRestoreOriginal: false },
      }],
    });
  });

  it('projects a verified implementation alternative as an exact planned replacement', () => {
    const state = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(actualWithVerifiedAlternative()),
      {
        actionId: 'select-workshop-implementation',
        action: {
          kind: 'set-node-enabled',
          target: { kind: 'component', id: WORKSHOP_COMPONENT_ID },
          enabled: true,
        },
      },
    );

    const projection = createLocalPreviewInteractionProjectionV1({
      state,
      graph: componentGraph(WORKSHOP_COMPONENT_ID, {
        actual: false,
        proposed: true,
      }),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      contentStatus: 'alternative',
      entries: [{
        content: {
          installedStatus: 'alternative',
          nextStatus: 'exact',
          changedFromInstalled: true,
        },
        accessibleText: expect.stringMatching(
          /当前使用另一实现.*调整后与原版一致/u,
        ),
      }],
    });
  });

  it('shows a custom implementation member as an editable local modification', () => {
    const state = createLocalPreviewProposalStateV1(actualWithCustomModification());
    const actualGraph = createLocalPreviewGraphViewModelV1({
      state,
      diff: createLocalPreviewDiffV1(state),
      verdict: {
        status: 'no-verdict',
        verdict: null,
        reason: 'resolution-incomplete',
        diagnosticCodes: ['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'],
      },
    });
    expect(actualGraph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      LEGACY_COMPONENT_ID,
    ]);

    const projection = createLocalPreviewInteractionProjectionV1({
      state,
      graph: actualGraph,
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      contentStatus: 'modified',
      entries: [{
        editable: true,
        content: {
          installedStatus: 'modified',
          nextStatus: 'modified',
          changedFromInstalled: false,
        },
        accessibleText: expect.stringContaining('有本地修改'),
      }],
    });
  });

  it('keeps an unavailable physical implementation visible but uneditable', () => {
    const locatorDiagnostic = {
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' as const,
      effect: 'warning' as const,
    };
    const unknownActual: LocalPreviewActualStateV1 = {
      ...actualWithCustomModification(),
      components: actualWithCustomModification().components.map((component) => ({
        ...component,
        implementation: component.implementation === null
          || component.implementation === undefined
          ? null
          : {
              ...component.implementation,
              observation: { kind: 'unavailable' as const },
            },
        entries: component.entries.map((entry) => ({
          ...entry,
          enabled: null,
          bindingStatus: 'ambiguous' as const,
          diagnostics: component.implementation?.role === 'source'
            ? [locatorDiagnostic]
            : [],
        })),
        diagnostics: component.implementation?.role === 'source'
          ? [locatorDiagnostic]
          : [],
      })),
      diagnostics: [locatorDiagnostic],
    };
    const state = createLocalPreviewProposalStateV1(unknownActual);
    const actualGraph = createLocalPreviewGraphViewModelV1({
      state,
      diff: createLocalPreviewDiffV1(state),
      verdict: {
        status: 'no-verdict',
        verdict: null,
        reason: 'resolution-incomplete',
        diagnosticCodes: ['CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'],
      },
    });
    expect(actualGraph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      LEGACY_COMPONENT_ID,
    ]);
    const projection = createLocalPreviewInteractionProjectionV1({
      state,
      graph: actualGraph,
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      contentStatus: 'unverified',
      entries: [{
        editable: false,
        content: {
          installedStatus: 'unverified',
          nextStatus: 'unverified',
          changedFromInstalled: false,
        },
        accessibleText: expect.stringContaining('内容无法确认'),
      }],
    });
  });
});
