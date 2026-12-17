import { describe, expect, it } from 'vitest';

import type { LocalPreviewDiffV1 } from '@daoyuan/previewer/domain';
import type {
  LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';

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
        beforeDefaultEnabled: true,
        afterDefaultEnabled: true,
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

function restoredContent(): LocalPreviewPackageContentInventoryV1 {
  return {
    schemaVersion: 1,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    entries: [{
      detailId: ENTRY_ID,
      entryId: ENTRY_ID,
      kind: 'worldbook',
      title: 'Markdown 渲染测试条目',
      actualContentStatus: 'modified-package-content',
      proposedContentStatus: 'exact',
      canRestoreOriginal: false,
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
}

describe('local preview unified content diff', () => {
  it('presents a built-in entry an in-place replacement changes as one content adjustment of the core', () => {
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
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
            beforeDefaultEnabled: false,
            afterDefaultEnabled: false,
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
        status: { kind: 'entries-adjusted' },
        entryGroups: [{
          groupId: 'content-changed',
          items: [{ entryId: 'daoyuan.regex.pool_1', beforeEnabled: false, afterEnabled: false }],
        }],
      }],
    }]);
    expect(diff.summary).toMatchObject({ changedNodes: 1, changedEntries: 1 });
  });

  it('shows a content restore as one unified entry adjustment', () => {
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
      diff: unchangedDiff(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        restoredContent(),
      ]]),
    });

    expect(diff.groups).toMatchObject([{
      groupId: 'settings-changed',
      items: [{
        ownerId: PACKAGE_ID,
        status: { kind: 'entries-adjusted' },
        entryGroups: [{
          groupId: 'enabled-changed',
          items: [{
            entryId: ENTRY_ID,
            beforeEnabled: true,
            afterEnabled: true,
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
