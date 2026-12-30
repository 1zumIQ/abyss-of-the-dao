import { describe, expect, it } from 'vitest';

import type { LocalPreviewDiffV1 } from '@daoyuan/previewer/domain';
import type {
  LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';

import {
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';

import { createLocalPreviewUnifiedDiffViewModelV1 } from './unified-diff';

const PACKAGE_ID = 'dlc:daoyuan.content_diff';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000001';
function unchangedDiff(): LocalPreviewDiffV1 {
  return {
    nodes: [{
      kind: 'package',
      id: PACKAGE_ID,
      change: 'unchanged',
      beforeVersion: VERSION,
      afterVersion: VERSION,
      beforeRuntimeStatus: 'enabled',
      afterRuntimeStatus: 'enabled',
      runtimeStatusChanged: false,
      beforeInstallationOwnership: 'manual',
      afterInstallationOwnership: 'manual',
      installationOwnershipChanged: false,
      hardPinned: false,
      hardExcluded: false,
      provenance: 'actual',
      entries: [{
        entryId: ENTRY_ID,
        kind: 'worldbook',
        change: 'unchanged',
        beforeEnabled: true,
        afterEnabled: true,
      }],
    }],
    summary: {
      addedNodes: 0,
      removedNodes: 0,
      versionChangedNodes: 0,
      runtimeStatusChangedNodes: 0,
      installationOwnershipChangedNodes: 0,
      changedEntries: 0,
    },
  };
}

/** A proposal holding the entry with this switch, or none of the package for null. */
function proposalWithEntry(enabled: boolean | null): LocalPreviewProposalStateV1 {
  return {
    ...createLocalPreviewProposalStateV1(),
    packages: enabled === null ? [] : [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      version: VERSION,
      artifactSha256: null,
      availability: 'available',
      installationOwnership: 'manual',
      provenance: 'actual',
      entries: [{
        entryId: ENTRY_ID,
        kind: 'worldbook',
        enabled,
        effectiveEnabled: enabled,
        defaultEnabled: true,
        editable: true,
        source: 'actual',
      }],
    }],
  };
}

function restoredContent(): LocalPreviewPackageContentInventoryV1 {
  return {
    schemaVersion: 1,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    entries: [{
      entryId: ENTRY_ID,
      kind: 'worldbook',
      title: 'Markdown 渲染测试条目',
      actualContentStatus: 'modified-package-content',
      proposedContentStatus: 'exact',
      canRestoreOriginal: false,
      contentChangedFromActual: true,
      actualEnabled: true,
      defaultEnabled: true,
    }],
  };
}

describe('local preview unified content diff', () => {
  it('presents a built-in entry an in-place replacement changes as one content adjustment of the core', () => {
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
      state: createLocalPreviewProposalStateV1(),
      diff: {
        nodes: [{
          kind: 'core',
          id: 'daoyuan.core',
          change: 'unchanged',
          beforeVersion: '5.6.0',
          afterVersion: '5.6.0',
          beforeRuntimeStatus: 'mixed',
          afterRuntimeStatus: 'mixed',
          runtimeStatusChanged: false,
          beforeInstallationOwnership: null,
          afterInstallationOwnership: null,
          installationOwnershipChanged: false,
          hardPinned: false,
          hardExcluded: false,
          provenance: null,
          entries: [{
            entryId: 'daoyuan.regex.pool_1',
            kind: 'regex',
            change: 'content-changed',
            beforeEnabled: false,
            afterEnabled: false,
          }],
        }],
        summary: {
          addedNodes: 0,
          removedNodes: 0,
          versionChangedNodes: 0,
          runtimeStatusChangedNodes: 0,
          installationOwnershipChangedNodes: 0,
          changedEntries: 1,
        },
      },
    });

    // The same physical entry, owner and switch: only what it holds changes.
    expect(diff.groups).toMatchObject([{
      groupId: 'settings-changed',
      items: [{
        nodeId: 'core:daoyuan.core',
        kind: 'core',
        label: { kind: 'core' },
        entryGroups: [{
          groupId: 'content-changed',
          items: [{ entryId: 'daoyuan.regex.pool_1', beforeEnabled: false, afterEnabled: false }],
        }],
      }],
    }]);
    expect(diff.summary).toMatchObject({ changedNodes: 1, changedEntries: 1 });
  });

  it.each([
    { target: 'keeps the entry', proposed: true, afterEnabled: true },
    { target: 'switched the entry off', proposed: false, afterEnabled: false },
    { target: 'no longer holds the entry', proposed: null, afterEnabled: true },
  ])('shows a content restore as one unified entry adjustment when the proposal $target', ({ proposed, afterEnabled }) => {
    const { nodes, summary } = unchangedDiff();
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
      state: proposalWithEntry(proposed),
      // An unauthenticated target release has no entry changes of its own.
      diff: { nodes: nodes.map((node) => ({ ...node, entries: [] })), summary },
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        restoredContent(),
      ]]),
    });

    expect(diff.groups).toMatchObject([{
      groupId: 'settings-changed',
      items: [{
        ownerId: PACKAGE_ID,
        entryGroups: [{
          groupId: 'enabled-changed',
          items: [{
            entryId: ENTRY_ID,
            beforeEnabled: true,
            afterEnabled,
            contentChangedFromInstalled: true,
          }],
        }],
      }],
    }]);
    expect(diff.summary).toMatchObject({
      hasChanges: true,
      changedNodes: 1,
      changedEntries: 1,
    });
  });
});
