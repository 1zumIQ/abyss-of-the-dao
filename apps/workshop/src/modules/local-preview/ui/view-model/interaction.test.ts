import { describe, expect, it } from 'vitest';

import {
  LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
  createLocalPreviewProposalStateV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewPackageContentInventoryV1,
} from '@/modules/local-preview/domain';

import type { LocalPreviewGraphViewModelV1 } from './graph';
import { createLocalPreviewInteractionProjectionV1 } from './interaction';

const PACKAGE_ID = 'dlc:daoyuan.interaction-test';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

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
});
