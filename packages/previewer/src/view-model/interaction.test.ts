import { describe, expect, it } from 'vitest';

import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  rebaseLocalPreviewExactReleaseV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import { type LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import {
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';

import type { LocalPreviewGraphViewModelV1 } from './contracts';
import { createLocalPreviewInteractionReader, createLocalPreviewInteractionProjectionV1 } from './interaction';
import type { LocalPreviewReplacementTargetViewModel } from './replacements';

const PACKAGE_ID = 'dlc:daoyuan.interaction_test';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const CORE_ID = 'daoyuan.core';
const POOL_REGEX_ENTRY_ID = 'daoyuan.regex.pool_1';
const CONTROLLER_ENTRY_ID = 'daoyuan.worldbook.xuantian.controller';
const RESOURCE_ENTRY_IDS = Array.from({ length: 9 }, (_, index) => `daoyuan.worldbook.xuantian.resource_${index + 1}`);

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
    core: null,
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
    replacements: [],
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
      packagesToInstall: 0,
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
      canRestoreOriginal: true,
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

type CoreEntry = NonNullable<LocalPreviewActualStateV1['core']>['entries'][number];

function coreEntry(entryId: string, fields: Partial<CoreEntry> = {}): CoreEntry {
  return {
    entryId,
    kind: 'worldbook',
    enabled: true,
    effectiveEnabled: true,
    defaultEnabled: true,
    bindingStatus: 'exact',
    diagnostics: [],
    ...fields,
  };
}

/**
 * The exact card's core: one Character pool Regex and the 5.6.0 Xuantian Entry Group, a default-on controller
 * and nine default-off resources the controller's EJS reads.
 */
function actualWithCore(
  entries: readonly CoreEntry[] = [
    coreEntry(POOL_REGEX_ENTRY_ID, { kind: 'regex' }),
    coreEntry(CONTROLLER_ENTRY_ID),
    ...RESOURCE_ENTRY_IDS.map((entryId) => coreEntry(entryId, {
      enabled: false,
      effectiveEnabled: false,
      defaultEnabled: false,
    })),
  ],
  entryGroups: NonNullable<LocalPreviewActualStateV1['core']>['entryGroups'] = [{
    id: 'daoyuan.realm.xuantian',
    displayName: '玄天',
    description: '玄天境界',
    memberEntryIds: [CONTROLLER_ENTRY_ID, ...RESOURCE_ENTRY_IDS],
  }],
): LocalPreviewActualStateV1 {
  return {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.6.0',
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    closureStatus: 'complete',
    core: {
      kind: 'core',
      id: CORE_ID,
      version: '5.6.0',
      entries,
      entryGroups,
      diagnostics: [],
    },
    packages: [],
    diagnostics: [],
  };
}

function coreGraph(
  runtimeStatus: Readonly<{
    actual: 'enabled' | 'mixed' | 'disabled' | 'unknown';
    proposed: 'enabled' | 'mixed' | 'disabled' | 'unknown';
  }> = { actual: 'mixed', proposed: 'mixed' },
  replacements: readonly LocalPreviewReplacementTargetViewModel[] = [],
): LocalPreviewGraphViewModelV1 {
  return {
    ...graph(),
    nodes: [{
      ...graph().nodes[0]!,
      nodeId: `core:${CORE_ID}`,
      kind: 'core',
      ownerId: CORE_ID,
      packageType: null,
      label: { kind: 'core' },
      publisherName: null,
      required: true,
      canChangeMembership: false,
      versions: { actual: '5.6.0', proposed: '5.6.0' },
      runtimeStatus,
      availability: { actual: null, proposed: null },
      provenance: null,
      change: runtimeStatus.actual === runtimeStatus.proposed ? 'preserved' : 'settings-changed',
      statusLabels: [`runtime-${runtimeStatus.proposed}`],
    }],
    replacements,
  };
}

function coreNode(state: LocalPreviewProposalStateV1, readOnly = false, graphView = coreGraph()) {
  return createLocalPreviewInteractionReader({
    state,
    graph: graphView,
    packageContent: new Map(),
    readOnly,
  })('core', CORE_ID)!;
}

let actionCount = 0;
function apply(state: LocalPreviewProposalStateV1, action: Parameters<typeof applyLocalPreviewDirectSwitchActionV1>[1]['action']) {
  actionCount += 1;
  return applyLocalPreviewDirectSwitchActionV1(state, { actionId: `action_${actionCount}`, action });
}

function poolTarget(fields: Partial<LocalPreviewReplacementTargetViewModel> = {}): LocalPreviewReplacementTargetViewModel {
  return {
    target: { packageId: CORE_ID, entryId: POOL_REGEX_ENTRY_ID },
    ownerNodeId: `core:${CORE_ID}`,
    ownerLabel: { kind: 'core' },
    kind: 'regex',
    ownerVersion: '5.6.0',
    status: 'merged',
    change: 'preserved',
    declarations: [{
      packageId: 'dlc:daoyuan.workshop_character_pool',
      nodeId: 'package:dlc:daoyuan.workshop_character_pool',
      version: '5.6.0',
      entryId: 'daoyuan.regex.pool_1.patch',
      label: { kind: 'named', name: '工坊角色池' },
    }],
    changes: [{ pointer: '/findRegex', contributors: [] }],
    conflicts: [],
    invalidPatches: [],
    invalidPointers: [],
    omittedPointerCount: 0,
    observation: 'expected',
    restorePending: false,
    canRestore: false,
    ...fields,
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

  it.each([false, true])('offers a partial core reset only while writable (readOnly=%s)', (readOnly) => {
    const partial = actualWithCore([
      coreEntry(POOL_REGEX_ENTRY_ID, { kind: 'regex', enabled: false, effectiveEnabled: false }),
      coreEntry('daoyuan.regex.missing', { kind: 'regex', enabled: null, effectiveEnabled: null, bindingStatus: 'unmatched' }),
    ], []);
    const node = coreNode(createLocalPreviewProposalStateV1(partial), readOnly, coreGraph({ actual: 'unknown', proposed: 'unknown' }));
    expect(node).toMatchObject({
      canResetSwitchDefaults: !readOnly,
      entries: expect.arrayContaining([
        expect.objectContaining({ entryId: POOL_REGEX_ENTRY_ID, canResetSwitchDefault: !readOnly }),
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

  it('keeps the card as one required core that owns every built-in entry', () => {
    const node = coreNode(createLocalPreviewProposalStateV1(actualWithCore()));
    expect(node).toMatchObject({
      nodeId: `core:${CORE_ID}`,
      kind: 'core',
      required: true,
      canChangeMembership: false,
      canPinVersion: false,
      membership: { installed: true, next: true },
      patches: [],
    });
    expect(node.entries.map(({ entryId }) => entryId)).toEqual(
      [POOL_REGEX_ENTRY_ID, CONTROLLER_ENTRY_ID, ...RESOURCE_ENTRY_IDS].sort(),
    );
  });

  it('keeps genuinely unknown built-in content unverified', () => {
    const unknownActual = actualWithCore([coreEntry(POOL_REGEX_ENTRY_ID, {
      kind: 'regex',
      enabled: null,
      effectiveEnabled: null,
      bindingStatus: 'ambiguous',
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning' }],
    })], []);
    const node = coreNode(createLocalPreviewProposalStateV1(unknownActual), false, coreGraph({ actual: 'unknown', proposed: 'unknown' }));
    expect(node).toMatchObject({
      contentStatus: 'unverified',
      entries: [{
        content: { installedStatus: 'unverified', nextStatus: 'unverified', changedFromInstalled: false },
        replacement: null,
      }],
    });
  });

  describe('Entry Groups', () => {
    it('shows the Xuantian group’s counts: one default-on controller and nine default-off resources', () => {
      const node = coreNode(createLocalPreviewProposalStateV1(actualWithCore()));
      expect(node.entryGroups).toEqual([{
        id: 'daoyuan.realm.xuantian',
        displayName: '玄天',
        description: '玄天境界',
        memberEntryIds: [CONTROLLER_ENTRY_ID, ...RESOURCE_ENTRY_IDS],
        enabledCount: 1,
        totalCount: 10,
        unavailableEntryIds: [],
        canEnableAll: true,
        canDisableAll: true,
        // Every member already has its effective default.
        canRestoreDefaults: false,
      }]);
    });

    it('turns all on, restores each member’s own default and keeps single-member edits as ordinary switches', () => {
      const baseline = createLocalPreviewProposalStateV1(actualWithCore());
      const allOn = apply(baseline, { kind: 'apply-entry-group', groupId: 'daoyuan.realm.xuantian', action: 'enable-all' });
      expect(coreNode(allOn).entryGroups[0]).toMatchObject({
        enabledCount: 10,
        canEnableAll: false,
        canDisableAll: true,
        canRestoreDefaults: true,
      });
      // The batch is ordinary switch edits under one undo frame.
      expect(allOn.undoStack).toHaveLength(1);
      expect(coreNode(allOn).entries.filter(({ enabled }) => enabled.next === true)).toHaveLength(11);

      // Restoring defaults enables the controller and leaves the resources off, still readable by EJS.
      const restored = apply(allOn, { kind: 'apply-entry-group', groupId: 'daoyuan.realm.xuantian', action: 'restore-defaults' });
      const restoredNode = coreNode(restored);
      expect(restoredNode.entryGroups[0]).toMatchObject({ enabledCount: 1, canRestoreDefaults: false });
      expect(restoredNode.entries.find(({ entryId }) => entryId === CONTROLLER_ENTRY_ID)?.enabled.next).toBe(true);

      // Editing one member after a group action changes only that switch.
      const one = apply(restored, {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: CORE_ID },
        entryId: RESOURCE_ENTRY_IDS[0]!,
        enabled: true,
      });
      const oneNode = coreNode(one);
      expect(oneNode.entryGroups[0]).toMatchObject({ enabledCount: 2, canRestoreDefaults: true });
      expect(oneNode.entries.filter(({ enabled }) => enabled.next === true).map(({ entryId }) => entryId).sort())
        .toEqual([CONTROLLER_ENTRY_ID, POOL_REGEX_ENTRY_ID, RESOURCE_ENTRY_IDS[0]!].sort());

      const allOff = apply(one, { kind: 'apply-entry-group', groupId: 'daoyuan.realm.xuantian', action: 'disable-all' });
      expect(coreNode(allOff).entryGroups[0]).toMatchObject({ enabledCount: 0, canDisableAll: false, canEnableAll: true });
      // The Regex outside the group keeps its switch.
      expect(coreNode(allOff).entries.find(({ entryId }) => entryId === POOL_REGEX_ENTRY_ID)?.enabled.next).toBe(true);
    });

    it('shows an entry in two groups with one switch and names unavailable members', () => {
      const actualState = actualWithCore([
        coreEntry(CONTROLLER_ENTRY_ID),
        coreEntry(RESOURCE_ENTRY_IDS[0]!, { enabled: false, effectiveEnabled: false, defaultEnabled: false }),
        coreEntry(RESOURCE_ENTRY_IDS[1]!, { enabled: null, effectiveEnabled: null, bindingStatus: 'unmatched' }),
      ], [{
        id: 'daoyuan.realm.xuantian',
        displayName: '玄天',
        description: '',
        memberEntryIds: [CONTROLLER_ENTRY_ID, RESOURCE_ENTRY_IDS[0]!, RESOURCE_ENTRY_IDS[1]!],
      }, {
        id: 'daoyuan.worldbook.core.mvu',
        displayName: 'MVU',
        description: '',
        memberEntryIds: [CONTROLLER_ENTRY_ID],
      }]);
      const node = coreNode(createLocalPreviewProposalStateV1(actualState));
      expect(node.entries.filter(({ entryId }) => entryId === CONTROLLER_ENTRY_ID)).toHaveLength(1);
      expect(node.entryGroups).toEqual([
        expect.objectContaining({
          id: 'daoyuan.realm.xuantian',
          enabledCount: 1,
          totalCount: 3,
          unavailableEntryIds: [RESOURCE_ENTRY_IDS[1]],
        }),
        expect.objectContaining({ id: 'daoyuan.worldbook.core.mvu', enabledCount: 1, totalCount: 1, canEnableAll: false }),
      ]);
      // A group whose editable members are all on can still turn them off; the unavailable one is never touched.
      const off = apply(createLocalPreviewProposalStateV1(actualState), {
        kind: 'apply-entry-group',
        groupId: 'daoyuan.worldbook.core.mvu',
        action: 'disable-all',
      });
      const offNode = coreNode(off);
      expect(offNode.entryGroups.map(({ enabledCount }) => enabledCount)).toEqual([0, 0]);
      expect(offNode.entries.find(({ entryId }) => entryId === RESOURCE_ENTRY_IDS[1])?.enabled.next).toBeNull();
    });

    it('offers no group action after snapshot expiry', () => {
      const node = coreNode(createLocalPreviewProposalStateV1(actualWithCore()), true);
      expect(node.entryGroups[0]).toMatchObject({ canEnableAll: false, canDisableAll: false, canRestoreDefaults: false });
    });
  });

  describe('in-place replacements', () => {
    it('never marks an entry whose content matches a valid patch combination as locally modified', () => {
      const node = coreNode(
        createLocalPreviewProposalStateV1(actualWithCore()),
        false,
        coreGraph(undefined, [poolTarget()]),
      );
      expect(node.entries.find(({ entryId }) => entryId === POOL_REGEX_ENTRY_ID)).toMatchObject({
        content: { installedStatus: 'exact', nextStatus: 'exact', changedFromInstalled: false },
        replacement: {
          status: 'merged',
          change: 'preserved',
          providerCount: 1,
          providers: [{ label: { kind: 'named', name: '工坊角色池' }, version: '5.6.0' }],
          pointers: ['/findRegex'],
          conflicting: false,
          observation: 'expected',
          restorePending: false,
          canRestore: false,
        },
      });
    });

    it('plans restoring a locally edited patched entry and shows the pending write', () => {
      const edited = actualWithCore([coreEntry(POOL_REGEX_ENTRY_ID, { kind: 'regex', bindingStatus: 'modified' })], []);
      const differs = coreNode(
        createLocalPreviewProposalStateV1(edited),
        false,
        coreGraph(undefined, [poolTarget({ observation: 'differs', canRestore: true })]),
      );
      expect(differs.entries[0]).toMatchObject({
        content: { installedStatus: 'modified', nextStatus: 'modified' },
        replacement: { observation: 'differs', canRestore: true },
      });
      const pending = coreNode(
        createLocalPreviewProposalStateV1(edited),
        false,
        coreGraph(undefined, [poolTarget({ observation: 'differs', restorePending: true })]),
      );
      expect(pending.entries[0]).toMatchObject({
        content: { installedStatus: 'modified', nextStatus: 'exact', changedFromInstalled: true },
        replacement: { restorePending: true, canRestore: false },
      });
    });

    it('shows a reviewed Workshop body on a character-pool slot as a local edit until the DLC is proposed', () => {
      // Without the DLC the reviewed body only differs from the card's published original.
      const historical = actualWithCore([coreEntry(POOL_REGEX_ENTRY_ID, { kind: 'regex', bindingStatus: 'modified' })], []);
      const withoutDlc = coreNode(createLocalPreviewProposalStateV1(historical));
      expect(withoutDlc.entries[0]).toMatchObject({
        content: { installedStatus: 'modified', nextStatus: 'modified', changedFromInstalled: false },
        replacement: null,
      });
      // With the DLC proposed, the slot's expected content comes from its patch; the body already matches it.
      const withDlc = coreNode(
        createLocalPreviewProposalStateV1(historical),
        false,
        coreGraph(undefined, [poolTarget({ change: 'added', observation: 'expected' })]),
      );
      expect(withDlc.entries[0]).toMatchObject({
        content: { installedStatus: 'modified', nextStatus: 'exact', changedFromInstalled: true },
        replacement: { change: 'added', observation: 'expected', canRestore: false },
      });
    });

    it('lists a package’s patches without a switch or ordering slot of their own', () => {
      const patchOnly = actual();
      const state = createLocalPreviewProposalStateV1({
        ...patchOnly,
        packages: patchOnly.packages.map((pkg) => ({ ...pkg, id: 'dlc:daoyuan.workshop_character_pool', entries: [] })),
      });
      const graphView: LocalPreviewGraphViewModelV1 = {
        ...graph(),
        nodes: graph().nodes.map((node) => ({
          ...node,
          nodeId: 'package:dlc:daoyuan.workshop_character_pool',
          ownerId: 'dlc:daoyuan.workshop_character_pool',
        })),
        replacements: [poolTarget()],
      };
      const node = createLocalPreviewInteractionReader({
        state,
        graph: graphView,
        packageContent: new Map(),
        readOnly: false,
      })('package', 'dlc:daoyuan.workshop_character_pool')!;
      expect(node.entries).toEqual([]);
      expect(node.entryGroups).toEqual([]);
      expect(node.patches).toEqual([{
        entryId: 'daoyuan.regex.pool_1.patch',
        version: '5.6.0',
        target: { packageId: CORE_ID, entryId: POOL_REGEX_ENTRY_ID },
        targetLabel: { kind: 'core' },
        status: 'merged',
        change: 'preserved',
        providerCount: 1,
      }]);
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
