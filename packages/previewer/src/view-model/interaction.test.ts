import { describe, expect, it } from 'vitest';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  createLocalPreviewProposalStateV1,
  rebaseLocalPreviewExactReleaseV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import {
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';

import type { LocalPreviewGraphViewModelV1 } from './graph';
import { createLocalPreviewInteractionProjectionV1 } from './interaction';

const PACKAGE_ID = 'dlc:daoyuan.interaction_test';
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
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '51.0.0',
    cardManifestHash: `sha256:${'a'.repeat(64)}`,
    closureStatus: availability === 'withdrawn'
      ? 'unverified-withdrawn'
      : 'complete',
    availableComponents: [],
    components: [],
    packages: [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      installationOwnership: 'manual',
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
      entries: [{
        entryId: ENTRY_ID,
        kind: availability === 'withdrawn' ? 'worldbook' : 'character',
        enabled: false,
        effectiveEnabled: false,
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
      componentRole: null,
      label: { kind: 'named', name: '交互测试包' },
      publisherName: null,
      required: false,
      canChangeMembership: true,
      membership: { actual: true, proposed: true },
      availableUpdateVersion: null,
      versions: { actual: VERSION, proposed: VERSION },
      runtimeStatus: { actual: 'disabled', proposed: 'disabled' },
      availability: { actual: availability, proposed: availability },
      change: 'preserved',
      changedEntryCount: 0,
      hardPinned: false,
      hardExcluded: false,
      provenance: 'actual',
      attention: availability === 'withdrawn' ? 'blocked' : 'none',
      blocked: availability === 'withdrawn',
      diagnosticCodes: [],
      statusTokens: ['actual', 'proposed'],
      statusLabels: ['installed'],
    }],
    edges: [],
    unresolvedRelations: [],
    componentChoices: [],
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
      componentsToActivate: 0,
      rolePoolSwitches: 0,
      packagesToInstall: 0,
      componentsToDeactivate: 0,
      packagesToUninstall: 0,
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
  const implementation = (
    id: string,
    role: 'source' | 'generated',
  ) => ({
    kind: 'component' as const,
    id,
    version: '5.3.0',
    required: false,
    addressable: true,
    implementation: {
      sourceComponentId: LEGACY_COMPONENT_ID,
      generatedComponentId: WORKSHOP_COMPONENT_ID,
      role,
      observation: {
        kind: 'reviewed' as const,
        componentId: LEGACY_COMPONENT_ID,
      },
    },
  });
  const availableComponents = [
    {
      ...implementation(LEGACY_COMPONENT_ID, 'source'),
      entries: [{
        entryId: LEGACY_REGEX_ENTRY_ID,
        kind: 'regex' as const,
        enabled: true,
        effectiveEnabled: true,
        defaultEnabled: true,
        bindingStatus: 'exact' as const,
        implementationPeerEntryId: WORKSHOP_REGEX_ENTRY_ID,
        diagnostics: [],
      }],
    },
    {
      ...implementation(WORKSHOP_COMPONENT_ID, 'generated'),
      entries: [{
        entryId: WORKSHOP_REGEX_ENTRY_ID,
        kind: 'regex' as const,
        enabled: false,
        effectiveEnabled: false,
        defaultEnabled: true,
        bindingStatus: 'exact' as const,
        implementationPeerEntryId: LEGACY_REGEX_ENTRY_ID,
        diagnostics: [],
      }],
    },
  ];
  const installed = availableComponents[0]!;
  const component = {
    ...installed,
    entries: [{
      ...installed.entries[0]!,
      kind: 'regex' as const,
      enabled: true,
      effectiveEnabled: true,
      defaultEnabled: true,
      bindingStatus: 'exact' as const,
      diagnostics: [],
    }],
    diagnostics: [],
  };
  return {
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
      characterScripts: true,
      scriptExecution: true,
    },
    regexExecution: {
      extensionEnabled: true,
      characterAllowed: true,
      activePreset: null,
    },
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    closureStatus: 'complete',
    availableComponents,
    components: [component],
    packages: [],
    diagnostics: [],
  };
}

function componentGraph(
  ownerId: string,
  runtimeStatus: Readonly<{
    actual: 'enabled' | 'mixed' | 'disabled' | 'unknown' | null;
    proposed: 'enabled' | 'mixed' | 'disabled' | 'unknown' | null;
  }>,
): LocalPreviewGraphViewModelV1 {
  return {
    ...graph(),
    nodes: [{
      ...graph().nodes[0]!,
      nodeId: `component:${ownerId}`,
      kind: 'component',
      ownerId,
      packageType: null,
      componentRole: ownerId === 'daoyuan.ordinary_component'
        ? 'ordinary'
        : 'role-pool',
      label: { kind: 'named', name: "Workshop Character Pool Injection" },
      publisherName: null,
      canChangeMembership: ownerId === 'daoyuan.ordinary_component',
      membership: {
        actual: runtimeStatus.actual !== null,
        proposed: runtimeStatus.proposed !== null,
      },
      versions: {
        actual: runtimeStatus.actual === null ? null : '5.3.0',
        proposed: runtimeStatus.proposed === null ? null : '5.3.0',
      },
      runtimeStatus,
      availability: { actual: null, proposed: null },
      change: runtimeStatus.actual === runtimeStatus.proposed
        ? 'preserved'
        : 'settings-changed',
      statusLabels: ['adjusted'],
    }],
  };
}

describe('local preview interaction projection', () => {
  it('warns when an automatic package no longer has a proposed dependent', () => {
    const baseline = actual();
    const automaticActual: LocalPreviewActualStateV1 = {
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        installationOwnership: 'automatic' as const,
      })),
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(automaticActual),
      graph: graph(),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]?.notice).toEqual({
      unusedAutomaticPackage: true,
      openingPresetCount: 0,
    });
  });

  it('does not warn while another proposed package still depends on it', () => {
    const baseline = actual();
    const automaticActual: LocalPreviewActualStateV1 = {
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        installationOwnership: 'automatic' as const,
      })),
    };
    const dependencyGraph: LocalPreviewGraphViewModelV1 = {
      ...graph(),
      edges: [{
        edgeId: `dependency:package:consumer->package:${PACKAGE_ID}`,
        kind: 'dependency',
        sourceNodeId: 'package:consumer',
        targetNodeId: `package:${PACKAGE_ID}`,
        declarations: {
          actual: [],
          proposed: [{
            declaredByNodeId: 'package:consumer',
            targetNodeId: `package:${PACKAGE_ID}`,
            range: '^1.0.0',
          }],
        },
        change: 'added',
        presence: { actual: 'absent', proposed: 'installed' },
        satisfaction: { actual: 'absent', proposed: 'satisfied' },
        verification: 'verified',
        attention: 'none',
        statusLabels: ['dependency-added'],
      }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(automaticActual),
      graph: dependencyGraph,
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]?.notice).toBeNull();
  });

  it('projects bounded switch and content capabilities without locator diagnostics', () => {
    const baseline = actual();
    const privateLocatorName = 'private-locator-canary';
    const actualWithLocator: LocalPreviewActualStateV1 = {
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => ({
          ...entry,
          diagnostics: [{
            code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
            effect: 'warning',
            subjects: [{
              kind: 'entry-locator',
              entryId: entry.entryId,
              sourceType: 'worldbook',
              expected: { sourceId: 7, sourceName: privateLocatorName },
              candidates: [{ sourceIndex: 12, sourceId: 7, sourceName: privateLocatorName }],
            }],
          }],
        })),
      })),
    };
    const state = createLocalPreviewProposalStateV1(actualWithLocator);
    expect(JSON.stringify(state)).toContain(privateLocatorName);
    const projection = createLocalPreviewInteractionProjectionV1({
      state,
      graph: graph(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        contentInventory(),
      ]]),
      readOnly: false,
    });

    expect(projection.schemaVersion).toBe(1);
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
    expect(JSON.stringify(projection)).not.toContain(privateLocatorName);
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

  it('resolves titles from the proposed version inventory for inactive previews', () => {
    const proposedOnlyGraph: LocalPreviewGraphViewModelV1 = {
      ...graph(),
      nodes: [{
        ...graph().nodes[0]!,
        versions: { actual: null, proposed: VERSION },
        membership: { actual: false, proposed: true },
        runtimeStatus: { actual: null, proposed: 'disabled' },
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

  it.each([false, true])('distinguishes pending evidence from verified missing content while recovery is blocked (verified=%s)', (verified) => {
    const baseline = actual();
    const missing: LocalPreviewActualStateV1 = {
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => ({
          ...entry, enabled: null, effectiveEnabled: null,
          bindingStatus: verified ? 'recognized' : 'unverified',
          defaultEnabled: verified ? entry.defaultEnabled : null,
        })),
      })),
      diagnostics: [{ code: 'CARD_MANIFEST_NAME_MISMATCH', effect: 'blocking' }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(missing),
      graph: graph(),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]?.entries[0]).toMatchObject({
      title: null,
      editable: false,
      content: {
        installedStatus: verified ? 'missing' : 'pending-verification',
        nextStatus: verified ? 'missing' : 'pending-verification',
      },
    });
  });

  it.each(['PACKAGE_RELEASE_ENTRY_ENABLED_INVALID', 'PACKAGE_RELEASE_ENTRY_KIND_MISMATCH'] as const)(
    'does not label an existing entry with %s as missing after a release replacement',
    (code) => {
      const baseline = actual();
      const diagnostic = { code, effect: 'blocking' as const };
      const unreadable: LocalPreviewActualStateV1 = {
        ...baseline,
        packages: baseline.packages.map((pkg) => ({
          ...pkg,
          entries: pkg.entries.map((entry) => ({
            ...entry, enabled: null, effectiveEnabled: null, diagnostics: [diagnostic],
          })),
          diagnostics: [diagnostic],
        })),
        diagnostics: [diagnostic],
      };
      const state = createLocalPreviewProposalStateV1(unreadable);
      const replacement = rebaseLocalPreviewExactReleaseV1(state.packages[0]!, {
        packageId: PACKAGE_ID,
        packageType: 'dlc',
        version: VERSION,
        artifactSha256: 'b'.repeat(64),
        entries: [{ entryId: ENTRY_ID, kind: 'character', defaultEnabled: true }],
      }, { regexExecution: null, scriptExecution: null });
      expect(replacement.entries[0]?.source).toBe('release-default');

      const projection = createLocalPreviewInteractionProjectionV1({
        state: { ...state, packages: [replacement] },
        graph: graph(),
        packageContent: new Map(),
        readOnly: false,
      });

      expect(projection.nodes[0]?.entries[0]?.content.installedStatus).toBe('pending-verification');
    },
  );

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

  it.each([false, true])('offers partial component reset only while writable (readOnly=%s)', (readOnly) => {
    const baseline = actualWithVerifiedAlternative();
    const id = 'daoyuan.ordinary_component';
    const installed = baseline.components[0]!;
    const partial: LocalPreviewActualStateV1 = { ...baseline, components: [{
      ...installed, id, implementation: null,
      entries: [{ ...installed.entries[0]!, enabled: false, effectiveEnabled: false }, {
        ...installed.entries[0]!, entryId: 'daoyuan.regex.missing', enabled: null,
        effectiveEnabled: null, bindingStatus: 'unmatched',
      }],
    }] };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(partial),
      graph: componentGraph(id, { actual: 'unknown', proposed: 'unknown' }),
      packageContent: new Map(), readOnly,
    });
    expect(projection.nodes[0]).toMatchObject({
      canResetSwitchDefaults: !readOnly,
      entries: expect.arrayContaining([
        expect.objectContaining({ entryId: LEGACY_REGEX_ENTRY_ID, canResetSwitchDefault: !readOnly }),
        expect.objectContaining({ entryId: 'daoyuan.regex.missing', editable: false, canResetSwitchDefault: false }),
      ]),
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

  it('projects an alternative implementation candidate as exact planned content', () => {
    const baseline = createLocalPreviewProposalStateV1(actualWithVerifiedAlternative());
    const candidate = baseline.actual!.availableComponents.find(
      ({ id }) => id === WORKSHOP_COMPONENT_ID,
    )!;
    const state = deepFreezeLocalPreviewValue({
      ...baseline,
      components: [{
        ...candidate,
        entries: candidate.entries.map((entry) => ({
          ...entry,
          enabled: entry.defaultEnabled,
          effectiveEnabled: entry.defaultEnabled,
          editable: true,
          source: 'release-default' as const,
        })),
      }],
    }) as typeof baseline;

    const projection = createLocalPreviewInteractionProjectionV1({
      state,
      graph: componentGraph(WORKSHOP_COMPONENT_ID, {
        actual: null,
        proposed: 'enabled',
      }),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      membership: { installed: false, next: true },
      canChangeMembership: false,
      contentStatus: 'not-applicable',
      entries: [{
        content: {
          installedStatus: 'not-applicable',
          nextStatus: 'exact',
          changedFromInstalled: true,
        },
      }],
    });
  });

  it('exposes membership changes only for addressable ordinary components', () => {
    const implementationActual = actualWithVerifiedAlternative();
    const observedEntry = implementationActual.availableComponents[0]!.entries[0]!;
    const candidate = {
      kind: 'component' as const,
      id: 'daoyuan.ordinary_component',
      version: '5.3.0',
      required: false,
      addressable: true,
      implementation: null,
      entries: [{
        ...observedEntry,
        implementationPeerEntryId: null,
      }],
    };
    const ordinaryActual: LocalPreviewActualStateV1 = {
      ...implementationActual,
      availableComponents: [candidate],
      components: [{
        kind: 'component',
        id: candidate.id,
        version: candidate.version,
        required: false,
        implementation: null,
        entries: candidate.entries,
        diagnostics: [],
      }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(ordinaryActual),
      graph: componentGraph(candidate.id, {
        actual: 'enabled',
        proposed: 'enabled',
      }),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      kind: 'component',
      membership: { installed: true, next: true },
      runtimeStatus: { installed: 'enabled', next: 'enabled' },
      canChangeMembership: true,
    });
  });

  it('keeps genuinely unknown component content unverified', () => {
    const unknownActual: LocalPreviewActualStateV1 = {
      ...actualWithVerifiedAlternative(),
      components: [{
        kind: 'component',
        id: WORKSHOP_COMPONENT_ID,
        version: '5.3.0',
        required: false,
        implementation: null,
        entries: [{
          entryId: WORKSHOP_REGEX_ENTRY_ID,
          kind: 'regex',
          enabled: null,
          effectiveEnabled: null,
          defaultEnabled: true,
          bindingStatus: 'ambiguous',
          diagnostics: [{
            code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
            effect: 'warning',
          }],
        }],
        diagnostics: [],
      }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(unknownActual),
      graph: componentGraph(WORKSHOP_COMPONENT_ID, {
        actual: 'unknown',
        proposed: 'unknown',
      }),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      contentStatus: 'unverified',
      entries: [{
        content: {
          installedStatus: 'unverified',
          nextStatus: 'unverified',
          changedFromInstalled: false,
        },
      }],
    });
  });

  it('shows an earlier reviewed Workshop body as outdated content the apply makes current', () => {
    const verified = actualWithVerifiedAlternative();
    const workshop = verified.availableComponents[1]!;
    const outdatedActual: LocalPreviewActualStateV1 = {
      ...verified,
      components: [{
        ...workshop,
        implementation: {
          ...workshop.implementation!,
          observation: { kind: 'reviewed', componentId: WORKSHOP_COMPONENT_ID },
        },
        entries: [{ ...workshop.entries[0]!, bindingStatus: 'outdated' }],
        diagnostics: [],
      }],
    };
    const projection = createLocalPreviewInteractionProjectionV1({
      state: createLocalPreviewProposalStateV1(outdatedActual),
      graph: componentGraph(WORKSHOP_COMPONENT_ID, {
        actual: 'disabled',
        proposed: 'disabled',
      }),
      packageContent: new Map(),
      readOnly: false,
    });

    expect(projection.nodes[0]).toMatchObject({
      contentStatus: 'outdated',
      entries: [{
        editable: true,
        content: {
          installedStatus: 'outdated',
          nextStatus: 'exact',
          changedFromInstalled: true,
          canRestoreOriginal: false,
        },
      }],
    });
  });

  it('marks an enabled script Helper is not running and local changes a version replaces', () => {
    const baseline = actual();
    const scriptActual: LocalPreviewActualStateV1 = {
      ...baseline,
      scriptExecution: { characterEnabled: false },
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => ({
          ...entry,
          kind: 'script' as const,
          enabled: true,
          effectiveEnabled: false,
        })),
      })),
    };
    const state = createLocalPreviewProposalStateV1(scriptActual);
    const inventory = contentInventory();
    const scriptInventory = {
      ...inventory,
      entries: inventory.entries.map((entry) => ({ ...entry, kind: 'script' as const })),
    };
    const sameVersion = createLocalPreviewInteractionProjectionV1({
      state,
      graph: graph(),
      packageContent: new Map([[`${PACKAGE_ID}\u0000${VERSION}`, scriptInventory]]),
      readOnly: false,
    });
    expect(sameVersion.nodes[0]?.entries[0]).toMatchObject({
      kind: 'script',
      enabled: { installed: true, next: true },
      notRunning: true,
      replacesLocalContent: false,
    });

    const nextVersion = '1.3.0';
    const upgraded = createLocalPreviewInteractionProjectionV1({
      state: {
        ...state,
        packages: state.packages.map((pkg) => ({ ...pkg, version: nextVersion })),
      },
      graph: {
        ...graph(),
        nodes: graph().nodes.map((node) => ({
          ...node,
          versions: { actual: VERSION, proposed: nextVersion },
        })),
      },
      packageContent: new Map([[`${PACKAGE_ID}\u0000${VERSION}`, scriptInventory]]),
      readOnly: false,
    });
    expect(upgraded.nodes[0]?.entries[0]).toMatchObject({
      content: { installedStatus: 'modified' },
      replacesLocalContent: true,
    });
  });
});
