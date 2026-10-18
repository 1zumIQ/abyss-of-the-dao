import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiffV1,
  LocalPreviewPackageContentInventoryV1,
} from '@/modules/local-preview/domain';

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
      beforeEnabled: true,
      afterEnabled: true,
      enabledChanged: false,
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
      enabledChangedNodes: 0,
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
}

describe('local preview unified content diff', () => {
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
        statusLabel: '条目设置已调整',
        entryGroups: [{
          groupId: 'enabled-changed',
          label: '条目调整',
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
